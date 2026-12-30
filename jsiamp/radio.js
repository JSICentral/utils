// JSI Radio: an endless list. Tunes are fetched one at a time, straight from the archives, up to ten ahead.
import { grab, CAN_FETCH } from './web.js'
import { oneTune } from './decode.js'
import { decks } from './dj.js'
import { modArchive, amp, modland, anthology, hardcore, aminet, heard, PT, XM, S3M, IT, MED, MED0, MODS } from './sources.js'
const $ = id => document.getElementById(id), pick = a => a[Math.random() * a.length | 0], AHEAD = 10, GAP = 900
const wait = ms => new Promise(r => setTimeout(r, ms))

const LEGENDS = { [PT]: ['4-Mat', 'Jogeir Liljedahl', 'Lizardking', 'Moby', 'Dr. Awesome', 'Bruno', 'Jester', 'Heatbeat', 'Romeo Knight', 'Audiomonster', 'Nuke', 'Uncle Tom', 'Mahoney', 'Tip', 'Mantronix', 'Travolta', 'Virgill', 'Firefox', 'Captain', 'Emax'] }
const PC = { [S3M]: ['Purple Motion', 'Skaven', 'Necros', 'Karsten Koch', 'Leviathan'], [XM]: ['Elwood', 'Purple Motion', 'Lizardking', 'Jugi', 'Radix', 'Dizzy', 'Keith303', 'Wave', 'Awesome', 'Vic'], [IT]: ['Skaven', 'Necros', 'Purple Motion', 'Jeroen Tel', 'Dune', 'Saga Musix'] }
const GAMES = { [PT]: ['Allister Brimble', 'Barry Leitch', 'Chris Huelsbeck', 'Mark Knight', 'Tim Wright', 'Andrew Barnabas', 'Richard Joseph', 'Olof Gustafsson', 'Matthew Simmonds', 'David Whittaker'] }
const STATIONS = [
  ['Anything goes', 'A mix from all the archives', () => pick([modArchive, modArchive, amp, amp, () => modland({ kinds: MODS }), () => modland({ kinds: MODS }), () => anthology()])()],
  ['The Mod Archive', 'Random picks', modArchive],
  ['Amiga only', 'Random picks from AMP', amp],
  ['Amiga legends', 'Lizardking, 4-Mat, Moby and friends', () => modland({ kinds: [PT], who: LEGENDS, min: 20000 })],
  ['Chiptunes', 'Tiny tunes, 32 KB or less', () => modland({ kinds: [PT, PT, XM], max: 32768 })],
  ['PC demo scene', 'Purple Motion, Skaven, Elwood and more', () => modland({ kinds: [S3M, XM, IT], who: PC, min: 30000 })],
  ['Game musicians', 'Brimble, Leitch, Huelsbeck and more', () => modland({ kinds: [PT], who: GAMES, min: 15000 })],
  ['Mods Anthology', 'The classic 1996 Amiga CDs', () => anthology()],
  ['Techno and dance', 'From the Mods Anthology CDs', () => anthology('D-Techno')],
  ['Party compos', 'Demo party competition entries', () => anthology('Compos')],
  ['Aminet', 'From the Aminet Set CDs, 1995 to 2000', aminet],
  ['Hardcore', 'Gabber: loud, fast and rude', hardcore],
  ['MED corner', 'Made with OctaMED', () => modland({ kinds: [MED, MED, MED0] })],
  ['New in', 'The latest additions to Modland', () => modland({ kinds: MODS, fresh: true })]
]

// Fetch one tune and check that it plays. null: that one was no good
export async function fetchTune(at, probe, idOf) {
  const got = await grab(at.src, at.name), f = await oneTune(got), p = f && await probe(f); if (!p) return null
  return { id: idOf(f), file: f, name: f.name, path: at.by ? `${at.by}/${f.name}` : f.name, kind: 'mod', size: f.size, secs: p.dur, title: p.title, type: p.type, src: at.src, by: at.by || p.artist || '', site: at.site, page: at.page, from: at.from, num: at.num, party: at.party, made: !!got.made }
}

/* ---------- the screen ---------- */
const mmss = s => `${s / 60 | 0}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export function radioScreen({ play, stop, probe, idOf, ready, current }) {
  if (!CAN_FETCH) { $('roff').hidden = false; $('ron').hidden = true; return { halt() {}, next() {}, draw() {}, waiting: () => false, resume() { return false } } }
  const dj = decks()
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
  function start(t) { if (now && now !== t) { past.push(now); if (past.length > 20) past.shift(); dj.next() } now = t; on = true; say(''); play(t); draw(); fill() }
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
    dl.replaceChildren(); $('rlinks').hidden = !t; $('rdjs').hidden = !!t
    if (!t) return
    row('DJ', dj.who()); dl.lastChild.id = 'rdjn'; row('From', t.from || t.site); row('File', t.made || /^tune \d+\.mod$/.test(t.name) ? '' : t.name); row('By', t.by); row('Party', t.party); row('Tune number', t.num ? String(t.num) : ''); row('Size', `${Math.max(1, Math.round(t.size / 1024))} KB`)
    $('rpage').hidden = !t.page; if (t.page) $('rpage').href = t.page; $('rpage').textContent = t.site === 'Modland' ? 'Their folder' : t.site === 'Internet Archive' ? 'Its collection' : 'Its page'; $('rget').href = t.src
  }
  draw()
  return { next, draw, tune, waiting: () => waiting, halt() { on = false; waiting = false; draw() }, resume() { if (station == null) { tune(0); return true } on = true; if (!now) { waiting = true; fill(); return true } fill(); return false } }
}
