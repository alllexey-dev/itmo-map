// The local demo under a prefix, the way a shared domain would serve it: the proxy strips MAP_BASE.
// `make prefix` builds the UI for it. Synthetic data, loopback only.
import { spawn } from 'node:child_process'
import { createServer, request } from 'node:http'

const base = process.env.MAP_BASE ?? '/map/'
const port = Number(process.env.MAP_PORT ?? 8792)
const service = port + 1

const app = spawn('./scripts/local', ['serve', '--demo', '--addr', '127.0.0.1:' + service], {
  stdio: 'inherit',
})
app.on('exit', (code) => process.exit(code ?? 1))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.kill(signal))

// The shared header asks the site itself for the visitor, the menu and its icon.
const user = { isu: 100000, name: 'Анна Смирнова' }
const menu = { success: true, data: { user, services: [{ id: 'map', name: 'Карта', path: base }] } }

createServer((req, res) => {
  const url = req.url ?? '/'
  if (url === base.slice(0, -1)) return res.writeHead(308, { Location: base }).end()
  if (url === '/api/nav')
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(menu))
  const isIcon = url === '/img/icon.webp'
  if (!isIcon && !url.startsWith(base)) return res.writeHead(404).end('Outside ' + base)
  const path = isIcon ? url : url.slice(base.length - 1)
  // Host stays as the browser sent it: the service compares it with Origin.
  const upstream = request(
    { host: '127.0.0.1', port: service, method: req.method, path, headers: req.headers },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers)
      answer.pipe(res)
    }
  )
  upstream.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()))
  req.pipe(upstream)
}).listen(port, '127.0.0.1', () => console.log(`Open http://127.0.0.1:${port}${base}`))
