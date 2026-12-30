// The JSI DJs: a small photo beside the radio, a new one with each tune. Press it for a bigger one.
// To add a photo, put it in dj/ and add a line here: file name, who is in it, then where to centre the small square (left %, top %).
const S = 'Spen', J = 'Jam', B = 'Spen and Jam'
const DJS = [['1.jpg', S, 62, 0], ['2.jpg', J, 50, 30], ['3.jpg', B, 48, 0], ['4.jpg', B, 50, 0], ['5.jpg', J, 0, 0], ['6.jpg', J, 100, 0], ['7.jpg', J, 0, 15], ['8.jpg', J, 0, 5],
  ['9.jpg', J, 0, 15], ['10.jpg', S, 0, 0], ['11.jpg', S, 10, 0], ['12.jpg', S, 58, 0], ['13.jpg', S, 60, 0], ['14.jpg', S, 60, 0]]
const $ = id => document.getElementById(id), src = i => `dj/${DJS[i][0]}?v=${JSIAMP}`
let order = [], now = -1
function next() { // every photo once, shuffled, before any comes round again
  if (!order.length) { order = DJS.map((_, i) => i).sort(() => Math.random() - .5); if (order.length > 1 && order[0] === now) order.push(order.shift()) }
  show(order.shift())
}
function show(i) { now = i; const m = $('djs'); m.src = src(i); m.style.objectPosition = `${DJS[i][2]}% ${DJS[i][3]}%`
  const on = 'On the decks: ' + DJS[i][1]; $('rdjs').textContent = $('djt').textContent = $('dj').title = on; $('djs').alt = $('djl').alt = `${DJS[i][1]} at the decks, in black and white`
  if ($('rdjn')) $('rdjn').textContent = DJS[i][1]
  if ($('djw').open) $('djl').src = src(i)
}
export function decks() {
  const w = $('djw'); $('dj').hidden = false; $('djs').onerror = () => { $('dj').hidden = true }; next()
  $('dj').onclick = () => { $('djl').src = src(now); w.showModal() }
  $('djx').onclick = () => w.close(); $('djn').onclick = next; w.onclick = e => { if (e.target === w) w.close() }
  return { next, who: () => DJS[now][1] }
}
