import { inflateSync } from 'node:zlib';

/**
 * Minimal WOFF 1.0 reader: returns the set of Unicode code points the font
 * maps to a real glyph (cmap formats 4 and 12). Used to prove the self-hosted
 * fonts actually contain "₦" (U+20A6) and "é" (U+00E9).
 */
export function woffCodepoints(buf: Buffer): Set<number> {
  if (buf.toString('ascii', 0, 4) !== 'wOFF') throw new Error('not a WOFF 1.0 file');
  const numTables = buf.readUInt16BE(12);
  let cmap: Buffer | null = null;
  for (let i = 0; i < numTables; i++) {
    const e = 44 + i * 20;
    if (buf.toString('ascii', e, e + 4) !== 'cmap') continue;
    const offset = buf.readUInt32BE(e + 4);
    const compLength = buf.readUInt32BE(e + 8);
    const origLength = buf.readUInt32BE(e + 12);
    const raw = buf.subarray(offset, offset + compLength);
    cmap = compLength < origLength ? inflateSync(raw) : Buffer.from(raw);
  }
  if (!cmap) throw new Error('font has no cmap table');

  const out = new Set<number>();
  const n = cmap.readUInt16BE(2);
  for (let i = 0; i < n; i++) {
    const rec = 4 + i * 8;
    const platform = cmap.readUInt16BE(rec);
    const encoding = cmap.readUInt16BE(rec + 2);
    const sub = cmap.readUInt32BE(rec + 4);
    const isUnicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!isUnicode) continue;
    const format = cmap.readUInt16BE(sub);
    if (format === 4) {
      const segX2 = cmap.readUInt16BE(sub + 6);
      const ends = sub + 14;
      const starts = ends + segX2 + 2;
      const deltas = starts + segX2;
      const rangeOffsets = deltas + segX2;
      for (let s = 0; s < segX2 / 2; s++) {
        const end = cmap.readUInt16BE(ends + s * 2);
        const start = cmap.readUInt16BE(starts + s * 2);
        const delta = cmap.readInt16BE(deltas + s * 2);
        const roAddr = rangeOffsets + s * 2;
        const ro = cmap.readUInt16BE(roAddr);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let glyph: number;
          if (ro === 0) glyph = (c + delta) & 0xffff;
          else {
            const g = cmap.readUInt16BE(roAddr + ro + (c - start) * 2);
            glyph = g === 0 ? 0 : (g + delta) & 0xffff;
          }
          if (glyph !== 0) out.add(c);
        }
      }
    } else if (format === 12) {
      const groups = cmap.readUInt32BE(sub + 12);
      for (let g = 0; g < groups; g++) {
        const at = sub + 16 + g * 12;
        const start = cmap.readUInt32BE(at);
        const end = cmap.readUInt32BE(at + 4);
        const startGlyph = cmap.readUInt32BE(at + 8);
        for (let c = start; c <= end; c++) if (startGlyph + (c - start) !== 0) out.add(c);
      }
    }
  }
  return out;
}
