// Pulls the samples out of tunes and saves them as WAVs. ProTracker-style MODs are read here, the rest in trackers.js.
import { s3m, xm, it } from './trackers.js'
const T = (u, o, n) => String.fromCharCode(...u.subarray(o, o + n))
const CLOCK = 3546895 // PAL Amiga: samples per second = CLOCK / period
const C2 = 428, NOTES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-']
const semis = p => Math.round(12 * Math.log2(C2 / p)), noteName = p => { const s = semis(p) + 24; return NOTES[(s % 12 + 12) % 12] + Math.floor(s / 12) }

export function modSamples(u) {
  if (u.length < 700) return null
  const tag = u.length >= 1084 ? T(u, 1080, 4) : ''
  let ch = /^(M\.K\.|M!K!|M&K!|N\.T\.|FLT4)$/.test(tag) ? 4 : /^(FLT8|CD81|OKTA)$/.test(tag) ? 8 : /^\dCHN$/.test(tag) ? +tag[0] : /^\d\dC[HN]$/.test(tag) ? +tag.slice(0, 2) : 0
  const old = !ch, count = old ? 15 : 31, list = 20 + count * 30, songLen = u[list]
  if (old) ch = 4 // the first Soundtracker files had 15 samples and no marker
  if (!songLen || songLen > 128) return null
  const d = new DataView(u.buffer, u.byteOffset, u.length), order = u.subarray(list + 2, list + 130), heads = []
  let total = 0
  for (let i = 0; i < count; i++) {
    const p = 20 + i * 30, len = d.getUint16(p + 22) * 2, vol = u[p + 25]
    if (u[p + 24] > 15 || vol > 64) return null
    const from = d.getUint16(p + 26) * (old ? 1 : 2), loop = d.getUint16(p + 28) * 2, ft = u[p + 24]
    heads.push({ n: i + 1, name: [...u.subarray(p, p + 22)].map(c => c >= 32 && c < 127 || c > 160 ? String.fromCharCode(c) : ' ').join('').trim(), len, vol, fine: ft > 7 ? ft - 16 : ft, from, loop }); total += len
  }
  if (!total || order.some(x => x > 127)) return null
  const start = list + (old ? 130 : 134), size = ch * 256, end = o => start + (Math.max(...o) + 1) * size
  let p = end(order)
  if (p + total > u.length && end(order.subarray(0, songLen)) + total <= u.length) p = end(order.subarray(0, songLen))
  if (old && p + total > u.length + 1024) return null
  // Which note does the tune play each sample at? Count them, in the order the tune runs. Slides to a note don't count.
  const used = heads.map(() => new Map()), last = new Array(ch).fill(0)
  for (const pat of order.subarray(0, songLen)) for (let r = 0; r < 64; r++) for (let c = 0; c < ch; c++) {
    const o = start + pat * size + (r * ch + c) * 4; if (o + 4 > u.length) continue
    const s = u[o] & 240 | u[o + 2] >> 4, per = (u[o] & 15) << 8 | u[o + 1], fx = u[o + 2] & 15
    if (s) last[c] = s
    const m = used[last[c] - 1]; if (per && m && fx !== 3 && fx !== 5) m.set(per, (m.get(per) || 0) + 1)
  }
  const out = []
  for (const h of heads) {
    const data = u.subarray(Math.min(p, u.length), Math.min(p + h.len, u.length)); p += h.len
    if (data.length < 4) continue
    const looped = h.loop > 2 && h.from + 2 < data.length
    out.push({ ...h, data, ...speeds([...used[h.n - 1]].sort((a, b) => b[1] - a[1])[0]?.[0], h.fine), loopFrom: looped ? h.from : -1, loopTo: looped ? Math.min(data.length, h.from + h.loop) : -1, cut: data.length < h.len })
  }
  return out.length ? out : null
}
function speeds(per, fine) {
  const f = 2 ** (fine / 96), base = Math.round(CLOCK / C2 * f)
  return { std: 'C-2', base, rate: per ? Math.round(CLOCK / per * f) : base, note: per ? noteName(per) : '', root: per ? Math.max(0, Math.min(127, 60 + semis(per))) : 60 }
}
// The samples of any tune we can read: MOD, S3M, XM or IT. null for other formats.
export function tuneSamples(u) {
  for (const f of [s3m, xm, it]) { const l = f(u); if (l) return l.length ? l : null }
  return modSamples(u)
}
// The same data, nothing resampled. Loop points go in a "smpl" block, which trackers and samplers read.
export function sampleWav(s, plain) { // plain: at the format's standard note instead of the speed heard in the tune
  const rate = plain ? s.base : s.rate, wide = s.data instanceof Int16Array, ch = s.right ? 2 : 1, step = ch * (wide ? 2 : 1), len = s.data.length, n = len * step, pad = n & 1, loop = s.loopFrom >= 0
  const u = new Uint8Array(44 + n + pad + (loop ? 68 : 0)), d = new DataView(u.buffer), w = (o, t) => { for (let i = 0; i < t.length; i++) u[o + i] = t.charCodeAt(i) }
  w(0, 'RIFF'); d.setUint32(4, u.length - 8, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, ch, true); d.setUint32(24, rate, true); d.setUint32(28, rate * step, true); d.setUint16(32, step, true); d.setUint16(34, wide ? 16 : 8, true); w(36, 'data'); d.setUint32(40, n, true)
  for (let c = 0; c < ch; c++) { const a = c ? s.right : s.data; for (let i = 0, o = 44 + c * (wide ? 2 : 1); i < len; i++, o += step) if (wide) d.setInt16(o, a[i] || 0, true); else u[o] = a[i] ^ 128 }
  if (loop) { const o = 44 + n + pad; w(o, 'smpl'); d.setUint32(o + 4, 60, true); d.setUint32(o + 16, Math.round(1e9 / rate), true); d.setUint32(o + 20, plain ? 60 : s.root, true); d.setUint32(o + 36, 1, true); d.setUint32(o + 52, s.loopFrom, true); d.setUint32(o + 56, s.loopTo - 1, true) }
  return u
}
export const fileName = s => String(s.n).padStart(2, '0') + ' ' + (s.name.replace(/^st-[0-9a-z]{2}:/i, '').replace(/[^\p{L}\p{N} ._()-]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '') || 'sample') + '.wav'
export function zipUp(files) { // [[name, bytes]], stored without squashing
  const enc = new TextEncoder(), crc = u => { let c = -1; for (const b of u) { c ^= b; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0) } return ~c >>> 0 }
  const now = new Date(), date = Math.max(0, now.getFullYear() - 1980) << 9 | now.getMonth() + 1 << 5 | now.getDate(), time = now.getHours() << 11 | now.getMinutes() << 5
  const parts = [], dir = []; let at = 0
  for (const [name, u] of files) {
    const n = enc.encode(name), h = new Uint8Array(30 + n.length), d = new DataView(h.buffer)
    d.setUint32(0, 0x04034b50, true); d.setUint16(4, 20, true); d.setUint16(6, 0x800, true); d.setUint16(10, time, true); d.setUint16(12, date, true); d.setUint32(14, crc(u), true); d.setUint32(18, u.length, true); d.setUint32(22, u.length, true); d.setUint16(26, n.length, true); h.set(n, 30)
    const c = new Uint8Array(46 + n.length), e = new DataView(c.buffer); e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); c.set(h.subarray(4, 30), 6); e.setUint32(42, at, true); c.set(n, 46)
    parts.push(h, u); dir.push(c); at += h.length + u.length
  }
  const len = dir.reduce((a, c) => a + c.length, 0), z = new Uint8Array(22), d = new DataView(z.buffer)
  d.setUint32(0, 0x06054b50, true); d.setUint16(8, files.length, true); d.setUint16(10, files.length, true); d.setUint32(12, len, true); d.setUint32(16, at, true)
  return new Blob([...parts, ...dir, z], { type: 'application/zip' })
}
