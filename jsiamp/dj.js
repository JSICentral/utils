// The JSI DJs, and Spen's radio logos: a small picture beside the radio, a new one with each tune. Press it for a bigger one, with some DJ banter.
// To add a photo, put it in dj/ and add a line here: file name, who is in it, then where to centre the small square (left %, top %).
// A logo has no name, and a background colour in place of the centre.
const S = 'Spen', J = 'Jam', B = 'Spen and Jam'
const DJS = [['1.jpg', S, 62, 0], ['2.jpg', J, 50, 30], ['3.jpg', B, 48, 0], ['4.jpg', B, 50, 0], ['5.jpg', J, 0, 0], ['6.jpg', J, 100, 0], ['7.jpg', J, 0, 15], ['8.jpg', J, 0, 5],
  ['9.jpg', J, 0, 15], ['10.jpg', S, 0, 0], ['11.jpg', S, 10, 0], ['12.jpg', S, 58, 0], ['13.jpg', S, 60, 0], ['14.jpg', S, 60, 0], ['logo.webp', '', '#000018'], ['logo-moving.webp', '', '#020202']]
const BANTER = ['Big up to everyone inside the place tonight!', 'Make some noise for the sound system!', "Somebody scream if you're feeling the vibe!", "Lock it in, we're taking it straight back to the old school!", 'Pull it up! Rewind, selecta!', "Keep those hands in the air like you just don't care!", "Two turntables and a microphone, let's go!", 'Shout out to the crew in the front row holding it down!', "Don't stop the music, we're going till the lights come up!"]
const $ = id => document.getElementById(id), src = i => `dj/${DJS[i][0]}?v=${JSIAMP}`
let order = [], now = -1, lines = [], changed = null
function banter() { if (!lines.length) lines = BANTER.slice().sort(() => Math.random() - .5); $('djq').textContent = DJS[now][1] ? `"${lines.pop()}"` : "You're tuned in to JSI Radio!" }
function next() { // every photo once, shuffled, before any comes round again
  if (!order.length) { order = DJS.map((_, i) => i).sort(() => Math.random() - .5); if (order.length > 1 && order[0] === now) order.push(order.shift()) }
  show(order.shift())
}
function show(i) {
  now = i; const [, who, x, y] = DJS[i], m = $('djs'), l = $('djl'), on = who ? 'On the decks: ' + who : 'JSI Radio'
  m.src = src(i); m.style.objectPosition = who ? `${x}% ${y}%` : ''; m.style.objectFit = who ? '' : 'contain'; m.style.background = l.style.background = who ? '' : x
  $('rdjs').textContent = $('djt').textContent = $('dj').title = on; m.alt = l.alt = who ? `${who} at the decks, in black and white` : 'The JSI Radio logo in rainbow chrome'
  if ($('djw').open) big(); if (changed) changed()
}
function big() { $('djl').src = src(now); banter() }
export function decks(redraw) {
  const w = $('djw'); $('dj').hidden = false; $('djs').onerror = () => { $('dj').hidden = true }; do next(); while (!DJS[now][1]); changed = redraw // open on a DJ: the logo is already in the big display
  $('dj').onclick = () => { big(); w.showModal() }
  $('djx').onclick = () => w.close(); $('djn').onclick = next; w.onclick = e => { if (e.target === w) w.close() }
  return { next, who: () => DJS[now][1] }
}
