// Playlists: saved in this browser with a copy of every tune, so they open again without hunting for the files.
// "Save as a file" makes a zip of the tunes with a normal .m3u inside, to move a playlist or give it to someone.
import { identify } from './decode.js'
import { zipUp } from './samples.js'

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('jsiamp', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('lists', { keyPath: 'name' }); r.result.createObjectStore('files') }
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(Error('blocked'))
})
let line = null
const run = async (store, mode, f) => {
  const db = await (line ||= open().catch(e => { line = null; throw e }))
  return new Promise((ok, no) => { const t = db.transaction(store, mode), q = f(t.objectStore(store)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error || q?.error || Error('storage')) })
}
const FIELDS = ['id', 'name', 'path', 'title', 'kind', 'secs', 'size', 'src', 'by', 'site', 'page']
const plain = t => Object.fromEntries(FIELDS.filter(k => t[k]).map(k => [k, t[k]]))
export const shelf = {
  all: async () => (await run('lists', 'readonly', s => s.getAll())).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })),
  async get(name) { // the tunes, each with its file if a copy was kept
    const l = await run('lists', 'readonly', s => s.get(name)); if (!l) return null
    const out = []
    for (const t of l.tunes) { const b = await run('files', 'readonly', s => s.get(t.id)); out.push({ ...t, secs: t.secs || 0, file: b ? new File([b], t.name) : null }) }
    return out
  },
  async put(name, tunes, tell = () => {}) { // returns how many tunes had no room for a copy
    const have = new Set(await run('files', 'readonly', s => s.getAllKeys())); let left = 0, k = 0
    for (const t of tunes) {
      if (++k % 10 === 0) tell(k, tunes.length)
      if (!t.file || have.has(t.id)) continue
      try { const b = new Blob([await t.file.arrayBuffer()]); await run('files', 'readwrite', s => s.put(b, t.id)); have.add(t.id) } catch { left++ }
    }
    await run('lists', 'readwrite', s => s.put({ name, at: Date.now(), tunes: tunes.map(plain) }))
    navigator.storage?.persist?.().catch(() => {}); await tidy(); return left
  },
  async del(name) { await run('lists', 'readwrite', s => s.delete(name)); await tidy() }
}
async function tidy() { // drop copies that no playlist uses any more
  const used = new Set((await run('lists', 'readonly', s => s.getAll())).flatMap(l => l.tunes.map(t => t.id)))
  for (const k of await run('files', 'readonly', s => s.getAllKeys())) if (!used.has(k)) await run('files', 'readwrite', s => s.delete(k))
}

