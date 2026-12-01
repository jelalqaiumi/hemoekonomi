// Namnjämförelsen har en ägare (ARKITEKTUR.md del 13, spec delsteg 1, "Unika
// kategorinamn och Sparmål som inte kan döljas (paket 8)"): Unicode NFC,
// blanksteg först och sist bort, blanksteg i rad som ett, och gemener.
// Modulen har inga beroenden.

export function normalizeName(name) {
  if (typeof name !== 'string') {
    throw new RangeError('normalizeName kräver namnet som en sträng.');
  }
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}
