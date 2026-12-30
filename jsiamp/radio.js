// JSI Radio: an endless list. Tunes are fetched one at a time, straight from the archives, up to ten ahead.
import { grab, CAN_FETCH } from './web.js'
const $ = id => document.getElementById(id), pick = a => a[Math.random() * a.length | 0], AHEAD = 10, GAP = 900
const wait = ms => new Promise(r => setTimeout(r, ms))

/* ---------- where tunes come from ---------- */
const byNumber = (site, base, top, page) => async () => { const n = 1 + Math.random() * top | 0; return { key: site + n, src: base + n, name: `tune ${n}.mod`, site, num: n, page: page ? page + n : '' } }
const modArchive = byNumber('The Mod Archive', 'https://api.modarchive.org/downloads.php?moduleid=', 211000, 'https://modarchive.org/index.php?request=view_by_moduleid&query=')
const amp = byNumber('Amiga Music Preservation', 'https://amp.dascene.net/module/', 182000)

// Modland is plain folders, format then musician, and lets other pages read them
const ROOT = 'https://modland.com/pub/modules/', seenDirs = new Map()
const PT = 'Protracker', XM = 'Fasttracker 2', S3M = 'Screamtracker 3', IT = 'Impulsetracker', MED = 'OctaMED MMD1', MED0 = 'OctaMED MMD0'
function dir(url) {
  if (!seenDirs.has(url)) seenDirs.set(url, (async () => {
    const r = await fetch(url); if (r.status === 404) return []; if (!r.ok) throw Error('site')
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html'), out = []
    for (const tr of doc.querySelectorAll('tr')) {
      const a = tr.querySelector('td a'), h = a?.getAttribute('href'); if (!h || /^(\.\.|[?/]|https?:)/.test(h)) continue
      const c = tr.querySelectorAll('td'), href = h.replace(/\?.*/, '')
      try { out.push({ url: url + href, name: decodeURIComponent(href).replace(/\/$/, ''), folder: href.endsWith('/'), size: +c[1]?.textContent || 0, date: Date.parse((c[2]?.textContent || '').trim().replace(/-(\w{3})-/, ' $1 ')) || 0 }) } catch {}
    }
    return out
  })().catch(e => { seenDirs.delete(url); throw e }))
  if (seenDirs.size > 60) seenDirs.delete([...seenDirs.keys()].find(k => k.split('/').length > 7) || '')
  return seenDirs.get(url)
}
const folder = (...p) => ROOT + p.map(encodeURIComponent).join('/') + '/'
const TUNE = /\.(mod|xm|s3m|it|mmd\d|med)$|^mod\./i
async function modland({ kinds, who, max = 3e6, min = 2500, fresh }) {
  for (let k = 0; k < 6; k++) {
    const kind = pick(kinds); let by = who && pick(who[kind] || []), url = by && folder(kind, by)
    if (who && !by) continue
    if (!url) {
      let l = (await dir(folder(kind))).filter(f => f.folder && f.name[0] !== '_')
      if (fresh) l = l.sort((a, b) => b.date - a.date).slice(0, 50)
      if (!l.length) continue
      const f = pick(l); url = f.url; by = f.name
    }
    if (k) await wait(250)
    let l = await dir(url)
    if (!l.some(f => !f.folder)) { const sub = l.filter(f => f.folder); if (!sub.length) continue; url = pick(sub).url; l = await dir(url) } // tunes made with someone else
    l = l.filter(f => !f.folder && TUNE.test(f.name) && f.size >= min && f.size <= max && !heard.has(f.url))
    if (fresh) { l.sort((a, b) => b.date - a.date); const top = l[0]?.date; l = l.filter(f => top - f.date < 30 * 864e5).slice(0, 8) }
    if (!l.length) continue
    const f = pick(l); return { key: f.url, src: f.url, name: f.name, site: 'Modland', by, page: url }
  }
  return null
}
const LEGENDS = { [PT]: ['4-Mat', 'Jogeir Liljedahl', 'Lizardking', 'Moby', 'Dr. Awesome', 'Bruno', 'Jester', 'Heatbeat', 'Romeo Knight', 'Audiomonster', 'Nuke', 'Uncle Tom', 'Mahoney', 'Tip', 'Mantronix', 'Travolta', 'Virgill', 'Firefox', 'Captain', 'Emax'] }
const PC = { [S3M]: ['Purple Motion', 'Skaven', 'Necros', 'Karsten Koch', 'Leviathan'], [XM]: ['Elwood', 'Purple Motion', 'Lizardking', 'Jugi', 'Radix', 'Dizzy', 'Keith303', 'Wave', 'Awesome', 'Vic'], [IT]: ['Skaven', 'Necros', 'Purple Motion', 'Jeroen Tel', 'Dune', 'Saga Musix'] }
const GAMES = { [PT]: ['Allister Brimble', 'Barry Leitch', 'Chris Huelsbeck', 'Mark Knight', 'Tim Wright', 'Andrew Barnabas', 'Richard Joseph', 'Olof Gustafsson', 'Matthew Simmonds', 'David Whittaker'] }
const MODS = [PT, PT, PT, XM, XM, S3M, IT]
const STATIONS = [
  ['Anything goes', 'All three archives, any format', () => pick([modArchive, modArchive, amp, () => modland({ kinds: MODS })])()],
  ['The Mod Archive', 'Random picks', modArchive],
  ['Amiga only', 'Random picks from AMP', amp],
  ['Amiga legends', 'Lizardking, 4-Mat, Moby and friends', () => modland({ kinds: [PT], who: LEGENDS, min: 20000 })],
  ['Chiptunes', 'Tiny tunes, 32 KB or less', () => modland({ kinds: [PT, PT, XM], max: 32768 })],
  ['PC demo scene', 'Purple Motion, Skaven, Elwood and more', () => modland({ kinds: [S3M, XM, IT], who: PC, min: 30000 })],
  ['Game musicians', 'Brimble, Leitch, Huelsbeck and more', () => modland({ kinds: [PT], who: GAMES, min: 15000 })],
  ['MED corner', 'Made with OctaMED', () => modland({ kinds: [MED, MED, MED0] })],
  ['New in', 'The latest additions to Modland', () => modland({ kinds: MODS, fresh: true })]
]
const heard = new Set()

