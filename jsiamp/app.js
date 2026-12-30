import { guess, sniff, toWav, wavInfo } from './formats.js'
import { jsiTune } from './tune.js'
import { filesScreen } from './files.js'
import { webScreen } from './web.js'

const VERSION = JSIAMP // set in index.html
const $ = id => document.getElementById(id)
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('jsiamp.' + k)) ?? d } catch { return d } }, set(k, v) { try { localStorage.setItem('jsiamp.' + k, JSON.stringify(v)) } catch {} } }
const mmss = s => { s = Math.max(0, Math.floor(s || 0)); return `${s / 60 | 0}:${String(s % 60).padStart(2, '0')}` }
const say = t => { $('msg').textContent = t }

/* ---------- sound path: source -> preamp -> EQ -> LED filter -> stereo width -> (analyser) -> volume ---------- */
const HZ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
let ctx, inp, pre, bands, led, widthG, vol, an, elNode, tail, routed = null
const audio = new Audio()
const cfg = Object.assign({ vol: 80, wide: 100, eqOn: true, eq: Array(11).fill(0), led: false, shuf: false, rep: 0, viz: 0, left: false, shut: null }, store.get('cfg', {}))
const saveCfg = () => store.set('cfg', cfg)

function wake() { // must be called straight from a click
  if (!ctx) {
    // Ask for a big output buffer: nothing here needs a fast reaction, and small buffers stutter on a busy computer
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: .2 })
    inp = ctx.createGain(); pre = ctx.createGain()
    bands = HZ.map(f => { const b = ctx.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = 1.2; return b })
    led = ctx.createBiquadFilter(); led.type = 'lowpass'; led.Q.value = -3
    const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2)
    widthG = [0, 1, 2, 3].map(() => ctx.createGain())
    vol = ctx.createGain(); an = ctx.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0.75
    inp.channelCount = 2; inp.channelCountMode = 'explicit'
    let n = pre; for (const b of bands) n = n.connect(b)
    n.connect(led).connect(split); tail = split
    split.connect(widthG[0], 0).connect(merge, 0, 0); split.connect(widthG[1], 1).connect(merge, 0, 0)
    split.connect(widthG[2], 1).connect(merge, 0, 1); split.connect(widthG[3], 0).connect(merge, 0, 1)
    merge.connect(an); merge.connect(vol).connect(ctx.destination)
    elNode = ctx.createMediaElementSource(audio); elNode.connect(inp)
    tone()
  }
  if (ctx.state !== 'running' && !paused) ctx.resume()
}
function tone() {
  if (!ctx) return
  const on = cfg.eqOn, w = cfg.wide / 200
  pre.gain.value = on ? 10 ** (cfg.eq[0] / 20) : 1
  bands.forEach((b, i) => b.gain.value = on ? cfg.eq[i + 1] : 0)
  led.frequency.value = cfg.led ? 3275 : ctx.sampleRate / 2
  widthG[0].gain.value = widthG[2].gain.value = .5 + w; widthG[1].gain.value = widthG[3].gain.value = .5 - w
  vol.gain.value = (cfg.vol / 100) ** 1.6
  // Skip all eleven filters when none of them is doing anything
  const need = cfg.led || on && cfg.eq.some(v => v)
  if (need !== routed) { routed = need; inp.disconnect(); inp.connect(need ? pre : tail) }
}

/* ---------- module engine, in a worker so the page stays smooth ---------- */
let send, engineUp
const engine = new Promise((ok, no) => { engineUp = { ok, no } })
async function onPage() {
  try { const { makeEngine } = await import('./engine.js'); send = await makeEngine(m => setTimeout(fromEngine, 0, m)); engineUp.ok('page') }
  catch (e) { console.error(e); engineUp.no(e) }
}
try {
  const w = new Worker(new URL('worker.js' + new URL(import.meta.url).search, import.meta.url), { type: 'module' }); let up = false, gone = false
  const swap = () => { if (!up && !gone) { gone = true; w.terminate(); onPage() } }
  w.onerror = swap; setTimeout(swap, 15000)
  w.onmessage = e => { if (gone) return; if (e.data.cmd === 'ready') { up = true; send = (m, t) => w.postMessage(m, t || []); engineUp.ok('worker') } else if (e.data.cmd === 'dead') swap(); else fromEngine(e.data) }
} catch { onPage() }
engine.catch(() => say('The mod player could not start in this browser. Wavs and mp3s will still play.'))

