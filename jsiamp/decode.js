// Reads the files you find in an Amiga folder: icons, WHDLoad slaves, disks, archives, programs and text.
// identify(bytes, name) -> { what, facts: [[label, value]], images, text, children, note }
import { unpack } from './lha.js'
import { guess, sniff } from './formats.js'
const S = (u, o, n) => { let s = ''; for (let i = o; i < o + n && i < u.length; i++) s += String.fromCharCode(u[i]); return s }
const Z = (u, o) => { let e = o; while (e < u.length && u[e]) e++; return latin(u.subarray(o, e)) }
const view = u => new DataView(u.buffer, u.byteOffset, u.length)
export const latin = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return s }
export const size = n => n < 1024 ? n + ' bytes' : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB' : (n / 1048576).toFixed(1) + ' MB'

export function identify(u, name = '') {
  const tries = [icon, zip, lha, disk, program, iff, packed, plain], r = { what: 'Data', facts: [], images: [] }
  for (const f of tries) try { const x = f(u, name); if (x) { Object.assign(r, x); break } } catch (e) { r.note = 'Part of this file is damaged or unusual, so some of it could not be read.' }
  return r
}

/* ---- Workbench icons (.info) ---- */
const MWB = [[149, 149, 149], [0, 0, 0], [255, 255, 255], [59, 103, 162], [123, 123, 123], [175, 175, 175], [170, 144, 124], [255, 169, 151]]
const KIND = { 1: 'disk', 2: 'drawer (folder)', 3: 'program', 4: 'project (document)', 5: 'Trashcan', 6: 'device', 7: 'Kickstart disk', 8: 'AppIcon' }
function icon(u) {
  if (u[0] !== 0xe3 || u[1] !== 0x10) return
  const d = view(u), type = u[48], facts = [['Icon for a', KIND[type] || 'unknown type ' + type]], images = []
  let p = 78
  if (d.getUint32(66)) p += 56
  const planar = () => {
    const w = d.getUint16(p + 4), h = d.getUint16(p + 6), n = d.getUint16(p + 8), has = d.getUint32(p + 10); p += 20
    if (!has || !w || !h || w > 1024 || h > 1024 || n > 8) return
    const row = (w + 15 >> 4) * 2, px = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let c = 0; for (let b = 0; b < n; b++) c |= (u[p + (b * h + y) * row + (x >> 3)] >> (7 - (x & 7)) & 1) << b
      px.set([...(MWB[c & 7]), c ? 255 : 0], (y * w + x) * 4)
    }
    p += row * h * n; images.push({ w, h, px, label: images.length ? 'Selected' : 'Normal' })
  }
  if (d.getUint32(22)) planar()
  if (d.getUint32(26)) planar()
  const str = () => { const n = d.getUint32(p), s = latin(u.subarray(p + 4, p + 4 + n)).replace(/\0.*$/s, ''); p += 4 + n; return s }
  if (d.getUint32(50)) { const t = str(); if (t) facts.push(['Opens with', t]) }
  const tips = [], ni = [[], []]
  if (d.getUint32(54)) { const n = d.getUint32(p) / 4 - 1; p += 4; for (let i = 0; i < n && p < u.length; i++) { const s = str(), m = s.match(/^IM([12])=([\s\S]*)$/); if (m) ni[m[1] - 1].push(m[2]); else if (s.trim() && !/DON'T EDIT THE FOLLOWING/.test(s)) tips.push(s) } }
  const stack = d.getInt32(74); if (stack > 0) facts.push(['Stack', stack + ' bytes'])
  // NewIcons keep a colour picture hidden in the tool types
  const nice = ni.map(l => l.length && newIcon(l)).filter(Boolean)
  const form = find(u, 'FORM', p)
  const glow = form >= 0 && S(u, form + 8, 4) === 'ICON' ? glowIcon(u, form) : []
  const best = glow.length ? glow : nice.length ? nice : images
  best.forEach((x, i) => x.label = i ? 'Selected' : 'Normal')
  if (glow.length) facts.push(['Picture', 'GlowIcon, full colour']); else if (nice.length) facts.push(['Picture', 'NewIcon, full colour'])
  const text = tips.length ? 'Settings (tool types)\n\n' + tips.join('\n') + (tips.some(t => /^\(.*=/.test(t)) ? '\n\nSettings in brackets are switched off.' : '') : 'This icon has no settings stored in it.'
  return { what: 'Workbench icon', facts, images: best, text }
}
const find = (u, t, o = 0) => { for (let i = o; i + t.length <= u.length; i++) if (u[i] === t.charCodeAt(0) && S(u, i, t.length) === t) return i; return -1 }
function newIcon(l) {
  const c = l[0], clear = c[0] === 'B', w = c.charCodeAt(1) - 33, h = c.charCodeAt(2) - 33, n = (c.charCodeAt(3) - 33 << 6) + c.charCodeAt(4) - 33
  if (!(w > 0 && h > 0 && n > 0 && n <= 256)) return
  const bits = (s, size) => { // 7 bits per character, runs of zeros packed; each line starts afresh
    const o = []; let a = 0, k = 0
    const put = v => { a = a << 7 | v; k += 7; while (k >= size) { k -= size; o.push(a >> k & (1 << size) - 1); a &= (1 << k) - 1 } }
    for (const ch of s) { const v = ch.charCodeAt(0); if (v >= 0x20 && v < 0x70) put(v - 0x20); else if (v >= 0xa1 && v <= 0xd0) put(v - 0xa1 + 0x50); else if (v > 0xd0) for (let i = v - 0xd0; i; i--) put(0) }
    return o
  }
  const pal = []; let i = 0
  while (pal.length < n * 3 && i < l.length) { pal.push(...bits(i ? l[i] : l[0].slice(5), 8)); i++ }
  let depth = 1; while (1 << depth < n) depth++
  const pix = []; for (; i < l.length; i++) pix.push(...bits(l[i], depth))
  return paint(w, h, pix, pal, clear ? 0 : -1)
}
function glowIcon(u, f) {
  const d = view(u), end = Math.min(u.length, f + 8 + d.getUint32(f + 4)), out = []; let w = 0, h = 0, pal = null
  for (let p = f + 12; p + 8 <= end;) {
    const id = S(u, p, 4), n = d.getUint32(p + 4), q = p + 8
    if (id === 'FACE') { w = u[q] + 1; h = u[q + 1] + 1 }
    if (id === 'IMAG' && w) {
      const fl = u[q + 2], depth = u[q + 5], nc = u[q + 1] + 1, ni = d.getUint16(q + 6) + 1, np = d.getUint16(q + 8) + 1
      const pix = u[q + 3] ? rle(u.subarray(q + 10, q + 10 + ni), depth, w * h) : u.subarray(q + 10, q + 10 + ni)
      if (fl & 2) { const b = u.subarray(q + 10 + ni, q + 10 + ni + np); pal = u[q + 4] ? rle(b, 8, nc * 3) : b }
      if (pal) out.push(paint(w, h, pix, pal, fl & 1 ? u[q] : -1))
    }
    p = q + n + (n & 1)
  }
  return out
}
function rle(b, depth, want) {
  const o = []; let bit = 0; const get = n => { let v = 0; while (n--) { v = v << 1 | b[bit >> 3] >> 7 - (bit & 7) & 1; bit++ } return v }
  while (o.length < want && bit + 8 <= b.length * 8) { const c = get(8); if (c > 128) { const v = get(depth); for (let i = 257 - c; i; i--) o.push(v) } else if (c < 128) for (let i = c + 1; i; i--) o.push(get(depth)) }
  return o
}
function paint(w, h, pix, pal, clear) {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) { const c = pix[i] || 0; px[i * 4] = pal[c * 3]; px[i * 4 + 1] = pal[c * 3 + 1]; px[i * 4 + 2] = pal[c * 3 + 2]; px[i * 4 + 3] = c === clear ? 0 : 255 }
  return { w, h, px }
}

/* ---- programs and WHDLoad slaves ---- */
const KEY = k => k >= 0x50 && k <= 0x59 ? 'F' + (k - 0x4f) : { 0x45: 'Esc', 0x5f: 'Help', 0x5d: 'keypad *', 0x5a: 'keypad (', 0x5b: 'keypad )', 0x46: 'Del', 0x40: 'Space', 0x43: 'keypad Enter', 0x44: 'Return' }[k] || 'key code $' + k.toString(16)
function program(u) {
  const d = view(u); if (u.length < 32 || d.getUint32(0) !== 0x3f3) return
  const at = find(u.subarray(0, 4096), 'WHDLOADS')
  if (at >= 4) {
    const s = at - 4, ver = d.getUint16(s + 12), fl = d.getUint16(s + 14), exp = ver >= 8 ? d.getInt32(s + 32) : 0, facts = []
    const txt = o => { const r = d.getUint16(s + o); return r ? Z(u, s + r) : '' }
    if (ver >= 10) { const n = txt(36), c = txt(38); if (n) facts.push(['Name', n]); if (c) facts.push(['Released', c]) }
    facts.push(['Chip memory', size(d.getUint32(s + 16))])
    if (exp) facts.push(['Extra memory', size(Math.abs(exp)) + (exp < 0 ? ', optional' : '')])
    const need = [fl & 16 && '68020 or better', fl & 32 && 'AGA (A1200 or A4000)'].filter(Boolean); facts.push(['Needs', need.join(', ') || 'any Amiga that runs WHDLoad'])
    if (ver >= 4 && u[s + 31]) facts.push(['Quit key', KEY(u[s + 31])])
    facts.push(['WHDLoad version', ver + ' or later'])
    const info = ver >= 10 ? txt(40).replace(/\x0b|\xff/g, '\n') : ''
    return { what: 'WHDLoad slave', slave: true, facts, text: (info ? info.trim() + '\n\n' : '') + 'A slave is the small program that lets WHDLoad run an old floppy demo or game from a hard drive.' }
  }
  const n = d.getUint32(8), facts = [['Parts', n + (n === 1 ? ' hunk' : ' hunks')]]; let mem = 0, chip = 0
  if (n < 1 || n > 4000) return
  for (let i = 0; i < n && 20 + i * 4 + 4 <= u.length; i++) { const v = d.getUint32(20 + i * 4), b = (v & 0x3fffffff) * 4; mem += b; if (v >>> 30 === 1) chip += b }
  facts.push(['Memory when loaded', size(mem) + (chip ? `, ${size(chip)} of it chip` : '')])
  const v = find(u, '$VER:'); if (v >= 0) facts.push(['Version', Z(u, v + 5).trim().slice(0, 120)])
  return { what: 'Amiga program', facts }
}

/* ---- floppy disk images ---- */
const FS = ['OFS', 'FFS', 'OFS International', 'FFS International', 'OFS DirCache', 'FFS DirCache']
function disk(u, name) {
  if (![901120, 1802240].includes(u.length) && !(S(u, 0, 3) === 'DOS' && u.length > 800000 && u.length % 512 === 0)) return
  const d = view(u), dos = S(u, 0, 3) === 'DOS', nb = u.length / 512, R = nb >> 1, L = (b, o) => d.getUint32(b * 512 + o)
  let sum = 0; for (let i = 0; i < 1024; i += 4) { sum += d.getUint32(i); if (sum > 0xffffffff) sum = (sum >>> 0) + 1 }
  const boots = dos && sum >>> 0 === 0xffffffff && u.subarray(12, 1024).some(x => x)
  const facts = [['Disk', size(u.length) + (u.length > 901120 ? ' high density' : ' standard Amiga floppy')], ['Starts by itself', boots ? 'yes, it has a boot block' : 'no']]
  if (dos && L(R, 0) === 2 && d.getInt32(R * 512 + 508) === 1) {
    const ffs = u[3] & 1, seen = new Set(), kids = [], nm = b => latin(u.subarray(b * 512 + 433, b * 512 + 433 + Math.min(30, u[b * 512 + 432])))
    const walk = (b, path) => {
      for (let i = 0; i < 72; i++) for (let e = L(b, 24 + i * 4); e && e < nb && !seen.has(e); e = L(e, 496)) {
        seen.add(e); const t = d.getInt32(e * 512 + 508)
        if (t === 2) walk(e, path + nm(e) + '/'); else if (t === -3) { const len = L(e, 324); kids.push({ path: path + nm(e), size: len, get: async () => read(e, len) }) }
      }
    }
    const read = (h, len) => {
      const o = new Uint8Array(Math.min(len, u.length)); let p = 0
      for (let b = h, guard = 0; b && b < nb && p < o.length && guard++ < 2000; b = L(b, 504)) for (let i = 0; i < Math.min(72, L(b, 8)) && p < o.length; i++) { const k = L(b, 308 - i * 4); if (!k || k >= nb) break; const from = k * 512 + (ffs ? 0 : 24), n = Math.min(o.length - p, ffs ? 512 : 488); o.set(u.subarray(from, from + n), p); p += n }
      return o
    }
    walk(R, ''); facts.unshift(['Label', nm(R)]); facts.push(['Format', FS[u[3]] || 'AmigaDOS'], ['Files', String(kids.length)])
    return { what: 'Amiga disk', facts, children: kids }
  }
  return { what: 'Amiga disk', facts, text: 'This disk has no file list. The demo loads straight from the raw tracks, which was normal for demos and games, so there are no separate files to open. Any readable words on the disk are under Words.' }
}

/* ---- archives ---- */
function zip(u) {
  if (S(u, 0, 2) !== 'PK') return
  const d = view(u); let e = u.length - 22; while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) return
  const kids = []; let p = d.getUint32(e + 16, true)
  for (let i = d.getUint16(e + 10, true); i > 0 && p + 46 <= u.length && d.getUint32(p, true) === 0x02014b50; i--) {
    const fl = d.getUint16(p + 8, true), m = d.getUint16(p + 10, true), cs = d.getUint32(p + 20, true), sz = d.getUint32(p + 24, true), n = d.getUint16(p + 28, true), at = d.getUint32(p + 42, true)
    const nb = u.subarray(p + 46, p + 46 + n), path = fl & 0x800 ? new TextDecoder().decode(nb) : latin(nb)
    if (!path.endsWith('/')) kids.push({ path, size: sz, get: async () => {
      if (fl & 1) throw Error('This file is locked with a password.')
      const s = at + 30 + d.getUint16(at + 26, true) + d.getUint16(at + 28, true), raw = u.subarray(s, s + cs)
      if (m === 0) return raw
      if (m !== 8) throw Error('This file is packed in a way I cannot unpack.')
      return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
    } })
    p += 46 + n + d.getUint16(p + 30, true) + d.getUint16(p + 32, true)
  }
  return { what: 'Zip archive', archive: true, facts: [['Files', String(kids.length)], ['Unpacked', size(kids.reduce((a, k) => a + k.size, 0))]], children: kids }
}
function lha(u) {
  if (!/^-l[hz][0-9ds]-$/.test(S(u, 2, 5))) return
  const d = view(u), kids = []; let p = 0
  while (p + 21 < u.length && u[p] && /^-l[hz].-$/.test(S(u, p + 2, 5))) {
    const m = S(u, p + 2, 5), lev = u[p + 20], sz = d.getUint32(p + 11, true); let cs = d.getUint32(p + 7, true), nm = '', dir = '', data, ext = 0, q, crc
    if (lev > 2) break
    if (lev < 2) { const n = u[p + 21], e = p + 22 + n; nm = Z(u.subarray(0, e), p + 22); if (e + 2 <= p + 2 + u[p]) crc = d.getUint16(e, true); data = p + 2 + u[p]; if (lev === 1) { q = data; ext = d.getUint16(q - 2, true) } }
    else { data = p + d.getUint16(p, true); crc = d.getUint16(p + 21, true); q = p + 26; ext = d.getUint16(p + 24, true) }
    while (ext > 2 && q + ext <= u.length) { const b = u.subarray(q + 1, q + ext - 2); if (u[q] === 1) nm = latin(b).replace(/\0.*$/s, ''); if (u[q] === 2) dir = latin(b).replace(/\xff/g, '/'); q += ext; if (lev === 1) { data = q; cs -= ext } ext = d.getUint16(q - 2, true) }
    const path = (dir && !dir.endsWith('/') ? dir + '/' : dir) + nm.replace(/[\\\xff]/g, '/'), at = data, len = cs
    if (m !== '-lhd-' && path && !path.endsWith('/')) kids.push({ path, size: sz, get: async () => unpack(u.subarray(at, at + len), m, sz, crc) })
    if (data + cs <= p) break
    p = data + cs
  }
  return { what: 'LHA archive', archive: true, facts: [['Files', String(kids.length)], ['Unpacked', size(kids.reduce((a, k) => a + k.size, 0))]], children: kids }
}

/* ---- tunes inside archives ---- */
export const PACK = /\.(lha|lzh|zip)$/i
// The modules in an archive, as [File, path]. Most have a tune's name; the rest are checked by what's in them.
export async function modsIn(file, most = Infinity) {
  if (!PACK.test(file.name) || file.size > 5e7) return []
  const u = new Uint8Array(await file.arrayBuffer()); let r; try { r = zip(u) || lha(u) } catch {}
  const out = []
  for (const k of r?.children || []) {
    const name = k.path.split('/').pop(), g = guess(name); if (g && g !== 'mod' || k.size < 64 || k.size > 2e7) continue
    try { const b = await k.get(); if (g || sniff(b) === 'mod') out.push([new File([b], name), k.path]) } catch {}
    if (out.length >= most) break
  }
  return out
}
// Whatever an archive site sent, squashed or not, down to the one tune inside it. want: the tune's own name, if known
export async function oneTune(f, want) {
  if (/\.gz$/i.test(f.name)) { const o = new File([await new Response(f.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()], f.name.slice(0, -3)); o.made = f.made; return o }
  if (!PACK.test(f.name)) return f
  const l = await modsIn(f); return (l.find(x => x[0].name === want) || l.sort((a, b) => b[0].size - a[0].size)[0])?.[0] || null
}

/* ---- everything else ---- */
const FORMS = { ILBM: 'IFF picture', PBM: 'IFF picture', ANIM: 'IFF animation', '8SVX': 'IFF sound sample', FTXT: 'IFF text', SMUS: 'IFF music score', AIFF: 'AIFF sound', PREF: 'Workbench settings' }
function iff(u) {
  if (S(u, 0, 4) !== 'FORM') return
  const d = view(u), t = S(u, 8, 4).trim(), facts = [], txt = []
  for (let p = 12; p + 8 <= u.length;) { const id = S(u, p, 4), n = d.getUint32(p + 4); if (id === 'BMHD') facts.push(['Picture size', `${d.getUint16(p + 8)} x ${d.getUint16(p + 10)}, ${2 ** u[p + 16]} colours`]); if (/^(NAME|AUTH|ANNO|\(c\) |CHRS|TEXT)$/.test(id)) txt.push(latin(u.subarray(p + 8, p + 8 + n)).replace(/\0/g, '')); p += 8 + n + (n & 1) }
  return { what: FORMS[t] || 'IFF file (' + t + ')', facts, text: txt.join('\n') || undefined }
}
function packed(u) {
  const w = { PP20: 'PowerPacker file', XPKF: 'XPK packed file', 'DMS!': 'DMS disk archive', 'IMP!': 'Imploder packed file', 'RNC\x01': 'RNC packed file', 'RNC\x02': 'RNC packed file', AmBk: 'AMOS bank', AmBs: 'AMOS banks', AMOS: 'AMOS Basic program' }[S(u, 0, 4)]
  if (w) return { what: w, note: /pack|DMS/.test(w) ? 'The contents are packed, so only the outside can be read here.' : undefined }
  if (S(u, 1, 3) === 'PNG' || u[0] === 0xff && u[1] === 0xd8 || S(u, 0, 3) === 'GIF') return { what: 'Picture', blob: new Blob([u]) }
}
export function isText(u) { const n = Math.min(u.length, 20000); let bad = 0; for (let i = 0; i < n; i++) { const c = u[i]; if (c === 0) return false; if (c < 32 && ![9, 10, 12, 13, 27].includes(c) || c >= 127 && c < 160) bad++ } return n > 0 && bad / n < .02 }
function plain(u, name) {
  if (!u.length) return { what: 'Empty file' }
  if (!isText(u)) return
  // Amiga text is Latin-1; drop the ANSI colour codes that only a Shell understands
  const text = latin(u).replace(/(\x1b\[|\x9b)[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b./g, '').replace(/\r\n?/g, '\n')
  return { what: 'Text', facts: [['Lines', String(text.split('\n').length)]], text }
}
const PAIRS = new Set('th he in er an re on at en nd ti es or te of ed is it al ar st to nt ng se ha as ou io le ve co me de hi ri ro ic ne ea ra ce li ch ll be ma si om ur ca el ta la ns di fo ho pe ec pr no ct us ac ot il tr ly nc et ut ss so rs un lo wa ge ie wh ee wi em ad ol rt po we na ul ni ts mo ow pa im mi ai sh ir su id os iv ia am fi ci vi pl ig tu ev ld ry mp fe bl ab gh ty op wo sa ay ex ke fr oo av ag if ap gr od bo sp rd do uc bu ei ov by rm ep tt oc fa ef cu rn sc gi da yo cr cl du ga qu ue ff ba ey ls va um pp ua up lu go ht ru ug ds lt pi rc rr eg au ck ew mu br bi pt ak pu ui rg ib tl ny ki rk ys ob mm fu ph og ms ye ud mb ip ub oi rl gu dr hr cc tw ft wn nu af hu nn eo vo rv nf xp gn sm fl iz ok nl my gl aw ju oa eq sy sl ps jo lf nv je nk kn gs dy hy ze ks bs ik dd pe'.split(' '))
export function words(u) { // readable runs that look like language: packed data is full of accidental letters
  const out = []; let s = -1
  for (let i = 0; i <= u.length && out.length < 3000; i++) {
    const c = u[i], ok = c >= 32 && c < 127
    if (ok) { if (s < 0) s = i } else if (s >= 0) {
      const t = i - s >= 6 ? S(u, s, i - s).trim() : ''; s = -1
      if (!t) continue
      const w = t.match(/[A-Za-z]+/g) || []; let good = 0, pairs = 0, hit = 0
      for (const x of w) { if (/^([A-Z]?[a-z]+|[A-Z]+)$/.test(x) || /^[A-Z][a-z]+[A-Z][a-z]+$/.test(x)) good += x.length; const l = x.toLowerCase(); for (let k = 1; k < l.length; k++) { pairs++; if (PAIRS.has(l[k - 1] + l[k])) hit++ } }
      if (good >= 5 && good / t.replace(/ /g, '').length > .7 && pairs >= 4 && hit / pairs >= (t.length > 11 ? .7 : .85)) out.push([i, t])
    }
  }
  return out
}
export function hex(u, from, n, wide) {
  const w = wide ? 16 : 8, o = []
  for (let i = from; i < Math.min(u.length, from + n); i += w) { const b = [...u.subarray(i, i + w)]; o.push(i.toString(16).padStart(6, '0') + '  ' + b.map(x => x.toString(16).padStart(2, '0')).join(' ').padEnd(w * 3 - 1) + '  ' + b.map(x => x >= 32 && x < 127 || x > 160 ? String.fromCharCode(x) : '.').join('')) }
  return o.join('\n')
}
