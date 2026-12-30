// The Web screen. The archives open in a new tab. A pasted link can also play here, if this page and the archive both allow it:
// a page on claude.ai may never fetch from other sites, and elsewhere it is up to each archive.
const $ = id => document.getElementById(id), q = encodeURIComponent
const SITES = [
  { name: 'The Mod Archive', about: 'Mods of every kind, with ratings. Press the green arrow by a tune to download it.', links: [
    ['Search', s => s ? `https://modarchive.org/index.php?request=search&query=${q(s)}&submit=Find&search_type=filename_or_songtitle` : 'https://modarchive.org/index.php?request=view_searchbox'],
    ['Random tune', () => 'https://modarchive.org/index.php?request=view_random'], ['New', () => 'https://modarchive.org/index.php?request=view_actions_uploads']] },
  { name: 'Amiga Music Preservation', about: 'Tunes listed with who made them. Searches need 3 letters or more.', links: [
    ['Search', s => s.length > 2 ? `https://amp.dascene.net/modules?q=${q(s.includes('*') ? s : `*${s}*`)}` : 'https://amp.dascene.net/modules'],
    ['Random tunes', () => 'https://amp.dascene.net/modules'], ['New', () => 'https://amp.dascene.net/whatsnew']] },
  { name: 'Modland', about: 'Plain folders, sorted by format and then by musician. No search here, but great for a rummage.', links: [
    ['ProTracker', () => 'https://modland.com/pub/modules/Protracker/'], ['All formats', () => 'https://modland.com/pub/modules/']] }
]
export function direct(s) { // a tune's page or player link -> its download link
  let u; try { u = new URL(/^https?:/i.test(s) ? s : 'https://' + s) } catch { return null }
  if (/(^|\.)modarchive\.org$/i.test(u.hostname)) { const id = u.searchParams.get('moduleid') || (/^view_(by_moduleid|player)$/.test(u.searchParams.get('request') || '') && u.searchParams.get('query')) || u.search.match(/^\?(\d+)$/)?.[1]; return /^\d+$/.test(id || '') ? 'https://api.modarchive.org/downloads.php?moduleid=' + id : null }
  if (/^amp\.dascene\.net$/i.test(u.hostname)) { const id = u.pathname.match(/^\/module\/(\d+)/)?.[1]; return id ? 'https://amp.dascene.net/module/' + id : null }
  return null
}
const link = (text, href, main) => { const a = document.createElement('a'); a.className = main ? 'go main' : 'go'; a.textContent = text; a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a }
const CAN_FETCH = !window.claude
async function grab(url, name) {
  let r; try { r = await fetch(url) } catch { throw Error('That site does not let other pages fetch its tunes. Download it, then press Play a download.') }
  if (!r.ok) throw Error(`The site answered with error ${r.status}.`)
  if (+r.headers.get('content-length') > 5e7) throw Error('That file is too big.')
  const buf = await r.arrayBuffer(), u = new Uint8Array(buf), gz = u[0] === 0x1f && u[1] === 0x8b
  if (/^\s*<(!doctype|html|\?xml)/i.test(new TextDecoder().decode(u.subarray(0, 200)))) throw Error('That link goes to a web page, not a tune.')
  const said = r.headers.get('content-disposition')?.match(/filename="?([^";]+)/)?.[1]
  name = said || name; return new File([buf], gz && !/\.gz$/i.test(name) ? name + '.gz' : name)
}
const nameOf = s => { try { const u = new URL(s), id = u.href.match(/(\d+)\D*$/)?.[1]; return decodeURIComponent(u.hash.slice(1)) || (/\.php$|^\/module\//.test(u.pathname) ? `tune ${id}.mod` : decodeURIComponent(u.pathname.split('/').pop())) || 'tune.mod' } catch { return 'tune.mod' } }
export function webScreen({ playFile, ready }) {
  const live = []
  for (const s of SITES) {
    const box = document.createElement('article'), h = document.createElement('h3'), p = document.createElement('p'), d = document.createElement('div')
    h.textContent = s.name; p.textContent = s.about
    s.links.forEach(([t, f], i) => { const a = link(t, f(''), !i); a.setAttribute('aria-label', `${t}, ${s.name}`); live.push([a, f]); d.append(a) })
    box.append(h, p, d); $('sites').append(box)
  }
  const upd = () => { for (const [a, f] of live) a.href = f($('wq').value.trim()) }
  $('wq').oninput = upd; $('wq').onkeydown = e => { if (e.key === 'Enter') { upd(); live[0][0].click() } }
  let job = 0
  $('wl').oninput = () => {
    const s = $('wl').value.trim(), out = $('wlout'), me = ++job; let to = s && direct(s)
    if (!to && CAN_FETCH && /^https:\/\/[^/]+\/./i.test(s)) to = s
    out.replaceChildren(...(to ? [link('Download this tune', to, !CAN_FETCH)] : s ? ['That is not a link to a tune on either site.'] : []))
    if (!to || !CAN_FETCH) return
    const b = document.createElement('button'), msg = document.createElement('span'); b.textContent = 'Play it now'; b.className = 'now'; msg.className = 'note'
    b.onclick = async () => {
      ready(); b.disabled = true; msg.textContent = 'Fetching...'
      try { const f = await grab(to, nameOf(s)); if (me !== job) return; msg.textContent = ''; if (!await playFile(f)) msg.textContent = 'That file is not a tune I can play.' } catch (e) { if (me === job) msg.textContent = e.message }
      b.disabled = false
    }
    out.prepend(b); out.append(msg)
  }
  upd()
}