const AHEAD = 12, BLOCKS = 25
let gen = 0, queue = [], due = 0, asked = 0, ended = false, basePos = 0
let loadId = 0, waitMeta = null, pats = new Map(), wanted = new Set()
const probes = new Map(); let probeId = 0
async function canPlay(file) {
  await engine; const buf = await file.arrayBuffer(), id = ++probeId
  return new Promise(r => { probes.set(id, r); send({ cmd: 'probe', id, buf }) })
}
function fromEngine(m) {
  if (m.cmd === 'meta' || m.cmd === 'fail') { if (m.id === loadId && waitMeta) { const f = waitMeta; waitMeta = null; f(m.cmd === 'meta' ? m : null) } }
  else if (m.cmd === 'probed') { probes.get(m.id)?.(m.ok); probes.delete(m.id) }
  else if (m.cmd === 'pattern') { if (m.id === loadId) pats.set(m.p, m.rows) }
  else if (m.cmd === 'chunk' && m.gen === gen) {
    asked--; health.ms += m.ms; health.made += m.n / ctx.sampleRate
    if (due && due < ctx.currentTime + .01) health.late++
    const at = Math.max(due, ctx.currentTime + (due ? .06 : .25))
    if (m.n) {
      const b = ctx.createBuffer(2, m.n, ctx.sampleRate), s = ctx.createBufferSource()
      b.getChannelData(0).set(m.l.subarray(0, m.n)); b.getChannelData(1).set(m.r.subarray(0, m.n))
      s.buffer = b; s.connect(inp); s.start(at)
      const c = { s, at, from: m.from, marks: m.marks, last: m.end }
      queue.push(c); due = at + m.n / ctx.sampleRate
      s.onended = () => { if (m.gen !== gen) return; while (queue.length > 1 && queue[1].at <= heard()) queue.shift(); if (c.last) finished(); else feed() }
      for (const k of m.marks) if (!pats.has(k.p) && !wanted.has(k.p)) { wanted.add(k.p); send({ cmd: 'pattern', id: loadId, p: k.p }) }
    }
    if (m.end) { ended = true; if (!m.n) { const l = queue[queue.length - 1]; if (l) l.last = true; else finished() } }
    else feed()
  }
}
function feed() {
  while (!ended && asked < 4 && Math.max(due, ctx.currentTime) - ctx.currentTime + asked * BLOCKS / 50 < AHEAD) { asked++; send({ cmd: 'render', gen, blocks: BLOCKS }) }
}
function hush() { gen++; for (const c of queue) { c.s.onended = null; try { c.s.stop() } catch {} } queue = []; due = asked = 0; ended = false }
function modFrom(t) { hush(); health.start(); basePos = t; send({ cmd: 'seek', t }); feed() }
const heard = () => ctx.currentTime - Math.min(.5, ctx.outputLatency || 0) // what is coming out of the speakers now
function now() { let c = null; if (ctx) for (const x of queue) if (x.at <= heard()) c = x; return c }

/* A small health check: 20 seconds into a mod, note how smoothly it played. Numbers only, saved with the page for its owner. */
const health = {
  late: 0, t: 0, ms: 0, made: 0,
  start() { clearTimeout(this.t); this.late = this.ms = this.made = 0; this.slow = 0; const g = gen, w0 = performance.now(), c0 = ctx.currentTime; let l = w0; const f = t => { if (g !== gen) return; this.slow = Math.max(this.slow, t - l); l = t; requestAnimationFrame(f) }; requestAnimationFrame(f)
    this.t = setTimeout(async () => { if (g !== gen || paused || !db) return
      const s = ctx.playbackStats || ctx.playoutStats, n = v => Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null
      const d = { engine: await engine.catch(() => 'none'), rate: ctx.sampleRate, base: n(ctx.baseLatency), out: n(ctx.outputLatency), late: this.late, msPerSecond: Math.round(this.ms / (this.made || 1)), ahead: n(due - ctx.currentTime), lostClock: n((performance.now() - w0) / 1000 - (ctx.currentTime - c0)), slowestFrame: Math.round(this.slow), underruns: s?.underrunEvents ?? s?.fallbackFramesEvents ?? null, underrunSecs: n(s?.underrunDuration ?? s?.fallbackFramesDuration), at: new Date().toISOString() }
      db.doc('health/last').set(d).catch(() => {}) }, 20000) }
}

/* ---------- playlist ---------- */
let all = [], view = [], cur = null, mode = null, playing = false, paused = false, meta = null, wavUrl = null, token = 0
const kept = new Map(Object.entries(store.get('kept', {})))
const hash = s => { let a = 5381, b = 52711; for (const c of s) { const k = c.codePointAt(0); a = (a * 33 ^ k) >>> 0; b = (b * 31 ^ k) >>> 0 } return 't' + a.toString(36) + b.toString(36) }
const STAR = '<svg viewBox="0 0 22 18" aria-hidden="true"><path d="M11 1l3 5 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1z"/></svg>'

