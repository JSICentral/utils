const { makeEngine } = await import('./engine.js' + location.search)
const ready = makeEngine((m, t) => postMessage(m, t || []))
ready.then(() => postMessage({ cmd: 'ready' }), e => postMessage({ cmd: 'dead', why: String(e) }))
onmessage = async e => (await ready)(e.data)
