// The JSI DJs: a small photo beside the radio, a new one with each tune. Press it for a bigger one.
// To add a photo, put it in dj/ and add a line here: file name, then where to centre the small square (left %, top %).
const DJS = [['1.jpg', 62, 0], ['2.jpg', 50, 30]]
const $ = id => document.getElementById(id), src = i => `dj/${DJS[i][0]}?v=${JSIAMP}`
let order = [], now = -1
function next() { // every photo once, shuffled, before any comes round again
  if (!order.length) { order = DJS.map((_, i) => i).sort(() => Math.random() - .5); if (order.length > 1 && order[0] === now) order.push(order.shift()) }
  show(order.shift())
}
function show(i) { now = i; const m = $('djs'); m.src = src(i); m.style.objectPosition = `${DJS[i][1]}% ${DJS[i][2]}%`; if ($('djw').open) $('djl').src = src(i) }
export function decks() {
  const w = $('djw'); $('dj').hidden = false; $('djs').onerror = () => { $('dj').hidden = true }; next()
  $('dj').onclick = () => { $('djl').src = src(now); w.showModal() }
  $('djx').onclick = () => w.close(); $('djn').onclick = next; w.onclick = e => { if (e.target === w) w.close() }
  return next
}