async function add(list) { // list of [File, path]
  const have = new Set(all.map(t => t.id)); let added = 0, junk = 0, i = 0
  const fresh = []
  for (const [file, path] of list) {
    if (++i % 50 === 0) { say(`Reading ${i} of ${list.length}...`); await new Promise(r => setTimeout(r)) }
    let kind = guess(file.name)
    // No clue in the name (common on Amiga disks): look at the first bytes
    if (!kind && file.size > 64) try { kind = sniff(new Uint8Array(await file.slice(0, 1100).arrayBuffer())) } catch {}
    if (!kind || kind === 'junk') { junk++; continue }
    const id = hash(file.name + '|' + file.size); if (have.has(id)) continue
    have.add(id); fresh.push({ id, file, path, name: file.name, kind, size: file.size, secs: kept.get(id)?.secs || 0 }); added++
  }
  fresh.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' }))
  if (added && all[0]?.demo) { if (cur === all[0] && !playing) cur = null; all.shift() }
  all.push(...fresh); draw()
  say(added ? `Added ${added} tune${added > 1 ? 's' : ''}.${junk ? ` Skipped ${junk} other file${junk > 1 ? 's' : ''}.` : ''}` : list.length ? `Nothing new to play in there (${list.length} file${list.length > 1 ? 's' : ''} checked).` : 'That folder came back empty.')
  if (!cur && view.length) cue(view[0])
  return junk
}
function draw() {
  const q = $('q').value.trim().toLowerCase(), k = $('kind').value
  const hit = t => !q || (t.path + ' ' + (t.title || '')).toLowerCase().includes(q)
  view = all.filter(t => hit(t) && (!k || (k === 'kept' ? kept.has(t.id) : k === 'mod' ? t.kind === 'mod' : t.kind !== 'mod')))
  const f = document.createDocumentFragment()
  for (const t of view) f.append(row(t))
  if (k === 'kept') { const have = new Set(all.map(t => t.id)); for (const [id, t] of kept) if (!have.has(id) && hit(t)) f.append(row({ ...t, id }, true)) }
  if (!f.childNodes.length) { const li = document.createElement('li'); li.className = 'none'; li.textContent = k === 'kept' && !q ? 'Nothing kept yet. Press the star on a tune you might want in a production.' : all.length ? 'No tunes match.' : 'Open your folder of mods, wavs and mp3s, or drop it here.'; f.append(li) }
  $('rows').replaceChildren(f); count()
}
function row(t, ghost) {
  const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span'), k = document.createElement('button')
  li.dataset.id = t.id; li.className = [t === cur && 'on', kept.has(t.id) && 'kept', t.bad && 'bad', ghost && 'ghost'].filter(Boolean).join(' ')
  b.className = 't'; b.textContent = t.name; b.title = ghost ? 'Open the folder it lives in to play it' : t.path; b.disabled = !!ghost
  s.textContent = t.bad ? "won't play" : t.secs ? mmss(t.secs) : ''
  k.className = 'k'; k.innerHTML = STAR; k.setAttribute('aria-label', 'Keep ' + t.name); k.setAttribute('aria-pressed', kept.has(t.id)); k.style.background = 'none'
  li.append(b, s, k); return li
}
function redo(t) { const o = [...$('rows').children].find(l => l.dataset.id === t.id); if (o) o.replaceWith(row(t)) }
function count() { const n = all.length; $('count').textContent = `Playlist: ${n} tune${n === 1 ? '' : 's'}, ${kept.size} kept` }
$('rows').onclick = e => {
  const li = e.target.closest('li[data-id]'); if (!li) return
  const t = all.find(x => x.id === li.dataset.id)
  if (e.target.closest('.k')) return keep(t || { ...kept.get(li.dataset.id), id: li.dataset.id })
  if (t && e.target.closest('.t')) play(t)
}

/* ---------- keepers: saved on this device, and with the page so they follow you (and Clawed can read them) ---------- */
let db = null, dbLine = Promise.resolve()
function keep(t) {
  if (!t) return
  const on = !kept.has(t.id)
  if (on) kept.set(t.id, { name: t.name, path: t.path || t.name, title: t.title || '', kind: t.kind || '', secs: Math.round(t.secs || 0), size: t.size || 0, at: new Date().toISOString() })
  else kept.delete(t.id)
  store.set('kept', Object.fromEntries(kept)); push(t.id)
  if ($('kind').value === 'kept') draw(); else { if (all.includes(t)) redo(t); count() }
  lit()
}
let push = function (id) {
  if (!db) return
  dbLine = dbLine.then(() => { const d = db.doc('keepers/' + id), v = kept.get(id); return v ? d.set(v) : d.delete() }).catch(() => say('Saved on this device only. The shared copy did not update.'))
}
async function link() {
  db = await window.claude?.use?.('db').catch(() => null) || null
  if (!db) return
  let first = true
  db.collection('keepers').onSnapshot(s => {
    if (s.metadata?.fromCache) return
    const seen = new Set()
    for (const d of s.docs) { seen.add(d.id); if (!kept.has(d.id)) kept.set(d.id, { ...d.data() }) }
    for (const id of [...kept.keys()]) if (!seen.has(id)) { if (first && !store.get('synced', false)) push(id); else if (!pendingIds.has(id)) kept.delete(id) }
    first = false; store.set('synced', true); store.set('kept', Object.fromEntries(kept)); draw(); lit()
  }, () => {})
}
const pendingIds = new Set()
{ const p0 = push; push = id => { if (!db) return; pendingIds.add(id); p0(id); dbLine = dbLine.then(() => pendingIds.delete(id)) } }

