import { closeSync, openSync, readSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PbfReader } from 'pbf';

/**
 * A minimal reader for OpenStreetMap .osm.pbf files (https://wiki.openstreetmap.org/wiki/PBF_Format):
 * nodes (plain and dense) and ways, with their tags. Relations, metadata and history are skipped.
 * The file is read one blob at a time, so memory stays at one decompressed block (~16 MB max).
 */

export type Tags = Record<string, string>;

export interface OsmNode {
  id: number;
  lat: number;
  lng: number;
  tags: Tags | null;
}

export interface OsmWay {
  id: number;
  tags: Tags;
  refs: number[];
}

export interface ReadOptions {
  onNode?: (n: OsmNode) => void;
  onWay?: (w: OsmWay) => void;
}

const MAX_HEADER = 64 * 1024;
const MAX_BLOB = 32 * 1024 * 1024;

function readExactly(fd: number, length: number, position: number): Buffer | null {
  const buf = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = readSync(fd, buf, got, length - got, position + got);
    if (n === 0) {
      if (got === 0) return null;
      throw new Error('truncated .osm.pbf file');
    }
    got += n;
  }
  return buf;
}

function blobData(blob: Uint8Array): Uint8Array {
  const r = new PbfReader(blob);
  const out: { raw?: Uint8Array; zlib?: Uint8Array } = {};
  r.readFields(
    (tag, o, p) => {
      if (tag === 1) o.raw = p.readBytes();
      else if (tag === 3) o.zlib = p.readBytes();
      else if (tag === 4 || tag === 5 || tag === 6 || tag === 7) {
        throw new Error('unsupported .osm.pbf compression (only zlib or raw)');
      }
    },
    out,
  );
  if (out.raw) return out.raw;
  if (out.zlib) return inflateSync(out.zlib);
  throw new Error('empty .osm.pbf blob');
}

interface Block {
  strings: string[];
  granularity: number;
  latOffset: number;
  lonOffset: number;
  groups: Uint8Array[];
}

function readBlock(data: Uint8Array): Block {
  const b: Block = { strings: [], granularity: 100, latOffset: 0, lonOffset: 0, groups: [] };
  new PbfReader(data).readFields(
    (tag, o, p) => {
      if (tag === 1) {
        const end = p.readVarint() + p.pos;
        p.readFields((t, s: string[], q) => t === 1 && s.push(q.readString()), o.strings, end);
      } else if (tag === 2) o.groups.push(p.readBytes());
      else if (tag === 17) o.granularity = p.readVarint();
      else if (tag === 19) o.latOffset = p.readVarint(true);
      else if (tag === 20) o.lonOffset = p.readVarint(true);
    },
    b,
  );
  return b;
}

function tagsOf(keys: number[], vals: number[], strings: string[]): Tags | null {
  if (keys.length === 0) return null;
  const t: Tags = {};
  for (let i = 0; i < keys.length; i++) t[strings[keys[i]]] = strings[vals[i]];
  return t;
}

function readGroup(group: Uint8Array, b: Block, opts: ReadOptions): void {
  const coord = (v: number, offset: number) => 1e-9 * (offset + b.granularity * v);
  new PbfReader(group).readFields(
    (tag, _o, p) => {
      if (tag === 1 && opts.onNode) {
        const n = { id: 0, lat: 0, lon: 0, keys: [] as number[], vals: [] as number[] };
        p.readMessage((t, x, q) => {
          if (t === 1) x.id = q.readSVarint();
          else if (t === 2) q.readPackedVarint(x.keys);
          else if (t === 3) q.readPackedVarint(x.vals);
          else if (t === 8) x.lat = q.readSVarint();
          else if (t === 9) x.lon = q.readSVarint();
        }, n);
        opts.onNode({ id: n.id, lat: coord(n.lat, b.latOffset), lng: coord(n.lon, b.lonOffset), tags: tagsOf(n.keys, n.vals, b.strings) });
      } else if (tag === 2 && opts.onNode) {
        const d = { ids: [] as number[], lats: [] as number[], lons: [] as number[], kv: [] as number[] };
        p.readMessage((t, x, q) => {
          if (t === 1) q.readPackedSVarint(x.ids);
          else if (t === 8) q.readPackedSVarint(x.lats);
          else if (t === 9) q.readPackedSVarint(x.lons);
          else if (t === 10) q.readPackedVarint(x.kv);
        }, d);
        let id = 0;
        let lat = 0;
        let lon = 0;
        let k = 0;
        for (let i = 0; i < d.ids.length; i++) {
          id += d.ids[i];
          lat += d.lats[i];
          lon += d.lons[i];
          let tags: Tags | null = null;
          // keys_vals: key, val, key, val, ..., 0 ends one node's tags (absent when no node has tags).
          while (k < d.kv.length && d.kv[k] !== 0) {
            (tags ??= {})[b.strings[d.kv[k]]] = b.strings[d.kv[k + 1]];
            k += 2;
          }
          k++;
          opts.onNode({ id, lat: coord(lat, b.latOffset), lng: coord(lon, b.lonOffset), tags });
        }
      } else if (tag === 3 && opts.onWay) {
        const w = { id: 0, keys: [] as number[], vals: [] as number[], refs: [] as number[] };
        p.readMessage((t, x, q) => {
          if (t === 1) x.id = q.readVarint();
          else if (t === 2) q.readPackedVarint(x.keys);
          else if (t === 3) q.readPackedVarint(x.vals);
          else if (t === 8) q.readPackedSVarint(x.refs);
        }, w);
        const tags = tagsOf(w.keys, w.vals, b.strings);
        if (!tags) return;
        let ref = 0;
        const refs = w.refs.map((delta) => (ref += delta));
        opts.onWay({ id: w.id, tags, refs });
      }
    },
    null,
  );
}

/** Calls onNode / onWay for every node / tagged way in the file, in file order (nodes come first). */
export function readOsmPbf(path: string, opts: ReadOptions): void {
  const fd = openSync(path, 'r');
  try {
    let pos = 0;
    for (;;) {
      const lenBuf = readExactly(fd, 4, pos);
      if (!lenBuf) break;
      const headerLen = lenBuf.readUInt32BE(0);
      if (headerLen > MAX_HEADER) throw new Error('bad .osm.pbf blob header');
      pos += 4;
      const header = { type: '', size: 0 };
      new PbfReader(readExactly(fd, headerLen, pos)!).readFields(
        (tag, h, p) => {
          if (tag === 1) h.type = p.readString();
          else if (tag === 3) h.size = p.readVarint();
        },
        header,
      );
      pos += headerLen;
      if (header.size > MAX_BLOB) throw new Error('bad .osm.pbf blob size');
      const blob = readExactly(fd, header.size, pos)!;
      pos += header.size;
      if (header.type !== 'OSMData') continue;
      const block = readBlock(blobData(blob));
      for (const g of block.groups) readGroup(g, block, opts);
    }
  } finally {
    closeSync(fd);
  }
}
