// What is this file? Amiga names come as "mod.tune" as often as "tune.mod", so check both ends, then the contents.
const MOD = 'mptm mod s3m xm it 667 669 amf ams c67 cba dbm digi dmf dsm dsym dtm etx far fc fc13 fc14 fmt fst ftm imf ims ice j2b m15 mdl med mmd0 mmd1 mmd2 mmd3 mms mt2 mtm mus nst okt okta plm psm pt36 ptm puma rtm sfx sfx2 smod st st26 stk stm stx stp symmod tcb gmc gtk gt2 ult unic wow xmf gdm mo3 oxm umx xpk ppm mmcmp ntk pp'.split(' ')
const AUDIO = 'wav wave mp3 mp2 mpga ogg oga opus flac m4a aac webm'.split(' ')
const SMP = '8svx svx iff aif aiff aifc snd'.split(' ')
const JUNK = 'info jpg jpeg png gif bmp ico txt doc docx pdf rtf nfo diz htm html xml ini db exe dll lnk url zip lha lzh lzx rar 7z gz adf dms hdf ilbm lbm mp4 avi mov wmv mkv m3u pls'.split(' ')

export function guess(name) {
  const n = name.toLowerCase(), p = n.split('.')
  if (p.length < 2 || n[0] === '.') return n[0] === '.' ? 'junk' : null
  const ext = p[p.length - 1], pre = p[0]
  if (JUNK.includes(ext)) return 'junk'
  if (AUDIO.includes(ext)) return 'audio'
  if (SMP.includes(ext)) return 'sample'
  if (MOD.includes(ext) || MOD.includes(pre)) return 'mod'
  return SMP.includes(pre) ? 'sample' : null
}

const tag = (u, o, n) => String.fromCharCode(...u.subarray(o, o + n))
export function sniff(u) {
  const a = tag(u, 0, 4), form = tag(u, 8, 4)
  if (a === 'FORM' && /8SVX|AIF[FC]/.test(form)) return 'sample'
  if (a === 'RIFF' && form === 'WAVE' || a === 'OggS' || a === 'fLaC' || a.startsWith('ID3') || tag(u, 4, 4) === 'ftyp') return 'audio'
  if (/^(IMPM|MMD[0-3]|OKTA|PP20|XPKF|FC1\d|SMOD|DBM0|MTM|ziRC)/.test(a) || tag(u, 0, 15) === 'Extended Module' || tag(u, 44, 4) === 'SCRM') return 'mod'
  if (u.length >= 1084 && /^(M\.K\.|M!K!|M&K!|N\.T\.|FLT\d|CD81|OKTA|\dCHN|\d\dCH|\d\dCN|TDZ\d)$/.test(tag(u, 1080, 4))) return 'mod'
  if (u[0] === 0xff && (u[1] & 0xe6) >= 0xe2 && (u[2] >> 4) < 15 && (u[2] >> 4) > 0 && (u[2] & 12) !== 12) return 'audio'
  return null
}

// Amiga IFF 8SVX and AIFF samples -> WAV, so every browser can play them.
export function toWav(buf) {
  const d = new DataView(buf), u = new Uint8Array(buf), kind = tag(u, 8, 4)
  const s = { rate: 8363, ch: 1, bits: 8, le: false, packed: 0, name: '' }; let body = null
  for (let p = 12; p + 8 <= u.length;) {
    const id = tag(u, p, 4), len = d.getUint32(p + 4), q = p + 8
    if (id === 'VHDR') { s.one = d.getUint32(q) + d.getUint32(q + 4); s.rate = d.getUint16(q + 12) || 8363; s.oct = u[q + 14]; s.packed = u[q + 15] }
    if (id === 'CHAN' && d.getUint32(q) === 6) s.ch = 2
    if (id === 'NAME') s.name = tag(u, q, Math.min(len, 80)).replace(/\0.*/, '').trim()
    if (id === 'COMM') {
      s.ch = d.getUint16(q); s.bits = d.getUint16(q + 6)
      s.rate = Math.round(d.getUint32(q + 10) * 2 ** ((d.getUint16(q + 8) & 0x7fff) - 16383 - 31))
      if (kind === 'AIFC') { const c = tag(u, q + 18, 4); if (c === 'sowt') s.le = true; else if (c !== 'NONE' && c !== 'twos') throw Error('packed AIFC') }
    }
    if (id === 'BODY') body = u.subarray(q, q + len)
    if (id === 'SSND') body = u.subarray(q + 8 + d.getUint32(q), q + len)
    p = q + len + (len & 1)
  }
  if (!body || !body.length || !s.rate) throw Error('empty sample')
  let pcm // one Int16Array per channel
  if (kind === '8SVX') {
    let parts = s.ch === 2 ? [body.subarray(0, body.length >> 1), body.subarray(body.length >> 1)] : [body]
    if (s.packed === 1) parts = parts.map(fib)
    // several octaves can follow each other in one file: play the first, highest one
    if (s.oct > 1 && s.one > 0) parts = parts.map(x => x.subarray(0, s.one))
    pcm = parts.map(x => Int16Array.from(x, v => (v << 24 >> 24) * 256))
  } else {
    const w = s.bits + 7 >> 3, n = Math.floor(body.length / (w * s.ch))
    pcm = Array.from({ length: s.ch }, (_, c) => { const o = new Int16Array(n); for (let i = 0; i < n; i++) { const k = (i * s.ch + c) * w; const hi = s.le ? body[k + w - 1] : body[k], lo = w > 1 ? (s.le ? body[k + w - 2] : body[k + 1]) : 0; o[i] = hi << 8 | lo } return o })
  }
  const hold = Math.max(1, Math.ceil(22050 / s.rate)), ch = pcm.length, n = pcm[0].length * hold
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2)), w4 = (o, t) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)))
  w4(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w4(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true)
  out.setUint32(24, s.rate * hold, true); out.setUint32(28, s.rate * hold * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w4(36, 'data'); out.setUint32(40, n * ch * 2, true)
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) out.setInt16(44 + (i * ch + c) * 2, pcm[c][i / hold | 0], true)
  return { blob: new Blob([out], { type: 'audio/wav' }), rate: s.rate, ch, bits: kind === '8SVX' ? 8 : s.bits, name: s.name, kind: kind === '8SVX' ? 'IFF 8SVX' : kind }
}
function fib(x) { // 8SVX Fibonacci-delta packing
  const T = [-34, -21, -13, -8, -5, -3, -2, -1, 0, 1, 2, 3, 5, 8, 13, 21], o = new Uint8Array((x.length - 2) * 2)
  let v = x[1] << 24 >> 24
  for (let i = 0; i < o.length; i++) { const b = x[2 + (i >> 1)]; v = v + T[i & 1 ? b & 15 : b >> 4] << 24 >> 24; o[i] = v }
  return o
}
export function wavInfo(u) {
  const d = new DataView(u.buffer, u.byteOffset, u.length)
  for (let p = 12; p + 24 <= u.length; p += 8 + d.getUint32(p + 4, true) + (d.getUint32(p + 4, true) & 1)) if (tag(u, p, 4) === 'fmt ') return { ch: d.getUint16(p + 10, true), rate: d.getUint32(p + 12, true), bits: d.getUint16(p + 22, true) }
}