/* ---------- playing ---------- */
function show(t) {
  $('name').textContent = t ? (t.title && t.title.toLowerCase() !== t.name.toLowerCase() ? `${t.title}  (${t.name})` : t.name) : 'Open a folder to begin'
  slide = 0
}
function mark(t) { const o = cur; cur = t; if (o) redo(o); if (t) { redo(t); const li = [...$('rows').children].find(l => l.dataset.id === t.id); if (li) { const r = $('rows'), y = li.offsetTop - r.offsetTop; if (y < r.scrollTop || y > r.scrollTop + r.clientHeight - 50) r.scrollTop = y - r.clientHeight / 3 } } lit() }
function cue(t) { mark(t); show(t); $('sub').textContent = 'Press play' }
function lit() {
  $('keep').setAttribute('aria-pressed', !!cur && kept.has(cur.id)); $('go').setAttribute('aria-pressed', playing && !paused); $('pause').setAttribute('aria-pressed', playing && paused)
  if (navigator.mediaSession) try { navigator.mediaSession.playbackState = playing ? paused ? 'paused' : 'playing' : 'none' } catch {}
}
function silence() { hush(); audio.pause(); audio.removeAttribute('src'); audio.load(); if (wavUrl) { URL.revokeObjectURL(wavUrl); wavUrl = null } }
function stop() { token++; loadId++; silence(); playing = paused = false; mode = null; lit() }

