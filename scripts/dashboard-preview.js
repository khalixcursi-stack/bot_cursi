#!/usr/bin/env node
// Aperçu local du tableau de bord sans connexion WhatsApp :
//   node scripts/dashboard-preview.js            (scénario « jumelage »)
//   node scripts/dashboard-preview.js --storm    (scénario « réseau instable »)
// Utile pour valider l'interface avant de démarrer le vrai bot.
import { ConnectionSupervisor } from '../src/core/connection-monitor.js'
import { createLogger } from '../src/core/logger.js'
import { BotMetrics } from '../src/web/metrics.js'
import { createQrMatrix } from '../src/web/qr.js'
import { startDashboard } from '../src/web/server.js'
import { CommandRegistry } from '../src/core/registry.js'
import { SafetyController } from '../src/core/safety.js'
import { config as baseConfig } from '../src/config.js'
import path from 'node:path'

const storm = process.argv.includes('--storm')
const port = Number(process.env.PREVIEW_PORT || baseConfig.port)
const logger = createLogger('debug', { component: 'aperçu' })
const registry = await new CommandRegistry(logger).load(path.join(process.cwd(), 'src', 'commands'))
const supervisor = new ConnectionSupervisor({ logger })
const metrics = new BotMetrics({ botName: baseConfig.botName, botVersion: baseConfig.botVersion })
const safety = new SafetyController({ ...baseConfig.safety, enabled: true, allowPublicMode: true, allowGroupAutomation: true, allowStatusAutomation: true }, logger)

const pairingCode = 'K4Q9-TM27'
const qrMatrix = createQrMatrix('2@previewSession,payload,arena-demo')

const socketState = {
  registered: false,
  authFingerprint: 'preview',
  pairingCode: storm ? '' : pairingCode,
  pairingError: storm ? 'Connection Closed (code 428)' : '',
  pairingRequested: true,
  pairingInFlight: false,
  pairingTimer: null,
  qr: storm ? null : { at: Date.now(), code: 'preview', matrix: qrMatrix }
}

const runtime = {
  mode: 'private',
  prefix: '.',
  autoRead: true,
  autoViewStatus: true,
  antiCall: true
}

if (storm) {
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    supervisor.markAttempt()
    logger.warn(`Connexion WhatsApp interrompue (code 428) : Connection Closed. Reconnexion automatique avec délai croissant.`)
    supervisor.recordError('Connection Closed (code 428)')
    supervisor.nextDelay({ code: 428 })
  }
  supervisor.paused = true
  supervisor.status = 'paused'
} else {
  supervisor.status = 'pairing'
  supervisor.attempt = 1
  supervisor.markPairingCode()
  supervisor.user = ''
}

const samples = storm
  ? [
      ['info', 'Tableau de bord prêt sur http://localhost:3000'],
      ['info', 'Nouvelle tentative de connexion WhatsApp (4/8)'],
      ['warn', 'Connexion WhatsApp interrompue (code 428) : Connection Closed. Reconnexion automatique avec délai croissant.'],
      ['info', 'Version WhatsApp Web sélectionnée (2.3000.1043857768)'],
      ['warn', 'Connexion WhatsApp interrompue (code 428) : Connection Closed. Reconnexion automatique avec délai croissant.'],
      ['error', '⛔ Connexion WhatsApp : trop d’échecs consécutifs, les tentatives automatiques sont suspendues pour éviter la boucle de reconnexions. Vérifie le réseau et le DNS (Kali : `ping -c 3 web.whatsapp.com`), puis clique sur « Relancer la connexion ».']
    ]
  : [
      ['info', 'Stockage du bot initialisé (local · default)'],
      ['info', 'Version WhatsApp Web sélectionnée (2.3000.1043857768)'],
      ['info', `Code de jumelage : ${pairingCode} — à saisir dans WhatsApp > Appareils connectés`],
      ['info', '126 commandes chargées, mode private, préfixe .'],
      ['info', 'Serveur de supervision démarré sur http://localhost:3000']
    ]

for (const [level, message] of samples) {
  if (level === 'error') logger.error(message)
  else if (level === 'warn') logger.warn(message)
  else logger.info(message)
}

metrics.record('message')
metrics.record('message')
metrics.record('command', { name: 'menu' })
metrics.record('command', { name: 'ping' })
metrics.record('status')

const previewConfig = {
  ...baseConfig,
  port,
  dashboardPublic: process.env.PREVIEW_PRIVATE ? false : true,
  dashboardToken: '',
  dashboardReadOnly: false
}

const snapshot = () => ({
  connected: false,
  socketState,
  supervisor,
  runtime,
  metrics,
  safety,
  config: previewConfig,
  registry,
  socket: null,
  shutdown: () => {},
  reconnectNow: async () => {
    supervisor.resume()
    supervisor.markAttempt()
    logger.info('Relance manuelle demandée depuis le tableau de bord (aperçu)')
    return true
  }
})

startDashboard({ config: previewConfig, logger, snapshot })
console.log(`\nAperçu du tableau de bord sur http://localhost:${port} — scénario ${storm ? 'réseau instable' : 'jumelage'}\n`)
