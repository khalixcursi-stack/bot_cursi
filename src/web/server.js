import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getRecentLogs, getLastLogId } from '../core/log-buffer.js'
import { formatBytes, formatDuration } from '../utils/format.js'
import { jidNumber } from '../utils/jid.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const publicDir = path.join(here, 'public')
const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.css', ['app.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']]
])

function maskNumber(value = '') {
  const text = String(value)
  return text.length > 6 ? `${text.slice(0, 3)}••••${text.slice(-3)}` : text
}

function safeEqual(a = '', b = '') {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  if (left.length !== right.length) return false
  let diff = 0
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index]
  return diff === 0
}

function isLoopback(request) {
  const address = request.socket.remoteAddress || ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function sendJson(response, status, body) {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  })
  response.end(payload)
}

function readBody(request, limit = 4_096) {
  return new Promise((resolve, reject) => {
    let data = ''
    request.on('data', chunk => {
      data += chunk
      if (data.length > limit) {
        reject(new Error('Corps de requête trop volumineux'))
        request.destroy()
      }
    })
    request.on('end', () => resolve(data))
    request.on('error', reject)
  })
}

function collectHealth(snapshot) {
  const { connected, config, registry, socketState, supervisor, metrics } = snapshot
  const memory = process.memoryUsage()
  const load = os.loadavg()
  return {
    name: config.botName,
    version: config.botVersion,
    status: connected ? 'connected' : (socketState.pairingCode || supervisor.status === 'pairing' ? 'pairing' : 'disconnected'),
    storage: config.storageDriver,
    commands: registry.all().length,
    uptime: Math.floor(process.uptime()),
    memory: { rss: formatBytes(memory.rss), heap: formatBytes(memory.heapUsed) },
    load: { one: Number(load[0].toFixed(2)), five: Number(load[1].toFixed(2)), fifteen: Number(load[2].toFixed(2)) }
  }
}

function collectDiagnostics(snapshot) {
  const { config, registry, runtime, safety, socketState, supervisor, metrics, connected, socket } = snapshot
  const memory = process.memoryUsage()
  const cpus = os.cpus()
  return {
    security: {
      publicDashboard: config.dashboardPublic,
      tokenConfigured: Boolean(config.dashboardToken),
      readOnly: config.dashboardReadOnly
    },
    bot: {
      name: config.botName,
      version: config.botVersion,
      node: process.version,
      pid: process.pid,
      platform: `${os.type()} ${os.release()} (${os.arch()})`,
      image: config.runtimeImage,
      startedAt: metrics.startedAt,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryRss: memory.rss,
      memoryHeap: memory.heapUsed,
      cpuCount: cpus.length,
      load: os.loadavg()
    },
    host: {
      hostname: os.hostname(),
      platform: process.platform,
      cpus: cpus.length,
      totalMemory: os.totalmem(),
      freeMemory: os.freemem(),
      uptime: os.uptime()
    },
    whatsapp: {
      connected,
      registered: socketState.registered,
      pairingCode: socketState.pairingCode,
      pairingError: socketState.pairingError,
      qrAvailable: Boolean(socketState.qr),
      qr: socketState.qr ? { at: socketState.qr.at, matrix: socketState.qr.matrix } : null,
      userNumber: socket?.user?.id ? maskNumber(jidNumber(socket.user.id)) : '',
      ...supervisor.snapshot()
    },
    runtime: {
      mode: runtime.mode,
      prefix: runtime.prefix,
      autoRead: runtime.autoRead,
      autoViewStatus: runtime.autoViewStatus,
      antiCall: runtime.antiCall,
      commands: registry.all().length,
      connected: connected ? 1 : 0
    },
    safety: safety.snapshot(),
    dashboard: {
      port: config.port,
      public: config.dashboardPublic,
      readOnly: config.dashboardReadOnly,
      tokenConfigured: Boolean(config.dashboardToken),
      maxOutgoingQueue: config.safety.maxOutgoingQueue
    },
    storage: { driver: config.storageDriver, instance: config.botInstanceId },
    metrics: metrics.snapshot(),
    logLevel: config.logLevel
  }
}

