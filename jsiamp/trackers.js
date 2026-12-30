// Reads the samples out of Scream Tracker 3 (S3M), FastTracker 2 (XM) and Impulse Tracker (IT) tunes.
// Each reader returns [{ n, name, data, right?, ... }]: Int8Array or Int16Array, exactly as stored in the tune.
const T = (u, o, n) => String.fromCharCode(...u.subarray(o, o + n))
const text = (u, o, n) => T(u, o, n).replace(/\0.*$/s, '').replace(/[\x00-\x1f\x7f-\xa0]/g, ' ').trim()
const NOTES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-']
const view = u => new DataView(u.buffer, u.byteOffset, u.length)

// Speed: the rate at C-5 (the trackers' middle C), and at the note the tune uses most
function finish(s, c5, notes, from, to, looped) {
  const semi = [...notes].sort((a, b) => b[1] - a[1])[0]?.[0], clamp = r => Math.max(100, Math.min(384000, Math.round(r))), n = s.data.length
  const ok = looped && from < to && from < n && to - from > 2
  return { ...s, std: 'C-5', base: clamp(c5), rate: clamp(c5 * 2 ** ((semi || 0) / 12)), note: semi == null ? '' : NOTES[((semi % 12) + 12) % 12] + Math.floor(semi / 12 + 5), root: Math.max(0, Math.min(127, 60 + (semi || 0))), loopFrom: ok ? from : -1, loopTo: ok ? Math.min(n, to) : -1 }
}
function pcm(u, at, len, wide, signed) { // len in samples
  const have = Math.max(0, Math.min(len, Math.floor((u.length - at) / (wide ? 2 : 1)))), out = wide ? new Int16Array(have) : new Int8Array(have)
  if (wide) for (let i = 0, p = at; i < have; i++, p += 2) out[i] = (u[p] | u[p + 1] << 8) ^ (signed ? 0 : 0x8000)
  else for (let i = 0; i < have; i++) out[i] = u[at + i] ^ (signed ? 0 : 0x80)
  return out
}
const tally = (map, k, semi, times) => { let m = map.get(k); if (!m) map.set(k, m = new Map()); m.set(semi, (m.get(semi) || 0) + times) }
const plays = orders => { const m = new Map(); for (const p of orders) m.set(p, (m.get(p) || 0) + 1); return m }

export function s3m(u) {
  if (T(u, 44, 4) !== 'SCRM') return null
  const d = view(u), nOrd = d.getUint16(32, true), nIns = d.getUint16(34, true), nPat = d.getUint16(36, true), signed = d.getUint16(42, true) === 1
  const list = 96 + nOrd, used = new Map(), names = []
  for (const [pat, times] of plays(u.subarray(96, 96 + nOrd))) {
    if (pat >= nPat) continue
    let p = d.getUint16(list + nIns * 2 + pat * 2, true) * 16; if (!p) continue
    const last = new Array(32).fill(0); p += 2
    for (let row = 0; row < 64 && p < u.length;) {
      const b = u[p++]; if (!b) { row++; continue }
      let note = 255, fx = 0; const c = b & 31
      if (b & 32) { note = u[p++]; const i = u[p++]; if (i) last[c] = i }
      if (b & 64) p++
      if (b & 128) { fx = u[p]; p += 2 }
      if (note < 254 && last[c] && fx !== 7 && fx !== 12) tally(used, last[c], ((note >> 4) - 4) * 12 + (note & 15), times) // G and L slide to a note
    }
  }
  const out = []
  for (let i = 0; i < nIns; i++) {
    const o = d.getUint16(list + i * 2, true) * 16; if (!o || o + 80 > u.length) continue
    const name = text(u, o + 48, 28); names.push(name)
    const len = d.getUint32(o + 16, true), fl = u[o + 31], wide = !!(fl & 4), at = (u[o + 13] << 16 | u[o + 14] | u[o + 15] << 8) * 16
    if (u[o] !== 1 || len < 4 || !at || u[o + 30]) continue // not a sample, empty, or packed
    const data = pcm(u, at, len, wide, signed), right = fl & 2 ? pcm(u, at + len * (wide ? 2 : 1), len, wide, signed) : null
    if (data.length < 4) continue
    out.push(finish({ n: i + 1, name: name || text(u, o + 1, 12), data, right, cut: data.length < len }, d.getUint32(o + 32, true) || 8363, used.get(i + 1) || [], d.getUint32(o + 20, true), d.getUint32(o + 24, true), fl & 1))
  }
  out.names = names; return out
}

