/* The same album pressed several times inside one Archive item (a discography with "Draw The Line [JPN for USA CK 34856]", "[CK 34856]", "[25DP-5092]",
 * "BSCD2" ... as separate files) would play back to back. Two files in the same item are the same recording when they are in an album folder of the same
 * name (year / edition words ignored) and have the same title once [catalogue tags] and pressing words are dropped. The first one is kept. Files at the
 * item's top level (no album folder) are never merged: "(Radio Edit)" and "(Extended Mix)" are different recordings. */
const PRESSING = /\b(jpn|japan|usa|us|uk|eu|for usa|remaster(?:ed)?|bscd2|shm-?cd|mono|stereo)\b/gi;
export function editionKey(file: string): string | null {
  const parts = file.split('/'); if (parts.length < 2) return null;
  const album = parts[parts.length - 2].replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/^\s*\d{4}(\(\d+\))?\s*-\s*/, '').replace(PRESSING, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const title = parts[parts.length - 1].replace(/\.[a-z0-9]{2,4}$/i, '').replace(/\[[^\]]*\]/g, ' ').replace(PRESSING, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return album && title ? `${album}\u0000${title}` : null;
}
/** Keeps the first file of every edition group; everything else keeps its order. */
export function dropEditionDuplicates<T extends { file: string }>(files: readonly T[]): T[] {
  const seen = new Set<string>(); const out: T[] = [];
  for (const f of files) { const k = editionKey(f.file); if (k) { if (seen.has(k)) continue; seen.add(k); } out.push(f); }
  return out;
}
