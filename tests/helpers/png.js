import assert from 'node:assert/strict';

// Måtten i en PNG-fil, ur dess första stycke.
export function pngSize(buffer) {
  assert.equal(buffer.toString('latin1', 1, 4), 'PNG');
  assert.equal(buffer.toString('latin1', 12, 16), 'IHDR', 'det första stycket är inte IHDR');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// Prövar bilden bakom sidans og:image: taggarna är Map med namnen som i HTML, och svaret är
// { status, headers, raw } för bilden.
export function assertShareImage(taggar, svar, etikett) {
  assert.deepEqual([svar.status, svar.headers['content-type'], taggar.get('og:image:type')], [200, 'image/png', 'image/png'], etikett);
  const { width, height } = pngSize(svar.raw);
  assert.deepEqual([taggar.get('og:image:width'), taggar.get('og:image:height')], [String(width), String(height)], `${etikett}: måtten`);
  assert.deepEqual([width, height], [1200, 630], etikett);
  assert.ok(svar.raw.length <= 150000, `${etikett}: ${svar.raw.length} byte`);
}
