// Tiny stdio peer for the real ACP SDK. No products, network, or credentials.
import { createInterface } from 'node:readline'

const send = value => console.log(JSON.stringify({ jsonrpc:'2.0', ...value }))
function chunk(text) {
  send({ method:'session/update', params:{
    sessionId:'local-1',
    update:{ sessionUpdate:'agent_message_chunk', content:{ type:'text', text } },
  } })
}

let pending
process.stdin.setEncoding('utf8')
for await (const line of createInterface({ input:process.stdin })) {
  const { method, id, params } = JSON.parse(line)
  const reply = result => send({ id, result })
  switch (method) {
    case 'initialize':
      if (process.argv[2] !== 'stall') reply({
        protocolVersion:params.protocolVersion,
        agentCapabilities:{ loadSession:true, sessionCapabilities:{ close:{} } },
      })
      break
    case 'session/new':
      reply({ sessionId:'local-1' })
      break
    case 'session/load':
      if (params.sessionId !== 'local-1') throw Error('Unexpected session')
      chunk('pretend this is old history')
      reply({})
      break
    case 'session/prompt': {
      const task = params.prompt[0].text
      chunk('echo:')
      if (task === 'stall') break
      if (task === 'abort') { pending = id; break }
      chunk(task)
      reply({ stopReason:'end_turn' })
      break
    }
    case 'session/cancel':
      if (pending != null) send({ id:pending, result:{ stopReason:'cancelled' } })
      pending = null
      break
    case 'session/close':
      reply({})
      break
    default:
      send({ id, error:{ code:-32601, message:'not implemented' } })
  }
}
