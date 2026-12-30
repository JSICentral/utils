// Where JSI Radio and Surprise me find tunes. Each source hands back one random tune: where to fetch it and who it is by.
const pick = a => a[Math.random() * a.length | 0], wait = ms => new Promise(r => setTimeout(r, ms))
export const heard = new Set() // everything already picked, so nothing comes round twice

const byNumber = (site, base, top, page) => async () => { const n = 1 + Math.random() * top | 0; return { key: site + n, src: base + n, name: `tune ${n}.mod`, site, num: n, page: page ? page + n : '' } }
export const modArchive = byNumber('The Mod Archive', 'https://api.modarchive.org/downloads.php?moduleid=', 211000, 'https://modarchive.org/index.php?request=view_by_moduleid&query=')
export const amp = byNumber('Amiga Music Preservation', 'https://amp.dascene.net/module/', 182000)

// Modland is plain folders, format then musician, and lets other pages read them
const ROOT = 'https://modland.com/pub/modules/', seenDirs = new Map()
export const PT = 'Protracker', XM = 'Fasttracker 2', S3M = 'Screamtracker 3', IT = 'Impulsetracker', MED = 'OctaMED MMD1', MED0 = 'OctaMED MMD0'
export const MODS = [PT, PT, PT, XM, XM, S3M, IT]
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
export async function modland({ kinds, who, max = 3e6, min = 2500, fresh }) {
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

/* The Internet Archive also lets other pages read its lists, and even the files inside a CD image */
const IA = 'https://archive.org/download/', lists = new Map(), once = (k, f) => { if (!lists.has(k)) lists.set(k, f().catch(e => { lists.delete(k); throw e })); return lists.get(k) }
const base = p => p.split('/').pop(), above = p => p.split('/').slice(-2, -1)[0] || ''
function choose(list, ok, about) {
  const l = list.filter(f => f.size >= 5000 && f.size <= 3e6 && !heard.has(f.src) && ok(f.path)); if (!l.length) return null
  const f = pick(l); return { key: f.src, src: f.src, name: base(f.path), site: 'Internet Archive', ...about(f.path) }
}
// Mods Anthology, 1996: four CDs put together by Gryzor. Discs 1 to 3 are sorted by musician and group, disc 4 by kind.
const disc = n => once('disc' + n, async () => {
  const r = await fetch(`${IA}cdrom-amiga-mods-anthology-${n}/Music-AmigaModsAnthology-${n}of4-Psychodk.mcsteam.iso/`); if (!r.ok) throw Error('site')
  const out = [], doc = new DOMParser().parseFromString(await r.text(), 'text/html')
  for (const a of doc.querySelectorAll('td a[href*="Modules%2F"]')) {
    const path = a.textContent.trim(), td = a.closest('tr').querySelectorAll('td'); if (TUNE.test(base(path))) out.push({ path, size: +td[td.length - 1].textContent || 0, src: new URL(a.getAttribute('href'), 'https://archive.org/').href })
  }
  return out
})
const cd = 'https://archive.org/details/cdrom-amiga-mods-anthology-'
let spin = 0
export async function anthology(kind) {
  if (kind) return choose(await disc(4), p => p.startsWith('Modules/Misc/' + kind), p => ({ page: cd + 4, party: kind === 'Compos' ? above(p).replace(/_/g, ' ') : '' }))
  const n = spin ||= 1 + Math.random() * 3 | 0; if (Math.random() < .08) spin = 0 // stay on one disc for a while: each has a long list to fetch
  return choose(await disc(n), () => true, p => ({ page: cd + n, by: above(p).replace(/_/g, ' ') }))
}
// Hardcore and gabber tracker files, one folder for each musician. Whole files need the /cors/ address; ones inside a CD image use /download/
export const hardcore = async () => choose(await once('hc', async () => {
  const r = await fetch('https://archive.org/metadata/trackerhcfiles'); if (!r.ok) throw Error('site')
  return ((await r.json()).files || []).filter(f => TUNE.test(base(f.name))).map(f => ({ path: f.name, size: +f.size || 0, src: 'https://archive.org/cors/trackerhcfiles/' + f.name.split('/').map(encodeURIComponent).join('/') }))
}), () => true, p => ({ page: 'https://archive.org/details/trackerhcfiles', by: p.includes('/') ? p.split('/')[0] : '' }))
// Aminet itself doesn't let other pages fetch its files, but the Internet Archive has most of the Aminet Set CDs, 1995 to 2000.
// The mods are on the fourth disc of each, one LHA archive each. (Set 5 is missing that disc, and Set 6 isn't there.)
const SETS = [[1, '(1995)(GTI - Schatztruhe)', '[!][Jan 1995][15122401]'], [2, '(1995)(GTI - Schatztruhe)', '[!][Nov 1995]'], [3, '(1996)(GTI - Schatztruhe)', '[!][July 1996]'], [4, '(1997)(GTI - Schatztruhe)', '[!][Jan 1997]'], [7, '(1998)(GTI - Schatztruhe)', '[!][Oct 1998]'], [8, '(1999)(Schatztruhe)', '[!][July 1999]'], [9, '(2000)(Schatztruhe)', '[!][March 2000]']].sort(() => Math.random() - .5)
const setList = ([n, who, when]) => once('aminet' + n, async () => {
  const r = await fetch(`${IA}aminet-set-${n}/${encodeURIComponent(`Aminet Set ${n} ${who}(Disc 4 of 4)${when}.iso`)}/`, { signal: AbortSignal.timeout(45000) }); if (!r.ok) throw Error('site')
  const out = [], doc = new DOMParser().parseFromString(await r.text(), 'text/html')
  for (const a of doc.querySelectorAll('td a[href]')) {
    const path = a.textContent.trim(); if (!/(^|\/)mods\/.*\.(lha|lzh)$/i.test(path)) continue
    const td = a.closest('tr').querySelectorAll('td'); out.push({ path, size: +td[td.length - 1].textContent || 0, src: new URL(a.getAttribute('href'), 'https://archive.org/').href })
  }
  return out
})
let turn = 0
export async function aminet() { // three tunes from one set, then on to the next, so each long list is only fetched when it's needed
  const s = SETS[Math.floor(turn++ / 3) % SETS.length]
  try { const t = choose(await setList(s), () => true, () => ({ page: 'https://archive.org/details/aminet-set-' + s[0], from: `Aminet Set ${s[0]}, Internet Archive` })); if (t) return t } catch (e) { turn = Math.ceil(turn / 3) * 3; throw e }
  turn = Math.ceil(turn / 3) * 3; return null
}
