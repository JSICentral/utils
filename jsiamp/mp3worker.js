// Turns a module into an MP3: renders it with the same engine as the player, and encodes as it goes.
import { createEncoder } from './lib/media-encoders.js'
import mp3 from './lib/mp3-wasm.js'

const RATE = 44100
function id3(title) { // a small ID3v2.3 tag, so players show the name
  const frame = (id, s) => { const t = new Uint8Array(13 + s.length * 2), d = new DataView(t.buffer); for (let i = 0; i < 4; i++) t[i] = id.charCodeAt(i); d.setUint32(4, 3 + s.length * 2); t[10] = 1; t[11] = 0xff; t[12] = 0xfe; for (let i = 0; i < s.length; i++) d.setUint16(13 + i * 2, s.charCodeAt(i), true); return t }
  const f = [frame('TIT2', title), frame('TSSE', 'JSIAmp')], n = f[0].length + f[1].length
  return [new Uint8Array([73, 68, 51, 3, 0, 0, n >> 21 & 127, n >> 14 & 127, n >> 7 & 127, n & 127]), ...f]
}
onmessage = async ({ data: { buf, name } }) => {
  try {
    const { makeEngine } = await import('./engine.js' + location.search)
    let got; const run = await makeEngine(m => got = m)
    run({ cmd: 'load', id: 1, buf, rate: RATE })
    if (got.cmd !== 'meta' || !got.dur) throw Error('not a module')
    const dur = got.dur, enc = await createEncoder('audio/mpeg', Uint8Array.from(atob(mp3), c => c.charCodeAt(0)))
    enc.configure({ sampleRate: RATE, channels: 2, bitrate: 192 })
    const parts = id3(got.title || name); let secs = 0, told = 0
    for (;;) {
      run({ cmd: 'render', gen: 0, blocks: 50 })
      if (got.n) { for (const c of [got.l, got.r]) for (let i = 0; i < got.n; i++) c[i] = Math.max(-1, Math.min(1, c[i])); parts.push(enc.encode([got.l.subarray(0, got.n), got.r.subarray(0, got.n)]).slice()) }
      secs += got.n / RATE
      if (Date.now() - told > 200) { told = Date.now(); postMessage({ part: Math.min(.99, secs / dur) }) }
      if (got.end || secs > 3600) break
    }
    parts.push(enc.finalize().slice())
    postMessage({ blob: new Blob(parts, { type: 'audio/mpeg' }), secs })
  } catch (e) { postMessage({ fail: String(e?.message || e) }) }
}