async function play(t) {
  if (!t) return
  paused = false; wake(); stop(); const me = ++token
  mark(t); show(t); meta = null; playing = true; lit(); $('sub').textContent = 'Loading...'; $('trkT').textContent = 'Tracker'; $('info').textContent = ''
  try {
    const buf = await t.file.arrayBuffer(); if (me !== token) return
    const u = new Uint8Array(buf), kind = sniff(u) || t.kind
    let ok = false
    if (kind === 'mod') ok = await playMod(t, buf, me)
    else { ok = await playAudio(t, buf, u, kind, me); if (!ok && me === token) ok = await playMod(t, buf, me) }
    if (me !== token) return
    if (!ok) throw Error('unknown format')
    t.bad = false; dry = 0
    if (kept.has(t.id)) { const k = kept.get(t.id); if (Math.round(t.secs) !== k.secs || (t.title || '') !== k.title) { kept.set(t.id, { ...k, secs: Math.round(t.secs), title: t.title || '' }); store.set('kept', Object.fromEntries(kept)); push(t.id) } }
    redo(t); show(t)
    if (navigator.mediaSession) try { navigator.mediaSession.metadata = new MediaMetadata({ title: t.title || t.name, artist: 'JSIAmp' }) } catch {}
  } catch (e) {
    if (me !== token) return
    t.bad = true; redo(t); stop(); $('sub').textContent = "That one won't play"
    say(/NotFound|NotReadable/.test(e.name) ? `Could not read ${t.name}. If it is online-only in OneDrive, download it first.` : `${t.name} won't play: damaged, packed, or a format I don't know.`)
    if (++dry < view.length) { const w = token; setTimeout(() => { if (w === token) step(1, true) }, 900) }
  }
}
let dry = 0
async function playMod(t, buf, me) {
  await engine; if (me !== token) return false
  const id = ++loadId; pats = new Map(); wanted = new Set()
  const m = await new Promise(r => { waitMeta = r; send({ cmd: 'load', id, buf, rate: ctx.sampleRate }) })
  if (me !== token || !m || !m.dur) return false
  meta = m; mode = 'mod'; t.kind = 'mod'; t.secs = m.dur; t.title = m.title
  $('sub').textContent = `${m.type.toUpperCase()}  ${m.chans} channels  ${m.orders} positions`
  $('trkT').textContent = 'Tracker: ' + (m.title || t.name)
  const names = m.smp.map((s, i) => [i + 1, s]).filter(x => x[1].trim()).map(([i, s]) => String(i).padStart(2, '0') + ' ' + s)
  $('info').textContent = [m.artist && 'By ' + m.artist, names.length ? 'Sample names\n' + names.join('\n') : 'No sample names', m.message && '\nMessage\n' + m.message, '\n' + (m.tracker || m.typeLong), t.path].filter(Boolean).join('\n')
  $('info').scrollTop = 0; modFrom(0); return true
}
async function playAudio(t, buf, u, kind, me) {
  let blob = t.file, line = [], name = ''
  if (kind === 'sample') { try { const w = toWav(buf); blob = w.blob; name = w.name; line = [w.kind, w.rate + ' Hz', w.bits + '-bit', w.ch > 1 ? 'stereo' : 'mono'] } catch { return false } }
  else {
    const w = String.fromCharCode(...u.subarray(0, 4)) === 'RIFF' && wavInfo(u)
    line = w ? ['WAV', w.rate + ' Hz', w.bits + '-bit', w.ch > 1 ? 'stereo' : 'mono'] : [(t.name.match(/\.(\w{2,4})$/)?.[1] || 'audio').toUpperCase()]
    const type = w ? 'audio/wav' : u[0] === 0xff || u[0] === 0x49 ? 'audio/mpeg' : t.file.type
    blob = new Blob([buf], { type })
    const g = id3(u); if (g) name = [g.TPE1, g.TIT2].filter(Boolean).join(' - ')
  }
  wavUrl = URL.createObjectURL(blob); audio.src = wavUrl
  const ok = await new Promise(r => { audio.onloadedmetadata = () => r(true); audio.onerror = () => r(false) })
  if (me !== token) return false
  if (!ok) return false
  mode = 'audio'; t.title = name; t.secs = isFinite(audio.duration) ? audio.duration : 0
  if (line[0] === 'MP3' && t.secs) line.push(Math.round(t.size * 8 / t.secs / 1000) + ' kbps')
  $('sub').textContent = line.join('  ')
  $('trkT').textContent = 'Scope: ' + t.name
  $('info').textContent = [name, line.join('\n'), `${Math.max(1, Math.round(t.size / 1024))} KB`, '', t.path].filter((x, i) => x || i === 3).join('\n')
  if (!paused) await audio.play().catch(e => { if (e.name !== 'AbortError') { paused = true; lit(); $('sub').textContent = 'Press play' } })
  return true
}
audio.onended = () => finished()
function id3(u) {
  if (u[0] !== 73 || u[1] !== 68 || u[2] !== 51 || u[3] < 3) return null
  const out = {}, d = new DataView(u.buffer, u.byteOffset), sync = p => u[p] << 21 | u[p + 1] << 14 | u[p + 2] << 7 | u[p + 3], end = Math.min(u.length, 10 + sync(6))
  for (let p = 10; p + 10 < end && u[p];) {
    const id = String.fromCharCode(...u.subarray(p, p + 4)), n = u[3] === 4 ? sync(p + 4) : d.getUint32(p + 4)
    if (n <= 0 || p + 10 + n > end) break
    if (id === 'TIT2' || id === 'TPE1') { const e = u[p + 10], b = u.subarray(p + 11, p + 10 + n); try { out[id] = new TextDecoder(['iso-8859-1', 'utf-16', 'utf-16be', 'utf-8'][e] || 'utf-8').decode(b).replace(/\0/g, ' ').trim() } catch {} }
    p += 10 + n
  }
  return out
}
function finished() {
  if (cfg.rep === 2 && cur) return play(cur)
  step(1, true)
}
const past = []
function step(d, auto) {
  if (!view.length) { if (auto) stop(); return }
  const i = view.indexOf(cur)
  if (cfg.shuf) {
    if (d < 0 && past.length) return go(past.pop())
    if (cur) past.push(cur)
    let left = view.filter(t => !past.includes(t) && !t.bad)
    if (!left.length) { past.length = 0; if (auto && cfg.rep !== 1) return stop(); left = view.filter(t => t !== cur && !t.bad); if (!left.length) left = view }
    return go(left[Math.random() * left.length | 0])
  }
  let n = i + d
  if (n < 0) n = view.length - 1
  if (n >= view.length) { if (auto && cfg.rep !== 1) { stop(); $('sub').textContent = 'End of the list'; return } n = 0 }
  go(view[n], auto)
}
const go = (t, auto) => playing || auto ? play(t) : cue(t)
function where() {
  if (mode === 'audio') return audio.currentTime
  if (mode === 'mod') { const c = now(); return c ? Math.min(meta.dur, c.from + Math.min(heard() - c.at, .6)) : basePos }
  return 0
}
function seek(t) { if (!playing) return; if (mode === 'audio') audio.currentTime = t; else if (mode === 'mod') modFrom(Math.min(t, meta.dur - .1)) }
function pause() {
  if (!playing) return
  paused = !paused
  if (paused) { audio.pause(); ctx.suspend() } else { ctx.resume(); if (mode === 'audio') audio.play().catch(() => {}) }
  lit()
}
const hitPlay = () => playing && paused ? pause() : play(cur || view[0])

/* ---------- controls ---------- */
$('go').onclick = hitPlay; $('pause').onclick = pause
$('stop').onclick = () => { stop(); if (cur) $('sub').textContent = 'Stopped' }
$('next').onclick = () => { wake(); step(1) }; $('prev').onclick = () => { wake(); step(-1) }
$('keep').onclick = () => keep(cur)
let drag = false
$('pos').oninput = () => { drag = true; $('time').textContent = mmss($('pos').value / 1000 * (cur?.secs || 0)) }
$('pos').onchange = () => { drag = false; seek($('pos').value / 1000 * (cur?.secs || 0)) }
for (const [id, k] of [['vol', 'vol'], ['wide', 'wide']]) { $(id).value = cfg[k]; $(id).oninput = () => { cfg[k] = +$(id).value; tone(); saveCfg() } }
const flip = (id, k, f) => { const s = () => $(id).setAttribute('aria-pressed', cfg[k]); s(); $(id).onclick = () => { cfg[k] = !cfg[k]; s(); f?.(); saveCfg() } }
flip('shuf', 'shuf', () => past.length = 0); flip('led', 'led', tone); flip('eqOn', 'eqOn', tone)
const reps = ['Repeat: off', 'Repeat: all', 'Repeat: one'], rl = () => $('rep').textContent = reps[cfg.rep]
rl(); $('rep').onclick = () => { cfg.rep = (cfg.rep + 1) % 3; rl(); saveCfg() }
$('time').onclick = () => { cfg.left = !cfg.left; saveCfg() }
$('viz').onclick = () => { cfg.viz = (cfg.viz + 1) % 2; saveCfg() }