export async function toZip(name, tunes) {
  const files = [], names = new Set(), m = ['#EXTM3U', '#PLAYLIST:' + name]; let gone = 0
  for (const t of tunes) {
    let n = t.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_'); for (let k = 2; names.has(n.toLowerCase()); k++) n = `${k} ${t.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_')}`
    m.push(`#EXTINF:${Math.round(t.secs || -1)},${(t.title || t.name).replace(/[\r\n]+/g, ' ')}`)
    const { id, ...rest } = plain(t); m.push('#JSIAMP:' + JSON.stringify(rest))
    try { if (!t.file) throw 0; files.push([n, new Uint8Array(await t.file.arrayBuffer())]); names.add(n.toLowerCase()); m.push(n) } catch { gone++; m.push(t.src || n) }
  }
  return { blob: zipUp([[name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_') + '.m3u', new TextEncoder().encode(m.join('\r\n') + '\r\n')], ...files]), gone }
}
// A .m3u, or a zip with one inside -> { name, tunes }, or null when it is neither
export async function fromFile(file) {
  let text, kids = []
  if (/\.m3u8?$/i.test(file.name)) text = new TextDecoder().decode(await file.arrayBuffer())
  else if (/\.zip$/i.test(file.name)) {
    try { kids = identify(new Uint8Array(await file.arrayBuffer()), file.name).children || [] } catch { return null }
    const l = kids.find(k => /^[^/]+\.m3u8?$/i.test(k.path)); if (!l) return null
    text = new TextDecoder().decode(await l.get())
  } else return null
  const tunes = []; let next = {}, name = file.name.replace(/( playlist)?\.\w+$/i, '')
  for (const raw of text.replace(/^\ufeff/, '').split(/\r?\n/)) {
    const s = raw.trim(); let m; if (!s) continue
    if (m = s.match(/^#PLAYLIST:(.+)/i)) name = m[1].trim()
    else if (m = s.match(/^#EXTINF:(-?[\d.]+)[^,]*,(.*)/i)) next = { ...next, secs: Math.max(0, +m[1]), title: m[2] }
    else if (m = s.match(/^#JSIAMP:(.+)/)) { try { const o = JSON.parse(m[1]); for (const k of FIELDS) if (k !== 'id' && ['string', 'number'].includes(typeof o[k])) next[k] = o[k] } catch {} }
    else if (s[0] !== '#') {
      const web = /^https:\/\//i.test(s), base = s.split(/[\\/]/).pop(), kid = kids.find(k => k.path === s)
      let nm = base; if (web) try { nm = decodeURIComponent(base.split(/[?#]/)[0]) || base } catch {}
      const t = { ...next, name: next.name || nm }; t.path ||= t.name
      if (web) t.src ||= s
      if (!/^https:\/\//i.test(t.src || 'https://')) delete t.src
      if (!/^https:\/\//i.test(t.page || 'https://')) delete t.page
      if (kid) { t.file = new File([await kid.get()], t.name); t.size = t.file.size }
      tunes.push(t); next = {}
    }
  }
  return { name, tunes }
}

/* ---------- the little window: save, load, or add one tune ---------- */
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e }
const btn = (text, f, cls) => { const b = el('button', text, cls); b.type = 'button'; b.onclick = () => f(b); return b }
// Ask twice before anything is lost: the first press changes the button, the second does it
export const sure = (b, ask, f) => { if (b.dataset.sure) { clearTimeout(+b.dataset.sure); delete b.dataset.sure; b.textContent = b.dataset.was; f() } else { b.dataset.was = b.textContent; b.textContent = ask; b.dataset.sure = setTimeout(() => { delete b.dataset.sure; b.textContent = b.dataset.was }, 4000) } }
const count = n => `${n} tune${n === 1 ? '' : 's'}`
export function listWindow(app) {
  const d = document.getElementById('dlg'), body = document.getElementById('dlgB'), title = document.getElementById('dlgT')
  document.getElementById('dlgX').onclick = () => d.close(); d.onclick = e => { if (e.target === d) d.close() }
  const show = (t, ...kids) => { title.textContent = t; body.replaceChildren(...kids.filter(Boolean)); if (!d.open) d.showModal() }
  const all = () => shelf.all().catch(() => null), note = t => { const p = el('p', t); p.setAttribute('role', 'status'); return p }
  const nameBox = (label, value) => { const l = el('label', label), i = el('input'); i.maxLength = 60; i.value = value || ''; i.autocomplete = 'off'; l.append(i); return [l, i] }
  const clean = s => s.replace(/\s+/g, ' ').trim()
  const noStore = "This browser won't let JSIAmp save playlists here. You can still save one as a file."

  async function save() {
    const lists = await all(), [l, i] = nameBox('Name', app.name() || ''), msg = note(lists ? 'Kept in this browser, with a copy of every tune.' : noStore), form = el('form'), row = el('div', '', 'acts'), go = el('button', 'Save', 'main')
    const file = btn('Save as a file', async b => { const n = clean(i.value) || 'JSIAmp playlist'; b.disabled = true; msg.textContent = 'Packing...'; const { blob, gone } = await toZip(n, app.tunes()); const err = await app.saveFile(n.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() + ' playlist.zip', blob); msg.textContent = err || (gone ? `Saved. ${count(gone)} went in by name only.` : 'Saved. Open it again with Load, on any computer.'); b.disabled = false })
    go.disabled = !lists
    const write = async n => { go.disabled = true; try { const left = await shelf.put(n, app.tunes(), (k, of) => { msg.textContent = `Saving ${k} of ${of}...` }); app.saved(n, left); d.close() } catch (e) { console.warn(e); msg.textContent = noStore; go.disabled = false } }
    form.onsubmit = e => { e.preventDefault(); const n = clean(i.value); if (!n) { msg.textContent = 'Give it a name first.'; return i.focus() } if (lists?.some(x => x.name === n) && n !== app.name()) sure(go, 'Replace the old one?', () => write(n)); else write(n) }
    row.append(go, file); form.append(l, row, msg); show('Save playlist', form); i.focus(); i.select()
  }
  async function load() {
    const lists = await all(), ul = el('ul', '', 'well lcd'), msg = note(lists ? '' : noStore)
    const into = async (n, end) => { msg.textContent = 'Opening...'; try { app.open(n, await shelf.get(n), end); d.close() } catch (e) { console.warn(e); msg.textContent = 'Could not open that one.' } }
    for (const x of lists || []) {
      const li = el('li'), t = el('div'), a = el('div', '', 'acts'); t.append(el('b', x.name), el('i', count(x.tunes.length)))
      a.append(btn('Load', b => app.risky() ? sure(b, 'Lose unsaved list?', () => into(x.name)) : into(x.name), 'main'), btn('Add to end', () => into(x.name, true)), btn('Delete', b => sure(b, 'Really delete?', async () => { await shelf.del(x.name).catch(() => {}); app.deleted(x.name); load() })))
      li.append(t, a); ul.append(li)
    }
    if (lists && !lists.length) ul.append(el('li', 'No saved playlists yet. Put some tunes in the list, then press Save.', 'none'))
    show('Load playlist', ul, btn('Open a playlist file', () => { d.close(); app.pickFile() }), msg)
  }
  let lastUsed = ''
  async function addTo(t, fromAir) {
    if (!t) return
    const lists = await all(), ul = el('ul', '', 'well lcd'), msg = note(lists ? '' : noStore), what = el('p', t.title || t.name, 'what')
    const put = async (n, fresh) => {
      try {
        const old = fresh ? [] : await shelf.get(n) || []
        if (old.some(x => x.id === t.id)) { msg.textContent = `It's already in ${n}.`; return }
        await shelf.put(n, [...old, t]); lastUsed = n; app.grew(n, t); d.close()
      } catch (e) { console.warn(e); msg.textContent = noStore }
    }
    const item = (label, n, f) => { const li = el('li'), b = btn(label, f, 'pick'); b.append(el('i', n)); li.append(b); ul.append(li); return b }
    if (fromAir) item('The list on the Player screen', count(app.tunes().length), () => { app.toPlayer(t); d.close() })
    for (const x of (lists || []).sort((a, b) => (b.name === lastUsed) - (a.name === lastUsed))) item(x.name, count(x.tunes.length), () => put(x.name))
    const form = el('form'), [l, i] = nameBox('New playlist', ''), go = el('button', 'Create and add', 'main'); go.disabled = !lists
    form.onsubmit = e => { e.preventDefault(); const n = clean(i.value); if (!n) { msg.textContent = 'Give it a name first.'; return i.focus() } put(n, !lists?.some(x => x.name === n)) }
    form.append(l, go); show('Add to a playlist', what, ul.childNodes.length ? ul : null, form, msg)
    ;(ul.querySelector('button') || i).focus()
  }
  return { save, load, addTo }
}
