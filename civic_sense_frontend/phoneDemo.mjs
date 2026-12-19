import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

function wifi() {
  const interfaces = Object.entries(networkInterfaces())
    .filter(([name]) => !/virtual|vethernet|docker|vpn|vmware/i.test(name))
    .sort(([a], [b]) => Number(/wi-fi|wlan/i.test(b)) - Number(/wi-fi|wlan/i.test(a)))
  return interfaces.flatMap(([, list]) => list).find(ip => ip.family === 'IPv4' &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip.address))?.address
}

function setup(vite) {
  const assets = new Map([
    ['/', ['text/html; charset=utf-8', 'demo/phone.html']],
    ['/leaflet.js', ['application/javascript', 'node_modules/leaflet/dist/leaflet.js']],
    ['/leaflet.css', ['text/css', 'node_modules/leaflet/dist/leaflet.css']],
  ])
  let session
  vite.httpServer?.on('close', () => session?.stop())
  vite.middlewares.use('/__phone', (req, res) => {
    res.setHeader('Cache-Control','no-store')
    const finish = (code, body) => { res.statusCode = code; res.end(body) }
    if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
        || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host)
        || req.headers['x-phone-demo'] !== '1'
        || (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host
            && req.headers.origin !== 'https://' + req.headers.host)) return finish(403)
    if (req.method !== 'POST') return finish(405)
    if (req.url !== '/open') {
      if (!session || session.key !== req.headers['x-session']) return finish(410)
      if (req.url === '/close') { session.stop(); return finish(204) }
      if (req.url !== '/receive') return finish(404)
      if (!session.image) return finish(204)
      res.setHeader('Content-Type','image/jpeg')
      res.setHeader('X-Pin',session.pin)
      return finish(200,session.image)
    }
    const ip = wifi()
    if (!ip) return finish(503,'Connect the laptop to Wi-Fi or a hotspot first.')
    session?.stop()
    const secret = randomBytes(24).toString('hex')
    const state = {key:randomBytes(24).toString('hex')}
    session = state
    const server = createServer(async (request, reply) => {
      reply.setHeader('Cache-Control','no-store')
      reply.setHeader('X-Content-Type-Options','nosniff')
      const end = code => { reply.statusCode = code; reply.end() }
      if (request.headers.host !== state.host || session !== state) return end(403)
      const asset = assets.get(request.url)
      if (request.method === 'GET' && asset) {
        reply.setHeader('Content-Type',asset[0])
        try { reply.end(readFileSync(join(vite.config.root,asset[1]))) } catch { end(500) }
        return
      }
      if (request.method !== 'POST' || request.url !== '/send' ||
          request.headers['x-pair'] !== secret || request.headers.origin !== 'http://' + state.host) return end(403)
      if (state.image || state.busy) return end(409)
      const pin = request.headers['x-pin'] || ''
      const [lat, lon] = pin.split(',').map(Number)
      if (!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(pin) || Math.abs(lat)>90 || Math.abs(lon)>180) return end(400)
      const size = Number(request.headers['content-length'])
      if (request.headers['content-type'] !== 'image/jpeg' || !size || size > 6*1024*1024) return end(413)
      state.busy = true
      try {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const image = Buffer.concat(chunks)
        if (image.length !== size || image[0] !== 255 || image[1] !== 216 ||
            image.at(-2) !== 255 || image.at(-1) !== 217) return end(400)
        state.image = image
        state.pin = pin
        end(200)
      } catch { end(400) } finally { state.busy = false }
    })
    server.requestTimeout = 30000
    const timer = setTimeout(() => state.stop(),300000)
    state.stop = () => {
      clearTimeout(timer)
      if (session === state) session = undefined
      server.close()
      server.closeAllConnections()
      state.image = null
    }
    server.on('error', () => {
      state.stop()
      if (!res.writableEnded) finish(503,'Could not start the phone link. Check Wi-Fi and retry.')
    })
    server.listen(0,ip,() => {
      state.host = ip + ':' + server.address().port
      finish(200,JSON.stringify({key:state.key, url:'http://' + state.host + '/#' + secret}))
    })
  })
}

export default {name:'local-phone-demo',configureServer:setup,configurePreviewServer:setup}