const gunzip = async f => /\.gz$/i.test(f.name) ? new File([await new Response(f.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()], f.name.slice(0, -3)) : f
// Fetch one tune and check that it plays. null: that one was no good
export async function fetchTune(at, probe, idOf) {
  const f = await gunzip(await grab(at.src, at.name)), p = await probe(f); if (!p) return null
  return { id: idOf(f), file: f, name: f.name, path: at.by ? `${at.by}/${f.name}` : f.name, kind: 'mod', size: f.size, secs: p.dur, title: p.title, type: p.type, src: at.src, by: at.by || p.artist || '', site: at.site, page: at.page, num: at.num, made: !!f.made }
}

/* ---------- the screen ---------- */
const mmss = s => `${s / 60 | 0}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export function radioScreen({ play, stop, probe, idOf, ready, current }) {
  if (!CAN_FETCH) { $('roff').hidden = false; $('ron').hidden = true; return { halt() {}, next() {}, draw() {}, waiting: () => false, resume() { return false } } }
  let station = null, queue = [], past = [], on = false, job = 0, waiting = false, now = null, fails = 0
  const say = t => { $('rmsg').textContent = t }
  const tabs = STATIONS.map((s, k) => { const b = document.createElement('button'), i = document.createElement('span'); b.textContent = s[0]; i.textContent = s[1]; b.append(i); b.onclick = () => { ready(); tune(k) }; b.setAttribute('aria-pressed', false); $('stations').append(b); return b })
  function tune(k) {
    station = k; queue = []; job++; fails = 0; on = true; waiting = true; tabs.forEach((b, i) => b.setAttribute('aria-pressed', i === k))
    stop(); say('Tuning in...'); draw(); fill()
  }
  async function fill() {
    const me = job, live = () => me === job && on
    if (fill.busy === me) return; fill.busy = me
    while (live() && queue.length < AHEAD) {
      const t0 = Date.now(); let t = null, err = false
      try { const at = await STATIONS[station][2](); if (!live()) break; if (at && !heard.has(at.key)) { heard.add(at.key); t = await fetchTune(at, probe, idOf); if (t && (t.secs < 25 || t.secs > 1200)) t = null } } catch (e) { err = !/message, not a tune|web page|error 404|too big/.test(e.message) }
      if (!live()) break
      if (t) { fails = 0; queue.push(t); if (waiting) { waiting = false; next(1) } else draw() }
      else if (err && ++fails > 7) { say("Can't reach the archive just now. Check your connection, or try another station."); on = !!now; break }
      await wait(Math.max(waiting && !err ? 200 : GAP, GAP * (1 + fails) - (Date.now() - t0))) // go easy on the archives
    }
    if (fill.busy === me) fill.busy = 0
  }
  function start(t) { if (now && now !== t) { past.push(now); if (past.length > 20) past.shift() } now = t; on = true; say(''); play(t); draw(); fill() }
  function next(d) {
    if (station == null) return
    if (d < 0) { if (!past.length) return now && play(now); const t = past.pop(); if (now) queue.unshift(now); now = null; return start(t) }
    if (queue.length) return start(queue.shift())
    waiting = true; on = true; stop(); say('Finding the next tune...'); fill()
  }
  function draw() {
    const f = document.createDocumentFragment()
    for (const t of queue) {
      const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span')
      b.textContent = t.title || t.name; b.title = `${t.name}, from ${t.site}`; b.onclick = () => { ready(); queue.splice(queue.indexOf(t), 1); start(t) }; s.textContent = mmss(t.secs); li.append(b, s); f.append(li)
    }
    if (!queue.length) { const li = document.createElement('li'); li.className = 'none'; li.textContent = station == null ? 'Pick a station and tunes line up here.' : 'Finding tunes...'; f.append(li) }
    $('rq').replaceChildren(f)
    const t = waiting ? null : current(), dl = $('rfacts'), row = (k, v) => { if (!v) return; const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; dl.append(a, b) }
    dl.replaceChildren(); $('rlinks').hidden = !t
    if (!t) return
    row('From', t.site); row('File', t.made || /^tune \d+\.mod$/.test(t.name) ? '' : t.name); row('By', t.by); row('Tune number', t.num ? String(t.num) : ''); row('Size', `${Math.max(1, Math.round(t.size / 1024))} KB`)
    $('rpage').hidden = !t.page; if (t.page) $('rpage').href = t.page; $('rpage').textContent = t.site === 'Modland' ? 'Their folder' : 'Its page'; $('rget').href = t.src
  }
  draw()
  return { next, draw, tune, waiting: () => waiting, halt() { on = false; waiting = false; draw() }, resume() { if (station == null) { tune(0); return true } on = true; if (!now) { waiting = true; fill(); return true } fill(); return false } }
}