const PRE = { Flat: Array(11).fill(0), 'Bass boost': [-4, 7, 6, 4, 2, 0, 0, 0, 0, 0, 0], 'Treble boost': [-4, 0, 0, 0, 0, 0, 1, 3, 5, 6, 6], 'Loud': [-5, 6, 5, 2, 0, -1, 0, 1, 3, 5, 6], 'Telly speaker': [0, -12, -12, -8, -2, 3, 5, 4, -2, -10, -12], 'Tame the hiss': [0, 0, 0, 0, 0, 0, 0, -1, -4, -8, -12] }
const LAB = ['Pre', '31', '62', '125', '250', '500', '1K', '2K', '4K', '8K', '16K']
$('bands').innerHTML = LAB.map((l, i) => `<label><input type="range" min="-12" max="12" step="1" id="b${i}" aria-label="${i ? l.replace('K', ' thousand') + ' hertz' : 'Preamp'}">${l}</label>`).join('')
$('preset').innerHTML = Object.keys(PRE).map(p => `<option>${p}</option>`).join('') + '<option hidden>Custom</option>'
const eqShow = () => { LAB.forEach((_, i) => $('b' + i).value = cfg.eq[i]); $('preset').value = Object.keys(PRE).find(p => PRE[p].join() === cfg.eq.join()) || 'Custom' }
eqShow()
LAB.forEach((_, i) => $('b' + i).oninput = e => { cfg.eq[i] = +e.target.value; eqShow(); tone(); saveCfg() })
$('preset').onchange = () => { cfg.eq = [...PRE[$('preset').value]]; eqShow(); tone(); saveCfg() }

const shut = new Set(cfg.shut || (innerWidth < 700 ? ['eq'] : []))
for (const b of document.querySelectorAll('[data-shut]')) { const k = b.dataset.shut, s = () => { $(k).classList.toggle('shut', shut.has(k)); b.setAttribute('aria-expanded', !shut.has(k)) }; s(); b.onclick = () => { shut.has(k) ? shut.delete(k) : shut.add(k); s(); cfg.shut = [...shut]; saveCfg() } }

