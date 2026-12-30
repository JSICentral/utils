import { makeEngine } from './engine.js'
const ready = makeEngine((m, t) => postMessage(m, t || []))
ready.then(() => postMessage({ cmd: 'ready' }), e => postMessage({ cmd: 'dead', why: String(e) }))
onmessage = async e => (await ready)(e.data)
