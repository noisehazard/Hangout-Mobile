/** Source title trimmed, whitespace collapsed, max 80 chars (cut at 79 + an ellipsis). */
export function cleanTitle(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  const chars = Array.from(t);
  return chars.length <= 80 ? t : chars.slice(0, 79).join('') + '…';
}

/** HTML5 names the sites actually use (Romanian, quotes, dashes); anything else is left as written. */
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  acirc: 'â', Acirc: 'Â', icirc: 'î', Icirc: 'Î', abreve: 'ă', Abreve: 'Ă',
  scedil: 'ş', Scedil: 'Ş', tcedil: 'ţ', Tcedil: 'Ţ',
  laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’',
  ndash: '–', mdash: '—', hellip: '…', middot: '·', bull: '•', deg: '°', euro: '€',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[name] ?? whole;
  });
}

export const EXCERPT_CHARS = 280;

/**
 * A short excerpt of a source's description, like a link preview: tags and entities removed,
 * bare links and Luma's "Get up-to-date information at" line dropped, whitespace collapsed, cut at
 * the last word break before `max` characters with an ellipsis. Null when nothing readable is left.
 */
export function excerpt(raw: string | null | undefined, max = EXCERPT_CHARS): string | null {
  if (!raw) return null;
  const text = decodeEntities(
    raw
      .replace(/<br\s*\/?>|<\/p>/gi, ' ')
      .replace(/<[^>]*>/g, ''),
  )
    .split(/\n/)
    .filter((line) => !/^\s*(get up-to-date information at:?\s*)?https?:\/\/\S+\s*$/i.test(line))
    .join(' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max).join('');
  const space = cut.lastIndexOf(' ');
  const head = (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.!?–—-]+$/u, '');
  return `${head}…`;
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
