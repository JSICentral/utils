// The Files screen: everything in the folder, with a viewer that explains Amiga files.
import { identify, words, hex, size } from './decode.js'
import { guess, sniff } from './formats.js'
import { tuneSamples, sampleWav, fileName, zipUp } from './samples.js'
const $ = id => document.getElementById(id)
const LABEL = [[/\.info$/i, 'icon'], [/\.slave$/i, 'slave'], [/\.(zip|lha|lzh|lzx)$/i, 'archive'], [/\.(adf|dms)$|(^|\/)disk\.\d+$/i, 'disk'], [/\.(txt|nfo|diz|doc|guide|readme|asc)$|(^|\/)read.?me[^/]*$/i, 'text'], [/\.(iff|ilbm|lbm|png|jpe?g|gif)$/i, 'picture']]
const label = p => { const n = p.split('/').pop(), l = LABEL.find(x => x[0].test(p)); if (l) return l[1]; const g = guess(n); return g === 'mod' ? 'mod' : g === 'audio' || g === 'sample' ? 'sound' : '' }

export function filesScreen({ addTunes, playTune, hushTune }) {
  let items = [], open = null, bytes = null, tab = 'read', shown = 0, job = 0
  const itemOf = (path, sz, get, depth = 0, show = path) => ({ path, size: sz, get, depth, show, kids: null, id: path + '|' + sz })
  function add(list) {
    const have = new Set(items.map(i => i.id))
    const fresh = list.map(([f, path]) => itemOf(path, f.size, async () => new Uint8Array(await f.arrayBuffer()))).filter(i => !have.has(i.id))
    items.push(...fresh); items.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' })); draw(); return fresh
  }
  const flat = (l, q, o = []) => { for (const i of l) { if (!q || i.path.toLowerCase().includes(q) || i.kids) o.push(i); if (i.kids) flat(i.kids, q, o) } return o }
  function draw() {
    const l = flat(items, $('fq').value.trim().toLowerCase()), f = document.createDocumentFragment()
    for (const i of l) {
      const li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('span'), cut = i.show.lastIndexOf('/') + 1, dir = document.createElement('i')
      dir.textContent = i.show.slice(0, cut).split('/').slice(-2).join('/'); b.append(dir, i.show.slice(cut)); b.title = i.path; b.style.paddingLeft = 8 + i.depth * 18 + 'px'
      s.textContent = label(i.path); li.append(b, s); if (i === open) li.className = 'on'; b.onclick = () => look(i, true); f.append(li)
    }
    if (!l.length) { const li = document.createElement('li'); li.className = 'none'; li.textContent = items.length ? 'No files match.' : 'Open a folder, or drop a zip, disk or icon here to see what it is.'; f.append(li) }
    const y = $('frows').scrollTop; $('frows').replaceChildren(f); $('frows').scrollTop = y
  }
  async function look(i, toggle) {
    if (toggle && i.kids && i === open) { i.kids = null; return draw() }
    const me = ++job; open = i; bytes = null; draw(); $('vname').textContent = i.path.split('/').pop(); clear(); $('what').textContent = 'Reading...'
    let u
    try { if (i.size > 3e8) throw Error('This file is too big to open here.'); u = await i.get() } catch (e) { if (me !== job) return; $('what').textContent = 'Could not open it'; $('vtext').textContent = /NotFound|NotReadable/.test(e.name) ? 'If it is online-only in OneDrive, download it first.' : e.message || 'The file could not be read.'; return }
    if (me !== job) return
    bytes = u; const r = identify(u, i.path), tune = r.what === 'Data' || /sound|PowerPacker|XPK/.test(r.what) ? sniff(u) || (guess(i.path.split('/').pop()) === 'mod' && 'mod') : null
    if (tune) { r.what = tune === 'mod' ? 'Music module' : 'Sound file'; r.note = null; if (tune === 'mod' && r.what && u.length > 1084) r.text = r.text || modNames(u) }
    if (r.children) {
      const before = i.kids; i.kids = before || r.children.map(k => itemOf(i.path + '/' + k.path, k.size, k.get, i.depth + 1, k.path)).sort((a, b) => a.path.localeCompare(b.path)); draw()
      if (r.archive || r.children.length) await pack(i, r)
      if (me !== job) return
      const tunes = i.kids.filter(k => ['mod', 'audio', 'sample'].includes(guess(k.path.split('/').pop())))
      if (tunes.length) button(`Add ${tunes.length} tune${tunes.length > 1 ? 's' : ''} to the playlist`, async b => { b.disabled = true; const out = []; for (const k of tunes) try { out.push([new File([await k.get()], k.path.split('/').pop()), k.path]) } catch {} ; await addTunes(out); b.textContent = `Added ${out.length}` })
    }
    if (tune) button('Play it', () => playTune(new File([u], i.path.split('/').pop()), i.path))
    if (tune === 'mod') { let s = null; try { s = tuneSamples(u) } catch (e) { console.warn(e) } if (s?.names) { const l = s.names.map((x, k) => [k + 1, x]).filter(x => x[1].trim()); r.text = l.length ? 'Sample names\n\n' + l.map(([k, x]) => String(k).padStart(2, '0') + ' ' + x).join('\n') : '' }
      if (s) button('Extract samples', b => extract(i.path.split('/').pop(), s, b)); else r.text = (r.text ? r.text + '\n\n' : '') + 'Samples can be extracted from MOD, S3M, XM and IT tunes, but not from this one.'; button('Export to MP3', b => toMp3(i.path.split('/').pop(), u, b)) }
    r.facts.push(['Size', size(u.length)]); show(r)
  }
  // For an archive or disk, pull the useful bits out of the files inside: who made it, what it needs, and the readme
  async function pack(i, r) {
    const base = i.path.length + 1, texts = []
    const slave = i.kids.find(k => /\.slave$/i.test(k.path)), read = i.kids.find(k => label(k.path) === 'text') , ico = i.kids.find(k => /\.info$/i.test(k.path) && !/read.?me/i.test(k.path) && k.path.slice(base).includes('/')) || i.kids.find(k => /\.info$/i.test(k.path))
    const peek = async k => { try { return k && identify(await k.get(), k.path) } catch { return null } }
    const [s, t, c] = [await peek(slave), await peek(read), await peek(ico)]
    if (s?.slave) { r.what = 'WHDLoad demo or game'; r.facts = [...s.facts, ...r.facts]; texts.push(s.text.split('\n\nA slave is')[0]) }
    if (c?.images?.length) r.images = c.images
    if (t?.text) texts.push(read.path.slice(base) + '\n\n' + t.text.replace(/^\s*\n|\s+$/g, ''))
    texts.push('Files inside\n\n' + i.kids.map(k => `${size(k.size).padStart(10)}  ${k.path.slice(base)}`).join('\n'))
    r.text = [r.text, ...texts].filter(Boolean).join('\n\n' + '-'.repeat(30) + '\n\n')
  }
  const stem = name => name.replace(/^(mod|med|xm|s3m|it|stk)\./i, '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'mod'
  let saver = null
  async function saveFile(filename, data) { // '' when saved, or what went wrong
    if (!window.claude) { // an ordinary web page, such as the GitHub copy: a plain download
      const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return ''
    }
    try {
      const d = await (saver ||= window.claude?.use?.('downloads') ?? null)
      if (!d) { saver = null; throw { code: 'unavailable' } }
      await d.save({ filename, data }); return ''
    } catch (e) { return e?.code === 'declined' ? 'Not saved.' : e?.code === 'rate_limited' ? 'Wait a moment, then try again.' : 'This view cannot save files. Open JSIAmp in a browser on your computer and try again.' }
  }
  let mp3 = null
  const stopMp3 = () => { if (mp3) { mp3.w.terminate(); mp3.b.textContent = 'Export to MP3'; mp3 = null } }
  function toMp3(name, u, b) {
    if (mp3) { stopMp3(); $('vmsg').textContent = 'Export stopped.'; return }
    const w = new Worker(new URL('mp3worker.js' + new URL(import.meta.url).search, import.meta.url), { type: 'module' }), out = stem(name) + '.mp3', bad = () => { stopMp3(); $('vmsg').textContent = 'Could not turn this one into an MP3.' }
    mp3 = { w, b }; b.textContent = 'Stop, 0% done'; $('vmsg').textContent = 'Making the MP3...'
    w.onerror = bad
    w.onmessage = async ({ data: m }) => {
      if (m.part != null) b.textContent = `Stop, ${Math.round(m.part * 100)}% done`
      else if (m.fail) bad()
      else {
        stopMp3(); $('vmsg').textContent = 'Saving...'; const err = await saveFile(out, m.blob); if (!b.isConnected) return
        $('vmsg').textContent = err || `Saved ${out}, ${size(m.blob.size)}.`
        if (err) { const again = document.createElement('button'); again.textContent = 'Save the MP3'; again.onclick = async () => { const e = await saveFile(out, m.blob); $('vmsg').textContent = e || `Saved ${out}.`; if (!e) again.remove() }; b.after(again) }
      }
    }
    const copy = u.slice().buffer; w.postMessage({ buf: copy, name: stem(name) }, [copy])
  }
  // The sample list: listen, tick the ones you want, save them as WAVs in a zip
  const ear = new Audio(); let earUrl = null, lit = null
  const quiet = () => { ear.pause(); if (lit) { lit.textContent = 'Listen'; lit = null } if (earUrl) { URL.revokeObjectURL(earUrl); earUrl = null } }
  ear.onended = quiet
  function extract(name, list, opener) {
    const box = $('smp'); if (!box.hidden) return pick('read')
    const ticks = list.map(() => true), bar = document.createElement('div'), all = document.createElement('button'), save = document.createElement('button'), sp = document.createElement('select'), msg = document.createElement('p'), ul = document.createElement('ul'), boxes = []
    const upd = () => { const n = ticks.filter(Boolean).length; all.textContent = n === list.length ? 'Untick all' : 'Tick all'; save.textContent = `Save ${n} sample${n === 1 ? '' : 's'}`; save.disabled = !n }
    let plain = false; const infos = [], info = () => list.forEach((s, k) => { infos[k].textContent = `${plain ? s.std : s.note || 'not used'}  ${(s.data.length / (plain ? s.base : s.rate)).toFixed(2)}s${s.loopFrom >= 0 ? ' loops' : ''}${s.cut ? ' cut short' : ''}` })
    sp.setAttribute('aria-label', 'Sample speed'); sp.append(new Option('Speed: as in the tune', ''), new Option('Speed: ' + (list[0].std === 'C-2' ? 'Amiga C-2' : 'standard C-5'), '1')); sp.onchange = () => { plain = !!sp.value; quiet(); info() }
    msg.textContent = 'Saves WAV files, packed in a zip.'; msg.setAttribute('role', 'status')
    all.onclick = () => { const v = !ticks.every(Boolean); ticks.fill(v); boxes.forEach(b => b.checked = v); upd() }
    save.onclick = async () => {
      const files = list.filter((_, k) => ticks[k]).map(s => [fileName(s), sampleWav(s, plain)]), base = stem(name)
      save.disabled = true
      msg.textContent = await saveFile(base + ' samples.zip', zipUp(files)) || `Saved ${files.length} WAV file${files.length > 1 ? 's' : ''} as ${base} samples.zip.`
      upd()
    }
    list.forEach((s, k) => {
      const li = document.createElement('li'), l = document.createElement('label'), c = document.createElement('input'), t = document.createElement('span'), i = document.createElement('i'), b = document.createElement('button')
      c.type = 'checkbox'; c.checked = true; c.onchange = () => { ticks[k] = c.checked; upd() }; boxes.push(c)
      t.textContent = fileName(s).slice(0, -4); infos.push(i)
      b.textContent = 'Listen'; b.setAttribute('aria-label', 'Listen to ' + t.textContent)
      b.onclick = () => { const again = lit === b; quiet(); if (again) return; hushTune(); earUrl = URL.createObjectURL(new Blob([sampleWav(s, plain)], { type: 'audio/wav' })); ear.src = earUrl; lit = b; b.textContent = 'Stop'; ear.play().catch(quiet) }
      l.append(c, t, i); li.append(l, b); ul.append(li)
    })
    bar.append(save, all, sp); upd(); info(); box.replaceChildren(bar, msg, ul); box.hidden = false; $('vtext').hidden = true; $('vmore').hidden = true; opener.setAttribute('aria-pressed', true)
    for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', false)
  }
  const shutSamples = () => { quiet(); $('smp').hidden = true; $('smp').replaceChildren(); $('vtext').hidden = false; for (const b of $('vact').children) b.removeAttribute('aria-pressed') }
  const modNames = u => { const o = []; for (let k = 0; k < 31; k++) { const s = [...u.subarray(20 + k * 30, 42 + k * 30)].map(c => c >= 32 && c < 127 ? String.fromCharCode(c) : c ? '?' : '').join('').trimEnd(); if (s && !s.includes('??')) o.push(String(k + 1).padStart(2, '0') + ' ' + s) } return o.length ? 'Sample names\n\n' + o.join('\n') : '' }
  function button(t, f) { const b = document.createElement('button'); b.textContent = t; b.onclick = () => f(b); $('vact').append(b) }
  function clear() { stopMp3(); $('vmsg').textContent = ''; shutSamples(); for (const k of ['vact', 'pics', 'facts', 'vtext']) $(k).replaceChildren(); $('vmore').hidden = true; $('what').textContent = '' }
  let now = null
  function show(r) {
    now = r; $('what').textContent = r.what
    for (const p of r.images || []) {
      const c = document.createElement('canvas'), f = document.createElement('figure'), l = document.createElement('figcaption'); c.width = p.w; c.height = p.h
      c.getContext('2d').putImageData(new ImageData(p.px, p.w, p.h), 0, 0); const z = Math.max(1, Math.min(4, Math.floor(150 / Math.max(p.w, p.h)))); c.style.width = p.w * z + 'px'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', p.label + ' icon picture'); l.textContent = p.label; f.append(c, l); $('pics').append(f)
    }
    if (r.blob) { const m = new Image(); m.src = URL.createObjectURL(r.blob); m.onload = () => URL.revokeObjectURL(m.src); m.alt = 'The picture in this file'; $('pics').append(m) }
    for (const [k, v] of r.facts) { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; $('facts').append(a, b) }
    pick(tab === 'read' && !r.text && !r.images?.length && !r.blob && !r.children ? 'words' : tab, true)
  }
  function pick(t, soft) {
    if (!soft) tab = t
    shutSamples()
    for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', b.dataset.tab === t)
    if (!bytes) return
    $('vmore').hidden = true; const v = $('vtext'); v.scrollTop = 0
    if (t === 'read') v.textContent = [now.note, now.text].filter(Boolean).join('\n\n') || 'There is no text to show in this file. Try Words or Hex.'
    if (t === 'words') { const w = words(bytes); v.textContent = (now.note ? now.note + '\n\n' : '') + (w.length ? w.map(x => x[1]).join('\n') : 'No readable words found. It is probably pictures, sound, code or packed data.') }
    if (t === 'hex') { shown = 0; v.textContent = ''; more() }
  }
  function more() { $('vtext').append((shown ? '\n' : '') + hex(bytes, shown, 4096, $('vtext').clientWidth > 620)); shown += 4096; $('vmore').hidden = shown >= bytes.length }
  $('vmore').onclick = more; $('fq').oninput = draw
  for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => pick(b.dataset.tab)
  $('fclear').onclick = () => { job++; items = []; open = bytes = null; draw(); clear(); $('vname').textContent = 'Viewer' }
  draw()
  const find = (path, size) => items.find(i => i.path === path && i.size === size)
  return { add, look, find, saveFile }
}
