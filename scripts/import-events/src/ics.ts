import { zonedToUtc } from './tz.js';

export interface IcsEvent {
  uid: string;
  summary: string;
  location: string | null;
  start: Date;
  end: Date | null;
  lat: number | null;
  lng: number | null;
  url: string | null;
  cancelled: boolean;
}

type Prop = { params: string[]; value: string };

function unescapeText(s: string): string {
  return s.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

function parseIcsDate(value: string, params: string[]): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [h, mi, s] = [Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0)];
  if (m[7]) return new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  const tzParam = params.find((p) => p.toUpperCase().startsWith('TZID='));
  if (tzParam) {
    try {
      return zonedToUtc(tzParam.slice(5).replace(/^"|"$/g, ''), y, mo, d, h, mi, s);
    } catch {
      return null; // unknown zone: do not guess
    }
  }
  // VALUE=DATE or floating time: read as Chisinau local (the only region imported).
  return zonedToUtc('Europe/Chisinau', y, mo, d, h, mi, s);
}

function splitHead(head: string): string[] {
  const out: string[] = [];
  let buf = '';
  let quoted = false;
  for (const ch of head) {
    if (ch === '"') quoted = !quoted;
    if (ch === ';' && !quoted) {
      out.push(buf);
      buf = '';
    } else buf += ch;
  }
  out.push(buf);
  return out;
}

export function parseIcs(text: string): IcsEvent[] {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events: IcsEvent[] = [];
  let cur: Map<string, Prop> | null = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      cur = new Map();
      continue;
    }
    if (line === 'END:VEVENT') {
      const ev = cur && build(cur);
      if (ev) events.push(ev);
      cur = null;
      continue;
    }
    if (!cur) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const [name, ...params] = splitHead(line.slice(0, colon));
    const key = name.toUpperCase();
    if (!cur.has(key)) cur.set(key, { params, value: line.slice(colon + 1) });
  }
  return events;
}

function build(p: Map<string, Prop>): IcsEvent | null {
  const uid = p.get('UID')?.value.trim();
  const summary = p.get('SUMMARY');
  const dtstart = p.get('DTSTART');
  if (!uid || !summary || !dtstart) return null;
  const start = parseIcsDate(dtstart.value, dtstart.params);
  if (!start) return null;
  const dtend = p.get('DTEND');
  const end = dtend ? parseIcsDate(dtend.value, dtend.params) : null;

  let lat: number | null = null;
  let lng: number | null = null;
  const geo = p.get('GEO')?.value.split(';');
  if (geo && geo.length === 2 && geo[0].trim() !== '' && geo[1].trim() !== '') {
    const a = Number(geo[0]);
    const b = Number(geo[1]);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      lat = a;
      lng = b;
    }
  }

  const description = unescapeText(p.get('DESCRIPTION')?.value ?? '');
  const urlProp = p.get('URL')?.value.trim();
  const lumaUrl = /https:\/\/luma\.com\/[^\s<>"]+/.exec(description)?.[0] ?? null;
  const location = p.get('LOCATION');

  return {
    uid,
    summary: unescapeText(summary.value).trim(),
    location: location ? unescapeText(location.value).trim() || null : null,
    start,
    end,
    lat,
    lng,
    url: urlProp || lumaUrl,
    cancelled: p.get('STATUS')?.value.trim().toUpperCase() === 'CANCELLED',
  };
}
