// Flyttar en tidsstämpel från nowIso ett antal millisekunder.
export function shiftIso(now, ms) {
  const base = Date.parse(now);
  if (!Number.isFinite(base)) {
    throw new RangeError(`shiftIso kräver en tidsstämpel på formen ÅÅÅÅ-MM-DDTHH:MM:SS.sssZ, fick "${String(now)}".`);
  }
  return new Date(base + ms).toISOString();
}