export function xm(u) {
  if (T(u, 0, 17) !== 'Extended Module: ') return null
  const d = view(u), songLen = d.getUint16(64, true), ch = d.getUint16(68, true), nPat = d.getUint16(70, true), nIns = d.getUint16(72, true), old = d.getUint16(58, true) < 0x104
  if (old) return null // very early files keep their parts in a different order
  const hits = new Map(), pats = plays(u.subarray(80, 80 + Math.min(256, songLen))); let p = 60 + d.getUint32(60, true)
  for (let i = 0; i < nPat; i++) {
    const rows = d.getUint16(p + 5, true), size = d.getUint16(p + 7, true), times = pats.get(i); let q = p + d.getUint32(p, true); p = q + size
    if (!times || !size) continue
    const last = new Array(ch).fill(0)
    for (let r = 0; r < rows; r++) for (let c = 0; c < ch && q < p; c++) {
      const b = u[q]; let note = 0, ins = 0, vol = 0, fx = 0
      if (b & 128) { q++; if (b & 1) note = u[q++]; if (b & 2) ins = u[q++]; if (b & 4) vol = u[q++]; if (b & 8) fx = u[q++]; if (b & 16) q++ } else { note = b; ins = u[q + 1]; vol = u[q + 2]; fx = u[q + 3]; q += 5 }
      if (ins) last[c] = ins
      if (note && note < 97 && last[c] && fx !== 3 && fx !== 5 && vol < 0xf0) tally(hits, last[c], note, times)
    }
  }
  const out = [], names = []
  for (let i = 0; i < nIns && p + 29 <= u.length; i++) {
    const count = d.getUint16(p + 27, true), title = text(u, p + 4, 22), keys = p + 33, step = count ? d.getUint32(p + 29, true) || 40 : 0; names.push(title)
    const used = new Map(); if (count) for (const [note, times] of hits.get(i + 1) || []) tally(used, u[keys + note - 1], note - 49, times)
    p += d.getUint32(p, true); let at = p + count * step
    for (let k = 0; k < count; k++, p += step) {
      const bytes = d.getUint32(p, true), type = u[p + 14], wide = !!(type & 16), two = !!(type & 32), start = at, div = (wide ? 2 : 1) * (two ? 2 : 1), packed = u[p + 17] === 0xad
      at += packed ? 16 + (bytes + 1 >> 1) : bytes
      if (bytes < 4 || packed) continue
      const len = Math.floor(bytes / div), undo = a => { let v = 0; for (let j = 0; j < a.length; j++) a[j] = v = v + a[j]; return a } // stored as differences
      const data = undo(pcm(u, start, len, wide, true)), right = two ? undo(pcm(u, start + len * (wide ? 2 : 1), len, wide, true)) : null
      if (data.length < 4) continue
      const from = d.getUint32(p + 4, true) / div, own = text(u, p + 18, 22)
      if (own && own !== title) names.push('   ' + own)
      out.push(finish({ n: count > 1 ? String(i + 1).padStart(2, '0') + '-' + (k + 1) : i + 1, name: own || title, data, right, cut: data.length < len }, 8363 * 2 ** ((d.getInt8(p + 16) + d.getInt8(p + 13) / 128) / 12), used.get(k) || [], from, from + d.getUint32(p + 8, true) / div, type & 3))
    }
    p = at
  }
  out.names = names; return out
}

