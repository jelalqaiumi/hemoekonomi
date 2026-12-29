import assert from 'node:assert/strict';

// Måtten i en WebP-fil: [bredd, höjd]. Behållaren har ett av tre första stycken.
export function webpSize(buffer, label = 'filen') {
  assert.equal(buffer.toString('latin1', 0, 4), 'RIFF', `${label}: signaturen`);
  assert.equal(buffer.readUInt32LE(4) + 8, buffer.length, `${label}: längden i huvudet`);
  assert.equal(buffer.toString('latin1', 8, 12), 'WEBP', `${label}: signaturen`);
  const chunk = buffer.toString('latin1', 12, 16);
  if (chunk === 'VP8X') {
    return [buffer.readUIntLE(24, 3) + 1, buffer.readUIntLE(27, 3) + 1];
  }
  if (chunk === 'VP8L') {
    const bits = buffer.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  assert.equal(chunk, 'VP8 ', `${label}: första stycket`);
  return [buffer.readUInt16LE(26) & 0x3fff, buffer.readUInt16LE(28) & 0x3fff];
}