export function startDashboard({ config, logger, snapshot }) {
  const adminToken = config.dashboardToken || ''

  function authorized(request) {
    if (config.dashboardPublic) return true
    if (adminToken) {
      const header = request.headers['x-admin-token'] || ''
      const url = new URL(request.url, 'http://localhost')
      const provided = header || url.searchParams.get('token') || ''
      return safeEqual(provided, adminToken)
    }
    return isLoopback(request)
  }

  async function handle(request, response) {
    const url = new URL(request.url, 'http://localhost')
    const pathname = url.pathname

    if (request.method === 'GET' && STATIC_FILES.has(pathname)) {
      try {
        const [file, type] = STATIC_FILES.get(pathname)
        const content = await fs.readFile(path.join(publicDir, file))
        response.writeHead(200, {
          'content-type': type,
          'cache-control': 'no-cache',
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
          'x-frame-options': 'SAMEORIGIN'
        })
        return response.end(content)
      } catch {
        return sendJson(response, 404, { error: 'Interface introuvable' })
      }
    }

    if (request.method === 'GET' && pathname === '/health') {
      // Liveness : toujours 200 pendant le jumelage, comme avant.
      return sendJson(response, 200, {
        ok: true,
        whatsapp: snapshot().connected ? 'connected' : 'disconnected',
        storage: config.storageDriver
      })
    }

    if (request.method === 'GET' && pathname === '/ready') {
      return sendJson(response, snapshot().connected ? 200 : 503, { ok: snapshot().connected })
    }

    if (request.method === 'GET' && pathname === '/api/health') {
      return sendJson(response, 200, collectHealth(snapshot()))
    }

    if (!authorized(request)) {
      if (pathname.startsWith('/api/')) {
        return sendJson(response, 401, {
          error: 'Authentification requise',
          hint: 'Renseigne DASHBOARD_TOKEN dans .env puis ouvre /?token=… ou utilise l’en-tête X-Admin-Token.'
        })
      }
      return sendJson(response, 401, { error: 'Tableau de bord protégé. Ajoute ?token=VOTRE_DASHBOARD_TOKEN à l’URL.' })
    }

    if (request.method === 'GET' && pathname === '/api/state') {
      const since = url.searchParams.get('since')
      const level = url.searchParams.get('level') || ''
      const limit = url.searchParams.get('limit') || '140'
      const logs = getRecentLogs({ limit, level })
      const lastId = getLastLogId()
      const merged = Number.parseInt(since, 10)
      return sendJson(response, 200, {
        serverTime: Date.now(),
        lastLogId: lastId,
        logs: Number.isFinite(merged) && merged > 0 ? logs.filter(entry => entry.id > merged) : logs,
        diagnostics: (() => {
          try { return collectDiagnostics(snapshot()) }
          catch (error) { logger.warn(`Diagnostic indisponible : ${error?.message || error}`); return null }
        })()
      })
    }

    if (request.method === 'POST' && pathname.startsWith('/api/action/')) {
      const actions = {
        reconnect: () => snapshot().reconnectNow()
      }
      const name = pathname.split('/').pop()
      const action = actions[name]
      if (!action) return sendJson(response, 404, { error: 'Action inconnue' })
      if (config.dashboardReadOnly) {
        return sendJson(response, 403, { error: 'Tableau de bord en lecture seule (DASHBOARD_READ_ONLY=1).' })
      }
      try {
        await readBody(request)
        const result = await action()
        logger.info({ action: name }, `Action du tableau de bord : ${name}`)
        return sendJson(response, 200, { ok: Boolean(result), action: name })
      } catch (error) {
        return sendJson(response, 500, { ok: false, error: error.message })
      }
    }

    if (pathname === '/api/logs.csv') {
      const lines = getRecentLogs({ limit: 1000 })
      const csv = ['id;date;niveau;composant;message;erreur']
        .concat(lines.map(entry => [
          entry.id,
          new Date(entry.time).toISOString(),
          entry.level,
          entry.component,
          entry.message,
          entry.error
        ].map(value => String(value ?? '').replace(/;/g, ',').replace(/[\r\n]+/g, ' ')).join(';')))
        .join('\n')
      response.writeHead(200, {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="cursi-journaux.csv"',
        'x-content-type-options': 'nosniff'
      })
      return response.end(csv)
    }


    return sendJson(response, 404, { error: 'Ressource introuvable' })
  }

  const server = http.createServer((request, response) => {
    handle(request, response).catch(error => {
      logger.warn(`Tableau de bord : requête en échec — ${error?.message || error}`)
      if (!response.headersSent) sendJson(response, 500, { error: 'Erreur interne du serveur de supervision' })
      else response.end()
    })
  })

  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
  })

  const port = config.port
  server.listen(port, '0.0.0.0', () => {
    const mode = config.dashboardPublic ? 'accès libre (DASHBOARD_PUBLIC=1)' : (adminToken ? 'protégé par jeton' : 'accès local uniquement')
    logger.info({ port }, `Tableau de bord prêt sur http://localhost:${port} — ${mode}`)
    if (!config.dashboardPublic && !adminToken) {
      logger.info('Pour accéder au tableau de bord depuis un autre appareil, définis DASHBOARD_TOKEN dans .env.')
    }
  })
  server.on('error', error => {
    logger.error({ err: error, port }, `Impossible de démarrer le tableau de bord sur le port ${port}`)
  })

  return server
}
