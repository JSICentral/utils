// The Web screen. The archives open in a new tab. A pasted link can also play here, if this page and the archive both allow it:
// a page on claude.ai may never fetch from other sites, and elsewhere it is up to each archive.
import { isText, oneTune } from './decode.js'
import { modArchive, amp, modland, anthology, aminet, MODS } from './sources.js'
const $ = id => document.getElementById(id), q = encodeURIComponent
export const CAN_FETCH = !window.claude
const SITES = [
  { name: 'The Mod Archive', luck: modArchive, about: 'Mods of every kind, with ratings. Press the green arrow by a tune to download it.', links: [
    ['Search', s => s ? `https://modarchive.org/index.php?request=search&query=${q(s)}&submit=Find&search_type=filename_or_songtitle` : 'https://modarchive.org/index.php?request=view_searchbox'],
    ['Random tune', () => 'https://modarchive.org/index.php?request=view_random'], ['New', () => 'https://modarchive.org/index.php?request=view_actions_uploads']] },
  { name: 'Amiga Music Preservation', luck: amp, about: 'Tunes listed with who made them. Searches need 3 letters or more.', links: [
    ['Search', s => s.length > 2 ? `https://amp.dascene.net/modules?q=${q(s.includes('*') ? s : `*${s}*`)}` : 'https://amp.dascene.net/modules'],
    ['Random tunes', () => 'https://amp.dascene.net/modules'], ['New', () => 'https://amp.dascene.net/whatsnew']] },
  { name: 'Modland', luck: () => modland({ kinds: MODS }), about: 'Plain folders, sorted by format and then by musician. No search here, but great for a rummage.', links: [
    ['ProTracker', () => 'https://modland.com/pub/modules/Protracker/'], ['All formats', () => 'https://modland.com/pub/modules/']] },
  { name: 'Internet Archive', luck: () => anthology(), about: 'Has the Mods Anthology, four CDs of Amiga tunes from 1996, and more. Surprise me picks from the CDs.', links: [
    ['Search', s => 'https://archive.org/search?query=' + q(s ? s + ' (mod OR tracker OR amiga)' : 'amiga mods')], ['Mods Anthology', () => 'https://archive.org/details/cdrom-amiga-mods-anthology-1']] },
  { name: 'scene.org', about: 'The big demo scene archive: party entries, music disks and groups. Many are zips, which the Files screen opens.', links: [
    ['Search', s => s ? 'https://files.scene.org/search/?q=' + q(s) : 'https://files.scene.org/browse/music/'], ['Music', () => 'https://files.scene.org/browse/music/']] },
  { name: 'Aminet', luck: aminet, about: CAN_FETCH ? 'The Amiga software archive, with thousands of mods sorted by style. Download one and drop it here, with no unpacking. Surprise me picks from the 1990s Aminet CDs.' : 'The Amiga software archive, with thousands of mods sorted by style. Download one and drop it here, with no unpacking.', links: [
    ['Search', s => s ? 'https://aminet.net/search?query=' + q(s) : 'https://aminet.net/search'], ['Mods by style', () => 'https://aminet.net/tree?path=mods']] },
  { name: 'ExoticA', about: 'Home of UnExoticA, music from Amiga games and demos. They come as LHA files, which JSIAmp opens.', links: [
    ['Game music', () => 'https://www.exotica.org.uk/wiki/UnExoticA'], ['Modland guide', () => 'https://www.exotica.org.uk/wiki/Modland']] },
  { name: 'modules.pl', about: 'A Polish community site for modules, partly in English.', links: [['Visit', () => 'https://www.modules.pl/']] }
]
export function direct(s) { // a tune's page or player link -> its download link
  let u; try { u = new URL(/^https?:/i.test(s) ? s : 'https://' + s) } catch { return null }
  if (/(^|\.)modarchive\.org$/i.test(u.hostname)) { const id = u.searchParams.get('moduleid') || (/^view_(by_moduleid|player)$/.test(u.searchParams.get('request') || '') && u.searchParams.get('query')) || u.search.match(/^\?(\d+)$/)?.[1]; return /^\d+$/.test(id || '') ? 'https://api.modarchive.org/downloads.php?moduleid=' + id : null }
  if (/^amp\.dascene\.net$/i.test(u.hostname)) { const id = u.pathname.match(/^\/module\/(\d+)/)?.[1]; return id ? 'https://amp.dascene.net/module/' + id : null }
  if (/^archive\.org$/i.test(u.hostname) && /^\/download\/[^/]+\/./.test(u.pathname)) return /\.(iso|zip|rar|7z|tar)\//i.test(u.pathname) ? u.href : u.href.replace('/download/', '/cors/') // the address that other pages may fetch from
  return null
}
const link = (text, href, main) => { const a = document.createElement('a'); a.className = main ? 'go main' : 'go'; a.textContent = text; a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a }
export async function grab(url, name) {
  let r; try { r = await fetch(url) } catch { throw Error('That site does not let other pages fetch its tunes. Download it, then press Play a download.') }
  if (!r.ok) throw Error(`The site answered with error ${r.status}.`)
  if (+r.headers.get('content-length') > 5e7) throw Error('That file is too big.')
  const buf = await r.arrayBuffer(), u = new Uint8Array(buf), gz = u[0] === 0x1f && u[1] === 0x8b
  if (/^\s*<(!doctype|html|\?xml)/i.test(new TextDecoder().decode(u.subarray(0, 200)))) throw Error('That link goes to a web page, not a tune.')
  // The Mod Archive answers a wrong number with a line of text, not an error
  if (isText(u)) throw Error('The site sent a message, not a tune: ' + new TextDecoder().decode(u.subarray(0, 100)).trim())
  let made = false
  if (/^tune \d+\.mod$/.test(name)) { // the address only gave a number: use the title inside the tune
    const at = (o, n) => new TextDecoder('latin1').decode(u.subarray(o, o + n)), clean = s => s.replace(/\0.*/s, '').replace(/[^\p{L}\p{N} ._()'!-]+/gu, ' ').replace(/\s+/g, ' ').trim()
    const [t, ext] = gz ? ['', ''] : at(0, 15) === 'Extended Module' ? [at(17, 20), 'xm'] : at(0, 4) === 'IMPM' ? [at(4, 26), 'it'] : at(44, 4) === 'SCRM' ? [at(0, 28), 's3m'] : /^MMD\d/.test(at(0, 4)) ? ['', 'med'] : [at(0, 20), 'mod']
    if (ext) { name = (clean(t) || name.slice(0, -4)) + '.' + ext; made = true }
    else if (gz && u[3] & 8 && !(u[3] & 4)) { const e = u.indexOf(0, 10), n = e > 10 && e < 200 ? at(10, e - 10).split(/[\\/]/).pop().trim() : ''; if (n) name = n } // squashed files often carry their real name
  }
  const said = r.headers.get('content-disposition')?.match(/filename="?([^";]+)/)?.[1]
  name = said || name; const f = new File([buf], gz && !/\.gz$/i.test(name) ? name + '.gz' : name); f.made = made && !said; return f // made: we made this name up from the title
}
const nameOf = s => { try { const u = new URL(s), id = u.href.match(/(\d+)\D*$/)?.[1]; return decodeURIComponent(u.hash.slice(1)) || (/\.php$|^\/module\//.test(u.pathname) ? `tune ${id}.mod` : decodeURIComponent(u.pathname).split('/').pop()) || 'tune.mod' } catch { return 'tune.mod' } }
export function webScreen({ playFile, ready, canPlay }) {
  const live = []
  for (const s of SITES) {
    const box = document.createElement('article'), h = document.createElement('h3'), p = document.createElement('p'), d = document.createElement('div')
    h.textContent = s.name; p.textContent = s.about
    if (CAN_FETCH && s.luck) {
      const b = document.createElement('button'); b.textContent = 'Surprise me'; b.setAttribute('aria-label', 'Play a random tune from ' + s.name)
      b.onclick = async () => {
        ready(); b.disabled = true; $('webmsg').textContent = 'Finding something...'; let end = 'No luck that time. Try again.'
        for (let k = 0; k < 12; k++) { // some numbers have no tune, and a few tunes are in formats the engine can't play
          try { const at = await s.luck(); if (!at) continue
            const raw = await oneTune(await grab(at.src, at.name))
            if (raw && await canPlay(raw) && await playFile(raw)) { end = ''; break } } catch (e) { if (/does not let|site|fetch/i.test(e.message) && !/message, not a tune|error 404/.test(e.message)) { end = 'Could not reach that site.'; break } }
        }
        $('webmsg').textContent = end; b.disabled = false
      }
      d.append(b)
    }
    s.links.forEach(([t, f], i) => {
      if (CAN_FETCH && t.startsWith('Random')) return
      const a = link(t, f(''), !i); a.setAttribute('aria-label', `${t}, ${s.name}`); live.push([a, f]); i ? d.append(a) : d.prepend(a) })
    box.append(h, p, d); $('sites').append(box)
  }
  const upd = () => { for (const [a, f] of live) a.href = f($('wq').value.trim()) }
  $('wq').oninput = upd; $('wq').onkeydown = e => { if (e.key === 'Enter') { upd(); live[0][0].click() } }
  if (CAN_FETCH) {
    $('wlhint').textContent = "On the site, drag a tune's download button onto this page and it plays. Or right-click it, copy the link and paste it here."
    $('wllab').textContent = 'Link to a tune'; $('bringhint').textContent = 'Already downloaded one? Pick it here, or drag it onto this page.'
  }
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
  return async url => { // a link dropped onto the page
    if (!CAN_FETCH || !/^https:\/\//i.test(url)) return false
    $('wl').value = url; $('wl').oninput(); const b = $('wlout').querySelector('.now'); if (b) await b.onclick(); return !!b
  }
}