export function it(u) {
  if (T(u, 0, 4) !== 'IMPM') return null
  const d = view(u), nOrd = d.getUint16(32, true), nIns = d.getUint16(34, true), nSmp = d.getUint16(36, true), nPat = d.getUint16(38, true), byIns = !!(d.getUint16(44, true) & 4)
  const off = (i, k) => d.getUint32(192 + nOrd + (k + i) * 4, true), used = new Map(), names = []
  for (const [pat, times] of plays(u.subarray(192, 192 + nOrd))) {
    const o = pat < nPat ? off(pat, nIns + nSmp) : 0; if (!o) continue
    const end = o + 8 + d.getUint16(o, true), rows = d.getUint16(o + 2, true), mask = [], note = [], ins = [], fx = [], vol = [], cur = []
    for (let row = 0, p = o + 8; row < rows && p < end;) {
      const b = u[p++]; if (!b) { row++; continue }
      const c = b - 1 & 63; if (b & 128) mask[c] = u[p++]
      const m = mask[c]; let n = -1, f = 0, v = -1
      if (m & 1) n = note[c] = u[p++]
      if (m & 2) cur[c] = ins[c] = u[p++]
      if (m & 4) v = vol[c] = u[p++]
      if (m & 8) { f = fx[c] = u[p]; p += 2 }
      if (m & 16) n = note[c]
      if (m & 32) cur[c] = ins[c]
      if (m & 64) v = vol[c]
      if (m & 128) f = fx[c]
      if (!(n >= 0 && n < 120) || !cur[c] || f === 7 || f === 12 || v >= 193 && v <= 202) continue
      if (!byIns) { tally(used, cur[c], n - 60, times); continue }
      const io = cur[c] <= nIns ? off(cur[c] - 1, 0) : 0; if (io) tally(used, u[io + 65 + n * 2], u[io + 64 + n * 2] - 60, times) // an instrument picks a sample and pitch for each key
    }
  }
  const out = []
  if (byIns) for (let i = 0; i < nIns; i++) { const t = text(u, off(i, 0) + 32, 26); if (t) names.push(t) }
  for (let i = 0; i < nSmp; i++) {
    const o = off(i, nIns); if (!o || T(u, o, 4) !== 'IMPS') continue
    const name = text(u, o + 20, 26), fl = u[o + 18], cvt = u[o + 46], len = d.getUint32(o + 48, true), at = d.getUint32(o + 72, true), wide = !!(fl & 2); names.push(name)
    if (!(fl & 1) || len < 4 || cvt === 0xff) continue
    let data, right = null, pos = { p: at }
    try {
      const read = () => { if (fl & 8) return unpack(u, d, pos, len, wide, cvt & 4); const a = pcm(u, pos.p, len, wide, cvt & 1); pos.p += len * (wide ? 2 : 1); return a }
      data = read(); if (fl & 4) right = read()
    } catch { continue }
    if (data.length < 4) continue
    out.push(finish({ n: i + 1, name: name || text(u, o + 4, 12), data, right, cut: data.length < len }, d.getUint32(o + 60, true) || 8363, used.get(i + 1) || [], d.getUint32(o + 52, true), d.getUint32(o + 56, true), fl & 16))
  }
  out.names = names; return out
}
// Impulse Tracker's own sample packing: differences, in as few bits as each stretch needs
function unpack(u, d, pos, len, wide, twice) {
  const out = wide ? new Int16Array(len) : new Int8Array(len), top = wide ? 17 : 9, full = wide ? 16 : 8, pick = wide ? 4 : 3
  for (let done = 0; done < len;) {
    const size = d.getUint16(pos.p, true), end = pos.p + 2 + size, stop = Math.min(len, done + (wide ? 0x4000 : 0x8000)); let p = pos.p + 2, buf = 0, have = 0, w = top, a = 0, b = 0
    const bits = n => { let v = 0; for (let k = 0; k < n;) { if (!have) { if (p >= end) throw Error('ran out'); buf = u[p++]; have = 8 } const t = Math.min(n - k, have); v |= (buf & (1 << t) - 1) << k; buf >>= t; have -= t; k += t } return v }
    while (done < stop) {
      let v = bits(w)
      if (w < 7) { if (v === 1 << w - 1) { v = bits(pick) + 1; w = v < w ? v : v + 1; continue } }
      else if (w < top) { const edge = ((1 << full) - 1 >> top - w) - (wide ? 8 : 4); if (v > edge && v <= edge + full) { v -= edge; w = v < w ? v : v + 1; continue } }
      else if (v & 1 << full) { w = (v + 1) & 255; if (w > top || !w) throw Error('bad width'); continue }
      const s = 32 - Math.min(w, full); v = v << s >> s
      a += v; b += a; out[done++] = twice ? b : a // the array keeps only the low bits, as the format expects
    }
    pos.p = end
  }
  return out
}
