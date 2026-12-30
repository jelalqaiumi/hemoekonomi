import net from 'node:net';

import { PGlite } from '@electric-sql/pglite';

// En Postgres på trådnivå, så att pg och poolen prövas på riktigt: PGlite svarar bakom en
// socket. PGlite har en enda session, så en transaktion har den för sig själv.
//
// control styr vad som händer med nästa meddelande som innehåller texten: cutBefore bryter
// anslutningen innan det har körts, cutAfter när det har körts men inte besvarats, hang
// svarar aldrig, hold väntar på release() och fatal svarar som när Postgres stänger av.
// Med once gäller ett brott bara en gång.
const READY_IDLE = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]);
const AUTHENTICATED = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0]);
const READY = 0x5a;

function fatalError() {
  const fields = Buffer.from('SFATAL\0VFATAL\0C57P01\0Mterminating connection\0\0', 'latin1');
  const head = Buffer.from([0x45, 0, 0, 0, 0]);
  head.writeInt32BE(fields.length + 4, 1);
  return Buffer.concat([head, fields]);
}

function splitMessages(bytes) {
  const messages = [];
  for (let i = 0; i < bytes.length;) {
    const end = i + bytes.readInt32BE(i + 1) + 1;
    messages.push(bytes.subarray(i, end));
    i = end;
  }
  return messages;
}

export async function startWire(t) {
  const pglite = await PGlite.create();
  const control = { cutBefore: null, cutAfter: null, hang: null, hold: null, fatal: null, once: false, release: () => {} };
  const counts = { opened: 0, open: 0, hung: 0, held: 0 };
  const sockets = new Set();
  const endings = [];
  let turn = Promise.resolve();

  const takeSession = () => {
    let free;
    const previous = turn;
    turn = previous.then(() => new Promise((resolve) => { free = resolve; }));
    return previous.then(() => new Promise((resolve) => setImmediate(() => resolve(() => free()))));
  };

  const server = net.createServer((socket) => {
    counts.opened += 1;
    counts.open += 1;
    sockets.add(socket);
    let buffer = Buffer.alloc(0);
    let isStarted = false;
    let pending = [];
    let busy = Promise.resolve();
    let freeSession = null;
    let end;
    endings.push(new Promise((resolve) => { end = resolve; }));
    const leave = () => {
      freeSession?.();
      freeSession = null;
    };

    // Som i Postgres rullas transaktionen tillbaka när anslutningen försvinner.
    socket.on('error', () => {});
    socket.on('close', () => {
      sockets.delete(socket);
      counts.open -= 1;
      busy = busy.then(async () => {
        if (freeSession !== null) {
          await pglite.exec('ROLLBACK');
          leave();
        }
        end();
      });
    });

    const answer = async (messages) => {
      const text = Buffer.concat(messages).toString('latin1');
      const matches = (name) => control[name] !== null && text.includes(control[name]);
      if (socket.destroyed) {
        return;
      }
      freeSession ??= await takeSession();
      if (matches('hang')) {
        counts.hung += 1;
        return;
      }
      if (matches('hold')) {
        await new Promise((resolve) => {
          control.release = resolve;
          counts.held += 1;
        });
      }
      if (matches('fatal')) {
        socket.write(fatalError());
        return;
      }
      const cut = (name) => {
        control[name] = control.once ? null : control[name];
        socket.destroy();
      };
      if (matches('cutBefore')) {
        cut('cutBefore');
        return;
      }
      const parts = [];
      for (const message of messages) {
        parts.push(...splitMessages(Buffer.from(await pglite.execProtocolRaw(message))));
      }
      // Ett ReadyForQuery per fråga, sist.
      const ready = parts.findLast((part) => part[0] === READY);
      const reply = Buffer.concat([...parts.filter((part) => part[0] !== READY), ready]);
      if (ready.equals(READY_IDLE)) {
        leave();
      }
      if (matches('cutAfter')) {
        cut('cutAfter');
        return;
      }
      socket.write(reply);
    };

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const header = isStarted ? 1 : 0;
        if (buffer.length < header + 4 || buffer.length < buffer.readInt32BE(header) + header) {
          return;
        }
        const message = Buffer.from(buffer.subarray(0, buffer.readInt32BE(header) + header));
        buffer = buffer.subarray(message.length);
        if (!isStarted) {
          isStarted = true;
          socket.write(Buffer.concat([AUTHENTICATED, READY_IDLE]));
          continue;
        }
        const type = String.fromCharCode(message[0]);
        if (type === 'X') {
          socket.end();
          return;
        }
        pending.push(message);
        if (type === 'S' || type === 'Q') {
          const messages = pending;
          pending = [];
          busy = busy.then(() => answer(messages));
        }
      }
    });
  });

  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(async () => {
    control.release();
    sockets.forEach((socket) => socket.destroy());
    await new Promise((resolve) => { server.close(resolve); });
    await Promise.all(endings);
    await pglite.close();
  });
  return { url: `postgres://prov:prov@127.0.0.1:${server.address().port}/prov`, control, counts };
}