for (const x of ['', '2']) { $('folder' + x).onclick = () => $('fFolder').click(); $('files' + x).onclick = () => $('fFiles').click() }
for (const id of ['fFolder', 'fFiles']) $(id).onchange = async e => { const l = [...e.target.files].map(f => [f, f.webkitRelativePath || f.name]); e.target.value = ''; await take(l) }
// Everything goes on the Files screen; anything that plays also goes in the playlist
const screen = filesScreen({ addTunes: add, hushTune: () => { if (playing && !paused) pause() }, playTune: async (f, path) => { await add([[f, path]]); const t = all.find(x => x.id === hash(f.name + '|' + f.size)); if (t) { play(t); say('Playing ' + t.name) } } })
async function take(l) {
  // Some archives squash tunes with gzip: open those up first
  l = await Promise.all(l.map(async ([f, path]) => {
    if (!/\.(gz|adz)$/i.test(f.name) || f.size > 5e7) return [f, path]
    try { const strip = s => s.replace(/\.gz$/i, '').replace(/\.adz$/i, '.adf'); return [new File([await new Response(f.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()], strip(f.name)), strip(path)] } catch { return [f, path] }
  }))
  const fresh = screen.add(l), other = await add(l)
  if (l.length && other === l.length) { route('files'); if (fresh.length === 1) screen.look(fresh[0]) } else if (other) say($('msg').textContent.replace(/Skipped .*/, `${other} other file${other > 1 ? 's are' : ' is'} on the Files screen.`))
}
function route(to) {
  if (!['files', 'web', 'about'].includes(to)) to = 'player'
  for (const [name, page, tab] of [['player', 'desk', 'toPlay'], ['files', 'fscr', 'toFiles'], ['web', 'web', 'toWeb'], ['about', 'about', 'toAbout']]) { $(page).hidden = name !== to; $(tab).setAttribute('aria-pressed', name === to) }
  if (location.hash !== '#' + to) history.replaceState(null, '', '#' + to)
}
$('toPlay').onclick = () => route('player'); $('toFiles').onclick = () => route('files'); $('toWeb').onclick = () => route('web'); $('toAbout').onclick = () => route('about')
addEventListener('hashchange', () => route(location.hash.slice(1))); if (location.hash.length > 1) route(location.hash.slice(1))
async function playNew(l) { // add files, then play the first tune among them
  const had = new Set(all); await take(l)
  const t = all.find(x => !had.has(x)) || all.find(x => l.some(([f]) => f.name.replace(/\.gz$/i, '') === x.name))
  if (t) { route('player'); play(t) }
  return !!t
}
const dropLink = webScreen({ ready: wake, canPlay, playFile: f => playNew([[f, f.name]]) })
$('bring').onclick = () => { wake(); $('fWeb').click() }
$('fWeb').onchange = async e => {
  const l = [...e.target.files].map(f => [f, f.name]); e.target.value = ''; if (l.length) playNew(l)
}
$('clear').onclick = () => { stop(); all = []; past.length = 0; cur = null; show(null); $('sub').textContent = ''; $('info').textContent = ''; draw(); lit(); say('Playlist cleared. Your kept tunes are still saved.') }
$('q').oninput = draw; $('kind').onchange = draw
$('copy').onclick = async () => {
  if (!kept.size) return say('Nothing kept yet. Star a tune first.')
  const txt = 'JSIAmp keepers\n' + [...kept.values()].sort((a, b) => a.path.localeCompare(b.path)).map(t => `- ${t.path}${t.title ? ` "${t.title}"` : ''}${t.secs ? ` ${mmss(t.secs)}` : ''}`).join('\n')
  try { await navigator.clipboard.writeText(txt); say(`Copied ${kept.size} tune name${kept.size > 1 ? 's' : ''}.`) } catch { $('info').textContent = txt; say('The browser blocked copying. The list is in the tracker window: select it there.') }
}
// Dropping files or whole folders
const desk = document.body
addEventListener('dragover', e => { e.preventDefault(); desk.classList.add('over') })
addEventListener('dragleave', e => { if (!e.relatedTarget) desk.classList.remove('over') })
addEventListener('drop', async e => {
  e.preventDefault(); desk.classList.remove('over')
  const url = !e.dataTransfer.files.length && (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')).split(/\s/)[0]
  if (url) { if (/^https:/i.test(url)) { route('web'); if (!await dropLink(url)) say('Links can only be dropped on the GitHub copy of JSIAmp.') } return }
  const ents = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), plain = [...e.dataTransfer.files].map(f => [f, f.name]), out = []
  const walk = async (n, base) => {
    if (n.isFile) { const f = await new Promise(r => n.file(r, () => r(null))); if (f) out.push([f, base + f.name]) }
    else { const rd = n.createReader(); for (;;) { const l = await new Promise(r => rd.readEntries(r, () => r([]))); if (!l.length) break; for (const x of l) await walk(x, base + n.name + '/') } }
  }
  say('Reading...'); for (const n of ents) await walk(n, ''); await take(out.length ? out : plain)
})
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range') return
  const k = e.key.toLowerCase(), f = { z: () => $('prev').click(), x: hitPlay, c: pause, v: () => $('stop').click(), b: () => $('next').click(), k: () => keep(cur), s: () => $('shuf').click() }[k]
  if (f) { e.preventDefault(); f() } else if (k === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); playing ? pause() : hitPlay() }
  else if (e.target.type !== 'range' && (k === 'arrowleft' || k === 'arrowright')) seek(Math.max(0, where() + (k === 'arrowleft' ? -5 : 5)))
})
if (navigator.mediaSession) for (const [a, f] of [['play', () => paused ? pause() : hitPlay()], ['pause', () => !paused && pause()], ['nexttrack', () => step(1)], ['previoustrack', () => step(-1)]]) try { navigator.mediaSession.setActionHandler(a, f) } catch {}

