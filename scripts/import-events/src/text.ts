/** Source title trimmed, whitespace collapsed, max 80 chars (cut at 79 + an ellipsis). */
export function cleanTitle(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  const chars = Array.from(t);
  return chars.length <= 80 ? t : chars.slice(0, 79).join('') + '…';
}

/** Lowercase, diacritics stripped (incl. ş/ș ţ/ț), punctuation and whitespace collapsed. */
export function normaliseKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
