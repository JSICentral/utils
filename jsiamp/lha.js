// Unpacks LHA archives, the Amiga's favourite. Our own code, written from the published format.
// Handles -lh0- (not squashed), -lh1- (old .lzh files), and -lh4- to -lh7-.
const HUGE = 3e8
const crcTab = Uint16Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? i >> 1 ^ 0xa001 : i >> 1; return i })
export function crc16(u) { let c = 0; for (let i = 0; i < u.length; i++) c = c >> 8 ^ crcTab[(c ^ u[i]) & 255]; return c }

class Bits {
  constructor(u) { this.u = u; this.p = 0; this.b = 0; this.n = 0 }
  one() { if (!this.n) { if (this.p > this.u.length + 64) throw Error('cut'); this.b = this.u[this.p++] || 0; this.n = 8 } return this.b >> --this.n & 1 }
  get(k) { let v = 0; while (k--) v = v << 1 | this.one(); return v }
}
// Canonical Huffman: shorter codes first, then in symbol order
function table(len) {
  const count = new Uint16Array(17), at = new Uint16Array(17); for (const l of len) count[l]++
  count[0] = 0; for (let i = 1; i < 17; i++) at[i] = at[i - 1] + count[i - 1]
  const sym = new Uint16Array(len.length), next = at.slice(); for (let s = 0; s < len.length; s++) if (len[s]) sym[next[len[s]]++] = s
  return { count, sym }
}
function read(bits, t) {
  if (t.only != null) return t.only
  let code = 0, first = 0, index = 0
  for (let l = 1; l < 17; l++) { code |= bits.one(); const c = t.count[l]; if (code - c < first) return t.sym[index + code - first]; index += c; first = first + c << 1; code <<= 1 }
  throw Error('bad code')
}
function copy(out, o, dist, n) { // before the start of the file, the window is full of spaces
  for (let i = o - dist, end = Math.min(out.length, o + n); o < end; i++, o++) out[o] = i < 0 ? 32 : out[i]
  return o
}
function modern(u, size, method) { // -lh4- to -lh7-: blocks, each with its own code tables
  const bits = new Bits(u), out = new Uint8Array(size), big = method > 5, NP = method === 7 ? 17 : big ? 16 : 14, PB = big ? 5 : 4
  const lens = (max, wide, gap) => {
    const n = bits.get(wide); if (!n) return { only: bits.get(wide) }
    const len = new Uint8Array(max); let i = 0
    while (i < n) { let c = bits.get(3); if (c === 7) while (bits.one()) if (++c > 16) throw Error('bad code'); if (i >= max) throw Error('bad code'); len[i++] = c; if (i === gap) i += bits.get(2) }
    return table(len)
  }
  let o = 0
  while (o < size) {
    let left = bits.get(16) || 65536, codes; const small = lens(19, 5, 3), n = bits.get(9)
    if (!n) codes = { only: bits.get(9) }
    else {
      const len = new Uint8Array(510); let i = 0
      while (i < n) { const c = read(bits, small); if (c > 2) { if (i > 509) throw Error('bad code'); len[i++] = c - 2 } else i += c === 0 ? 1 : c === 1 ? bits.get(4) + 3 : bits.get(9) + 20 }
      codes = table(len)
    }
    const far = lens(NP, PB, -1)
    while (left-- && o < size) {
      const c = read(bits, codes); if (c < 256) { out[o++] = c; continue }
      const p = read(bits, far); o = copy(out, o, (p > 1 ? 2 ** (p - 1) + bits.get(p - 1) : p) + 1, c - 253)
    }
  }
  return out
}
const FAR = table(Uint8Array.from({ length: 64 }, (_, i) => i < 1 ? 3 : i < 4 ? 4 : i < 12 ? 5 : i < 24 ? 6 : i < 48 ? 7 : 8))
function old(u, size) { // -lh1-: one code tree that rearranges itself as it goes
  const N = 314, T = N * 2 - 1, ROOT = T - 1, bits = new Bits(u), out = new Uint8Array(size)
  const freq = new Uint32Array(T + 1), up = new Int32Array(T + N), kid = new Int32Array(T)
  for (let i = 0; i < N; i++) { freq[i] = 1; kid[i] = i + T; up[i + T] = i }
  for (let i = 0, j = N; j <= ROOT; i += 2, j++) { freq[j] = freq[i] + freq[i + 1]; kid[j] = i; up[i] = up[i + 1] = j }
  freq[T] = 0xffff; up[ROOT] = 0
  const rebuild = () => {
    let j = 0; for (let i = 0; i < T; i++) if (kid[i] >= T) { freq[j] = freq[i] + 1 >> 1; kid[j++] = kid[i] }
    for (let i = 0, j = N; j < T; i += 2, j++) {
      const f = freq[i] + freq[i + 1]; let k = j - 1; while (f < freq[k]) k--; k++
      freq.copyWithin(k + 1, k, j); kid.copyWithin(k + 1, k, j); freq[k] = f; kid[k] = i
    }
    for (let i = 0; i < T; i++) { const k = kid[i]; up[k] = i; if (k < T) up[k + 1] = i }
  }
  const seen = c => {
    if (freq[ROOT] === 0x8000) rebuild()
    c = up[c + T]
    do {
      const f = ++freq[c]; let l = c + 1
      if (f > freq[l]) {
        while (f > freq[l + 1]) l++
        freq[c] = freq[l]; freq[l] = f
        const i = kid[c], j = kid[l]; up[i] = l; if (i < T) up[i + 1] = l
        kid[l] = i; up[j] = c; if (j < T) up[j + 1] = c
        kid[c] = j; c = l
      }
      c = up[c]
    } while (c)
  }
  let o = 0
  while (o < size) {
    let c = kid[ROOT]; while (c < T) c = kid[c + bits.one()]
    c -= T; seen(c)
    if (c < 256) out[o++] = c; else { const p = read(bits, FAR); o = copy(out, o, (p << 6 | bits.get(6)) + 1, c - 253) }
  }
  return out
}
export function unpack(u, method, size, crc) { // squashed bytes -> the original file
  if (size > HUGE) throw Error('This file is too big to unpack here.')
  let out
  try {
    if (method === '-lh0-' || method === '-lz4-') out = u.slice(0, size)
    else if (method === '-lh1-') out = old(u, size)
    else if (/^-lh[4-7]-$/.test(method)) out = modern(u, size, +method[3])
  } catch { throw Error('This file is damaged inside the archive.') }
  if (!out) throw Error(`This file is packed in a way I cannot unpack (${method}).`)
  if (out.length !== size || crc != null && crc16(out) !== crc) throw Error('This file is damaged inside the archive.')
  return out
}