/* ---------- drawing ---------- */
const calm = matchMedia('(prefers-reduced-motion:reduce)'), fft = new Uint8Array(1024), wave = new Uint8Array(2048), peaks = new Float32Array(20)
function fit(c) { const d = Math.min(devicePixelRatio || 1, 2), w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d) } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return [g, w, h] }
const COPPER = ['#ff2a00', '#ff6a00', '#ffa200', '#ffd84a', '#8fd0ff', '#4a90ff', '#2a5fd0']
function scope(g, w, h, col) { if (an) an.getByteTimeDomainData(wave); else wave.fill(128); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); let s = 0; while (s < 700 && !(wave[s] < 128 && wave[s + 1] >= 128)) s++; if (s === 700) s = 0; for (let x = 0; x <= w; x += 2) g.lineTo(x, h / 2 + (128 - wave[s + (x / w * 1200 | 0)]) / 128 * h * .48); g.stroke() }
function spectrum(g, w, h) {
  if (an) an.getByteFrequencyData(fft)
  const n = Math.min(20, w / 8 | 0), bw = w / n, hz = (ctx?.sampleRate || 44100) / 2048
  for (let i = 0; i < n; i++) {
    const a = 40 * 400 ** (i / n) / hz, b = Math.max(a + 1, 40 * 400 ** ((i + 1) / n) / hz); let v = 0
    for (let k = a | 0; k < b && k < 1024; k++) v = Math.max(v, fft[k])
    v = playing && !paused ? v / 255 : 0; peaks[i] = Math.max(v, peaks[i] - .024)
    for (let y = 0; y < v * h - 1; y += 4) { g.fillStyle = COPPER[Math.min(6, (1 - y / h) * 7 | 0)]; g.fillRect(i * bw, h - y - 3, bw - 2, 3) }
    g.fillStyle = '#fff'; g.fillRect(i * bw, Math.min(h - 2, h - peaks[i] * h), bw - 2, 2)
  }
}
const vus = new Float32Array(32)
function tracker(g, w, h) {
  if (mode !== 'mod') return scope(g, w, h, '#ffb35c')
  const c = now(); if (!c) return
  let k = c.marks[0]; for (const m of c.marks) if (c.at + m.t <= heard()) k = m
  if (!k) return
  const rows = pats.get(k.p); if (!rows) return
  const total = rows[0].length, chars = Math.min(16, Math.max(9.3, w / 50)); g.font = `${chars * 2}px Workbench,monospace`
  let size = 16; const need = n => 3 + n * 11
  const cw1 = g.measureText('0').width / (chars * 2)
  size = Math.max(12, Math.min(20, w / (need(Math.min(total, 4)) * cw1))); g.font = `${size}px Workbench,monospace`
  const cw = cw1 * size, n = Math.max(1, Math.min(total, (w / cw - 3) / 11 | 0)), lh = Math.round(size * 1.15), mid = Math.round((h - lh) / 2), full = n * 11 * cw, off = Math.max(4, (w - 3 * cw - full) / 2)
  g.textBaseline = 'top'
  g.fillStyle = '#0055aa'; g.fillRect(0, mid, w, lh)
  for (let r = Math.max(0, k.r - Math.ceil(mid / lh)); r < rows.length; r++) {
    const y = mid + (r - k.r) * lh; if (y > h) break
    g.fillStyle = r === k.r ? '#fff' : r % 4 ? '#6f8fc4' : '#b9d2ff'
    g.fillText(String(r).padStart(2, '0'), off, y + 1)
    for (let i = 0; i < n; i++) g.fillText(rows[r][i], off + (3 + i * 11) * cw, y + 1)
  }
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, k.vu[i] * 1.6); vus[i] = paused ? vus[i] : Math.max(v, vus[i] * .81)
    const x = off + (3 + i * 11 + 9) * cw + cw * 1.1, top = vus[i] * mid
    for (let y = 0; y < top; y += 4) { g.fillStyle = COPPER[Math.min(6, (1 - y / mid) * 7 | 0)]; g.fillRect(x, mid - y - 4, Math.max(4, cw * .7), 3) }
  }
  if (n < total) { g.fillStyle = '#ffb35c'; const s = `+${total - n} more channels`; const sw = g.measureText(s).width; g.fillStyle = '#00001c'; g.fillRect(w - sw - 10, h - lh - 2, sw + 10, lh + 2); g.fillStyle = '#ffb35c'; g.fillText(s, w - sw - 5, h - lh) }
}
let slide = 0, last = 0
let drawn = 0
function tick(t) {
  requestAnimationFrame(tick); if ($('desk').hidden || t - drawn < 30) return
  drawn = t
  const at = where(), dur = cur?.secs || 0
  if (!drag) { $('time').textContent = cfg.left && dur ? '-' + mmss(dur - at) : mmss(at); $('pos').value = dur ? at / dur * 1000 : 0 }
  const nm = $('name'), over = nm.scrollWidth - nm.clientWidth
  if (over > 2 && !calm.matches) { slide += Math.min(80, t - last) * .03; const cyc = over + 120, p = slide % (cyc * 2), q = p < cyc ? p : cyc * 2 - p; nm.scrollLeft = Math.max(0, Math.min(over, q - 60)) }
  last = t
  const v = fit($('viz')); cfg.viz ? scope(v[0], v[1], v[2], '#fff') : spectrum(...v)
  if (!shut.has('trk')) tracker(...fit($('pat')))
}

/* ---------- start ---------- */
{ const f = new File([jsiTune()], 'mod.hello workbench'); all.push({ id: 'jsi-demo', demo: true, file: f, path: 'Built-in JSI test tune', name: f.name, title: 'hello workbench', kind: 'mod', size: f.size, secs: 0 }) }
for (const e of document.querySelectorAll('.ver')) e.textContent = VERSION
draw(); cue(all[0]); say('Open your folder, or drop it anywhere on this page. Nothing is uploaded.')
requestAnimationFrame(tick); link()
window.JSIAmp = { add, play, state: () => ({ mode, playing, paused, at: where(), name: cur?.name, queue: queue.length, meta }), tap: () => { an.getByteTimeDomainData(wave); return Math.max(...wave) - 128 } }
