// JSIAmp module engine: wraps libopenmpt. Runs in a worker (worker.js), or on the page if workers fail.
import libopenmpt from './lib/libopenmpt.js'

export async function makeEngine(post) {
  const L = await libopenmpt()
  let mod = 0, lp = 0, rp = 0, rate = 44100, block = 882, chans = 0, isMod = false

  const cstr = s => { const p = L._malloc(s.length + 1); for (let i = 0; i < s.length; i++) L.HEAPU8[p + i] = s.charCodeAt(i) & 255; L.HEAPU8[p + s.length] = 0; return p }
  const str = p => { if (!p) return ''; const s = L.UTF8ToString(p); L._openmpt_free_string(p); return s }
  const meta = k => { const p = cstr(k), s = str(L._openmpt_module_get_metadata(mod, p)); L._free(p); return s }
  const ctl = (k, v) => { const a = cstr(k), b = cstr(v); L._openmpt_module_ctl_set(mod, a, b); L._free(a); L._free(b) }
  const close = () => { if (mod) { L._openmpt_module_destroy(mod); L._free(lp); L._free(rp); mod = 0 } }

  const named = s => /^\s*<?un(named|titled)>?\s*$/i.test(s) || /[\0-\x1f\x7f-\x9f]/.test(s.trim()) ? '' : s.trim() // no name, or packer rubbish
  const cmds = {
    load({ id, buf, rate: r }) {
      close()
      const u = new Uint8Array(buf), p = L._malloc(u.length)
      L.HEAPU8.set(u, p)
      mod = L._openmpt_module_create_from_memory(p, u.length, 0, 0, 0)
      L._free(p)
      if (!mod) return post({ cmd: 'fail', id })
      rate = r; block = Math.round(rate / 50)
      lp = L._malloc(block * 4); rp = L._malloc(block * 4)
      // Plain unsmoothed mixing, close to the real chip. The full Paula emulation costs 40 times as much and made
      // playback stutter in browsers that run this code slowly, so leave it off.
      ctl('render.resampler.emulate_amiga', '0')
      L._openmpt_module_set_render_param(mod, 3, 1)
      L._openmpt_module_set_repeat_count(mod, 0)
      chans = L._openmpt_module_get_num_channels(mod)
      const type = meta('type'); isMod = type === 'mod'
      const names = (n, f) => Array.from({ length: Math.min(n, 256) }, (_, i) => str(f(mod, i)))
      const smp = names(L._openmpt_module_get_num_samples(mod), L._openmpt_module_get_sample_name)
      const ins = names(L._openmpt_module_get_num_instruments(mod), L._openmpt_module_get_instrument_name)
      post({ cmd: 'meta', id, type, chans, title: named(meta('title')), artist: meta('artist').trim(),
        tracker: meta('tracker'), typeLong: meta('type_long'), message: meta('message_raw'),
        orders: L._openmpt_module_get_num_orders(mod), dur: L._openmpt_module_get_duration_seconds(mod),
        smp: ins.some(s => s.trim()) && !smp.some(s => s.trim()) ? ins : smp })
    },
    probe({ id, buf }) { // could this file be played? Leaves the tune that is playing alone
      const u = new Uint8Array(buf), p = L._malloc(u.length); L.HEAPU8.set(u, p)
      const m = L._openmpt_module_create_from_memory(p, u.length, 0, 0, 0); L._free(p)
      const dur = m ? L._openmpt_module_get_duration_seconds(m) : 0, get = k => { const p = cstr(k), s = str(L._openmpt_module_get_metadata(m, p)); L._free(p); return s.trim() }
      const info = dur > 0 ? { dur, title: named(get('title')), artist: get('artist'), type: get('type') } : null; if (m) L._openmpt_module_destroy(m)
      post({ cmd: 'probed', id, info })
    },
    seek({ t }) { if (mod) L._openmpt_module_set_position_seconds(mod, t) },
    render({ gen, blocks }) {
      if (!mod) return
      const a = new Float32Array(block * blocks), b = new Float32Array(block * blocks), marks = []
      let n = 0, end = false; const t0 = Date.now()
      const from = L._openmpt_module_get_position_seconds(mod)
      for (let i = 0; i < blocks; i++) {
        const got = L._openmpt_module_read_float_stereo(mod, rate, block, lp, rp)
        if (!got) { end = true; break }
        const H = L.HEAPF32
        a.set(H.subarray(lp >> 2, (lp >> 2) + got), n); b.set(H.subarray(rp >> 2, (rp >> 2) + got), n)
        const vu = []
        for (let c = 0; c < Math.min(chans, 32); c++) vu.push(L._openmpt_module_get_current_channel_vu_mono(mod, c))
        marks.push({ t: n / rate, o: L._openmpt_module_get_current_order(mod), p: L._openmpt_module_get_current_pattern(mod), r: L._openmpt_module_get_current_row(mod), vu })
        n += got
      }
      post({ cmd: 'chunk', gen, l: a, r: b, n, from, marks, end, ms: Date.now() - t0 }, [a.buffer, b.buffer])
    },
    pattern({ id, p }) {
      if (!mod) return
      const rows = L._openmpt_module_get_pattern_num_rows(mod, p), out = []
      const f = (r, c, k) => str(L._openmpt_module_format_pattern_row_channel_command(mod, p, r, c, k))
      for (let r = 0; r < rows; r++) {
        const row = []
        for (let c = 0; c < Math.min(chans, 32); c++) {
          let note = f(r, c, 0)
          // ProTracker calls middle C "C-2"; libopenmpt calls it "C-5"
          if (isMod) note = note.replace(/\d$/, d => Math.max(0, d - 3))
          row.push(`${note} ${f(r, c, 1)} ${f(r, c, 3)}${f(r, c, 5)}`)
        }
        out.push(row)
      }
      post({ cmd: 'pattern', id, p, rows: out })
    }
  }
  return m => cmds[m.cmd](m)
}
