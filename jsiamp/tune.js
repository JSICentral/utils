// "Hello Workbench": a little four-channel ProTracker module, built from scratch so there is something to play straight away.
export function jsiTune() {
  const P = { C: 856, 'C#': 808, D: 762, 'D#': 720, E: 678, F: 640, 'F#': 604, G: 570, 'G#': 538, A: 508, 'A#': 480, B: 453 }
  const per = n => Math.round(P[n.slice(0, -1).replace('-', '')] / 2 ** (n.slice(-1) - 1))
  const mk = (n, f) => Int8Array.from({ length: n }, (_, i) => Math.max(-127, Math.min(127, f(i, n))))
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 * 2 - 1
  const S = [
    ['jsiamp test tune', mk(32, i => i < 10 ? 70 : -70), 34, 1],
    ['by clawed of jsi', mk(32, i => (i < 16 ? i * 8 - 64 : 192 - i * 8) * 1.3), 60, 1],
    ['', mk(2600, (i, n) => Math.sin(90 * (1 - Math.exp(-i / 700))) * 120 * (1 - i / n)), 60, 0],
    ['now drop in your own', mk(2400, (i, n) => (rnd() * 85 + Math.sin(i / 7) * 40) * (1 - i / n) ** 2), 44, 0],
    ['mods, wavs and mp3s!', mk(700, (i, n) => rnd() * 90 * (1 - i / n) ** 3), 24, 0],
    ['', mk(32, i => i < 16 ? 60 : -60), 22, 1]
  ]
  const chords = [['A-', '037'], ['F-', '047'], ['C-', '047'], ['G-', '047']]
  const lead = ['A-2 . . E-2 . . A-2 . B-2 . C-3 . B-2 . A-2 .', 'C-3 . . A-2 . . F-2 . A-2 . . . G-2 . F-2 .', 'G-2 . . E-2 . . G-2 . C-3 . . . B-2 . C-3 .', 'D-3 . . B-2 . . G-2 . B-2 . D-3 . B-2 . G-2 .']
  const pats = []
  for (let k = 0; k < 4; k++) {
    const b = new Uint8Array(1024), put = (r, c, n, s, fx = 0) => { const p = n ? per(n) : 0, o = r * 16 + c * 4; b[o] = s & 240 | p >> 8; b[o + 1] = p & 255; b[o + 2] = (s & 15) << 4 | fx >> 8; b[o + 3] = fx & 255 }
    for (let r = 0; r < 64; r++) {
      const bar = r >> 4, x = r & 15, [root, arp] = chords[bar]
      if (x % 4 === 0 || x === 14) put(r, 0, root + (x === 14 ? 2 : 1), 2); else if (x % 4 === 2) put(r, 0, root + 2, 2)
      if (k > 0) { if (x % 8 === 0) put(r, 1, 'C-3', 3); else if (x % 8 === 4) put(r, 1, 'C-3', 4); else if (x % 2 === 0) put(r, 1, 'C-3', 5); if (k === 3 && r > 59) put(r, 1, 'C-3', 4) }
      put(r, 2, x % 4 === 0 || x % 4 === 3 ? root + 2 : '', x % 4 === 0 || x % 4 === 3 ? 6 : 0, parseInt(arp, 16))
      if (k > 1) { const n = lead[bar].split(' ')[x]; if (n !== '.') put(r, 3, n, 1, 0); else put(r, 3, '', 0, 0xa01) }
    }
    pats.push(b)
  }
  const order = [0, 1, 2, 3, 1, 2, 3], len = 1084 + 4096 + S.reduce((a, s) => a + s[1].length, 0)
  const o = new Uint8Array(len), w = (p, t) => [...t].forEach((c, i) => o[p + i] = c.charCodeAt(0))
  w(0, 'hello workbench')
  for (let i = 0; i < 31; i++) {
    const p = 20 + i * 30, s = S[i]; o[p + 29] = 1; if (!s) continue
    w(p, s[0]); const n = s[1].length / 2; o[p + 22] = n >> 8; o[p + 23] = n & 255; o[p + 25] = s[2]; if (s[3]) { o[p + 28] = n >> 8; o[p + 29] = n & 255 }
  }
  o[950] = order.length; o[951] = 127; o.set(order, 952); w(1080, 'M.K.')
  let p = 1084; pats.forEach(b => { o.set(b, p); p += 1024 }); S.forEach(s => { o.set(new Uint8Array(s[1].buffer), p); p += s[1].length })
  return o
}
