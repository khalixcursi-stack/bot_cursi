import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import qrcode from 'qrcode-terminal'
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState
} from '@whiskeysockets/baileys'
import { config, validateConfig } from './config.js'
import { createLogger, describeError, setLogLevel, setLogOutput } from './core/logger.js'
import { setLogBufferCapacity } from './core/log-buffer.js'
import { ConnectionSupervisor } from './core/connection-monitor.js'
import { authFingerprint, authWasRegistered } from './core/auth-utils.js'
import { startDashboard } from './web/server.js'
import { BotMetrics } from './web/metrics.js'
import { createQrMatrix } from './web/qr.js'
import { JsonStore, PostgresStore } from './core/store.js'
import { usePostgresAuthState } from './core/postgres-auth.js'
import { CommandRegistry } from './core/registry.js'
import { Dispatcher } from './core/dispatcher.js'
import { SafetyController } from './core/safety.js'
import { buildMenuButtons, buildMenuImageContent, buildMenuText } from './commands/general.js'
import { createDatabasePool } from './services/database.js'
import { sendInteractiveImageCard } from './services/interactive.js'
import {
  configureLinkedBotManager,
  restoreLinkedBots,
  setLinkedBotControlNumber,
  stopLinkedBots
} from './services/linked-bots.js'
import { participantBanJid, splitBannedParticipants } from './services/group-bans.js'
import { jidNumber, normalizeJid, toUserJid } from './utils/jid.js'

const logger = createLogger(config.logLevel, {
  component: config.linkedBotWorker ? `session-${process.env.LINKED_BOT_ID || 'liée'}` : 'bot',
  instance: config.botInstanceId
})
setLogLevel(config.logLevel)
setLogOutput({ format: config.logFormat })
setLogBufferCapacity(config.logBufferEntries)
const supervisor = new ConnectionSupervisor({ logger })
const metrics = new BotMetrics({ botName: config.botName, botVersion: config.botVersion, startedAt: Date.now() })
const databasePool = config.storageDriver === 'postgres'
  ? await createDatabasePool(config, logger)
  : null
const store = await (databasePool
  ? new PostgresStore(databasePool, config.botInstanceId, logger, config.storageEncryptionKey)
  : new JsonStore(path.join(config.dataDir, 'settings.json'), logger)
).load()
const registry = await new CommandRegistry(logger).load(path.join(process.cwd(), 'src', 'commands'))
const runtime = {
  mode: store.getGlobal('mode', config.mode),
  prefix: store.getGlobal('prefix', config.prefix),
  autoRead: store.getGlobal('autoRead', config.autoRead),
  autoViewStatus: store.getGlobal('autoViewStatus', config.autoViewStatus),
  autoLikeStatus: store.getGlobal('autoLikeStatus', config.autoLikeStatus),
  antiCall: store.getGlobal('antiCall', config.antiCall),
  allowPublicMode: store.getGlobal('allowPublicMode', config.safety.allowPublicMode),
  allowGroupAutomation: store.getGlobal('allowGroupAutomation', config.safety.allowGroupAutomation),
  allowStatusAutomation: store.getGlobal('allowStatusAutomation', config.safety.allowStatusAutomation)
}
if (config.closedTestMode) {
  runtime.allowPublicMode = true
  runtime.allowGroupAutomation = true
  runtime.allowStatusAutomation = true
  Object.assign(store.data.global, {
    allowPublicMode: true,
    allowGroupAutomation: true,
    allowStatusAutomation: true
  })
  await store.save()
  logger.warn('Profil de test fermé actif : les fonctions optionnelles peuvent être activées; les quotas anti-rafale restent appliqués.')
}
if (!runtime.allowPublicMode && runtime.mode === 'public') {
  runtime.mode = 'private'
  await store.setGlobal('mode', 'private')
  logger.warn('Mode public désactivé par la politique de sécurité; retour au mode privé')
}
if (!runtime.allowStatusAutomation && (runtime.autoViewStatus || runtime.autoLikeStatus)) {
  runtime.autoViewStatus = false
  runtime.autoLikeStatus = false
  store.data.global.autoViewStatus = false
  store.data.global.autoLikeStatus = false
  await store.save()
  logger.warn('Automatisations de statut désactivées par la politique de sécurité')
}
if (!runtime.allowGroupAutomation) {
  let changed = false
  for (const group of Object.values(store.data.groups)) {
    if (group.automod !== false) { group.automod = false; changed = true }
    if (group.antilink && group.antilink !== 'off') { group.antilink = 'off'; changed = true }
    if (group.welcome) { group.welcome = false; changed = true }
    if (group.goodbye) { group.goodbye = false; changed = true }
  }
  if (changed) await store.save()
}
const safety = new SafetyController({
  ...config.safety,
  allowPublicMode: runtime.allowPublicMode,
  allowGroupAutomation: runtime.allowGroupAutomation,
  allowStatusAutomation: runtime.allowStatusAutomation
}, logger)

for (const warning of validateConfig()) logger.warn(warning)
if (!databasePool) await fs.mkdir(config.authDir, { recursive: true, mode: 0o700 })
logger.info({ storage: config.storageDriver, instance: config.botInstanceId }, 'Stockage du bot initialisé')

let socket = null
let connected = false
let reconnectTimer = null
let shuttingDown = false
const messageCache = new Map()
const groupCache = new Map()
const socketState = {
  registered: false,
  authFingerprint: '',
  pairingCode: '',
  pairingError: '',
  pairingRequested: false,
  pairingInFlight: false,
  pairingTimer: null,
  qr: null
}

// FIFO simple : Map conserve l'ordre d'insertion, inutile de trier à chaque message.
function cacheMessage(msg) {
  if (!msg?.key?.id || !msg.message) return
  messageCache.delete(msg.key.id)
  messageCache.set(msg.key.id, { message: msg.message, timestamp: Date.now() })
  while (messageCache.size > 1500) {
    const oldest = messageCache.keys().next().value
    messageCache.delete(oldest)
  }
}

function disconnectCode(error) {
  return error?.output?.statusCode || error?.data?.statusCode || error?.statusCode || 0
}

// Anti-tempête : un seul redémarrage planifié, un délai exponentiel et une pause
// automatique au lieu d’une boucle infinie. Répartition des messages :
// - silence total pour les erreurs de connexion transitoires (409, 428, 515…) ;
// - une ligne par tentative réelle, pas par reconnexion ;
// - une seule explication détaillée quand l’anti-tempête se met en pause.
const lastFailureReport = { code: 0, at: 0 }

function scheduleReconnect(delay = 5_000, reason = '') {
  if (shuttingDown || reconnectTimer) return
  const wait = Number.isFinite(delay) && delay >= 0 ? delay : 5_000
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    if (shuttingDown) return
    startSocket().catch(error => {
      supervisor.recordError(error?.message || '')
      logger.error({ err: error, component: 'connexion' }, 'Impossible de redémarrer la connexion WhatsApp')
      const next = supervisor.nextDelay({ code: supervisor.lastCloseCode })
      if (next === null) {
        logger.error(
          '⛔ Reconnexions suspendues après plusieurs échecs. ' +
          'Vérifie ta connexion Internet (Kali : ping 8.8.8.8), le DNS, un éventuel proxy/VPN, ' +
          'puis utilise le bouton « Relancer la connexion » du tableau de bord.'
        )
      } else scheduleReconnect(next, 'échec redémarrage')
    })
  }, wait)
  if (reason) logger.debug({ delay: wait, reason }, 'Reconnexion planifiée')
}

function applySupervisorDelay({ code = 0, restartRequired = false, reason = '' } = {}) {
  const delay = supervisor.nextDelay({ code, restartRequired })
  if (delay === null) {
    logger.error(
      '⛔ Connexion WhatsApp : trop d’échecs consécutifs, les tentatives automatiques sont suspendues ' +
      'pour éviter la boucle de reconnexions. Vérifie le réseau et le DNS ' +
      '(Kali : `ping -c 3 web.whatsapp.com`), puis clique sur « Relancer la connexion ».'
    )
    return false
  }
  scheduleReconnect(delay, reason)
  return true
}

async function handleStatus(msg, sock) {
  if (!msg?.message) return
  if (runtime.autoViewStatus && safety.consumeStatusAction()) {
    await sock.readMessages([msg.key]).catch(error => logger.debug({ err: error }, 'Lecture de statut impossible'))
  }
  if (runtime.autoLikeStatus && msg.key.participant && safety.consumeStatusAction()) {
    await sock.sendMessage('status@broadcast', {
      react: { text: config.statusReaction, key: msg.key }
    }, { statusJidList: [msg.key.participant] }).catch(error => logger.debug({ err: error }, 'Réaction au statut impossible'))
  }
}

async function handleParticipants(update, sock) {
  if (!['add', 'remove'].includes(update.action)) return
  const settings = store.getGroup(update.id)
  let participants = update.participants || []

  if (update.action === 'add' && runtime.allowGroupAutomation) {
    const { banned, allowed } = splitBannedParticipants(settings.bannedMembers, participants)
    participants = allowed
    const bannedJids = banned.map(participantBanJid).filter(Boolean)
    if (bannedJids.length) {
      try {
        await sock.groupParticipantsUpdate(update.id, bannedJids, 'remove')
        await sock.sendMessage(update.id, {
          text: `🚫 ${bannedJids.map(jid => `@${jidNumber(jid)}`).join(', ')} ${bannedJids.length > 1 ? 'ont été retirés' : 'a été retiré'} : bannissement persistant.`,
          mentions: bannedJids
        })
        logger.info({ group: update.id, members: bannedJids.map(jidNumber) }, 'Membres bannis retirés après leur arrivée')
      } catch (error) {
        logger.warn({ err: error, group: update.id }, 'Retrait automatique de membres bannis impossible')
      }
    }
  }

  const enabled = update.action === 'add' ? settings.welcome : settings.goodbye
  if (!enabled || !participants.length) return

  const metadata = await sock.groupMetadata(update.id).catch(() => null)
  const groupName = metadata?.subject || 'le groupe'
  const configured = update.action === 'add' ? settings.welcomeMessage : settings.goodbyeMessage
  const fallback = update.action === 'add'
    ? '👋 Bienvenue {user} dans *{group}* !'
    : '👋 Au revoir {user}.'

  for (const participant of participants) {
    const jid = participantBanJid(participant)
    if (!jid) continue
    const text = (configured || fallback)
      .replaceAll('{user}', `@${jidNumber(jid)}`)
      .replaceAll('{group}', groupName)
    await sock.sendMessage(update.id, { text, mentions: [jid] }).catch(error => {
      logger.warn({ err: error, group: update.id }, 'Message d’accueil/de départ impossible')
    })
  }
}

let profilePictureChecked = false
let lastStartupNotificationAt = 0

async function applyConfiguredProfilePicture(sock) {
  if (!config.autoSetProfilePicture || profilePictureChecked) return
  try {
    const source = await fs.readFile(config.profilePicturePath)
    const hash = crypto.createHash('sha256').update(source).digest('hex')
    if (store.getGlobal('profilePictureHash', '') === hash) {
      profilePictureChecked = true
      return
    }
    const { default: sharp } = await import('sharp')
    const image = await sharp(source)
      .rotate()
      .resize(640, 640, { fit: 'cover', position: 'centre' })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer()
    await sock.updateProfilePicture(normalizeJid(sock.user?.id || ''), image)
    await store.setGlobal('profilePictureHash', hash)
    profilePictureChecked = true
    logger.info({ file: path.basename(config.profilePicturePath) }, 'Photo de profil du bot mise à jour')
  } catch (error) {
    if (error.code === 'ENOENT') {
      profilePictureChecked = true
      logger.info({ file: config.profilePicturePath }, 'Photo de profil en attente : fichier non fourni')
    } else {
      logger.warn({ err: error }, 'Impossible de mettre à jour la photo de profil')
    }
  }
}

async function sendFirstConnectionWelcome(sock) {
  if (!config.firstConnectionWelcome) return
  const accountId = normalizeJid(sock.user?.id || '')
  if (!accountId || store.getGlobal('firstWelcomeSentFor', '') === accountId) return

  const recipient = toUserJid(config.ownerNumber) || accountId
  await sock.sendMessage(recipient, {
    text: [
      '🎉 *Félicitations !*',
      '',
      `Vous êtes connecté avec succès à *${config.botName}*.`,
      'La liaison WhatsApp par QR/code de jumelage est terminée.',
      `✅ Session sécurisée dans ${config.storageDriver === 'postgres' ? 'PostgreSQL' : 'le stockage local'}.`,
      `✅ Mode actuel : *${runtime.mode}*.`,
      '',
      `📋 La commande *${runtime.prefix}menu* est lancée automatiquement ci-dessous.`
    ].join('\n')
  })
  const menuContext = {
    sock,
    safety,
    from: recipient,
    isGroup: false,
    msg: undefined,
    config,
    runtime,
    registry,
    logger
  }
  await sendInteractiveImageCard(menuContext, {
    text: buildMenuText(menuContext),
    footer: `${config.botName} • Menu interactif`,
    buttons: buildMenuButtons(menuContext)
  }).catch(async error => {
    logger.warn({ err: error }, 'Menu interactif de première connexion non envoyé')
    await sock.sendMessage(recipient, await buildMenuImageContent(menuContext))
  })
  await store.setGlobal('firstWelcomeSentFor', accountId)
  logger.info({ recipient }, 'Accueil et menu de première connexion envoyés')
}

async function requestPairing(sock, state) {
  if (socketState.pairingRequested || socketState.pairingInFlight) return
  if (state.creds.registered || !config.pairingCode || !config.pairingNumber) return
  socketState.pairingInFlight = true
  socketState.pairingRequested = true
  try {
    const code = await sock.requestPairingCode(config.pairingNumber)
    supervisor.markPairingCode()
    socketState.pairingCode = code
    socketState.pairingError = ''
    metrics.record('pairingCode', { code })
    if (config.linkedBotWorker && process.send) {
      process.send({ type: 'pairing-code', code, id: process.env.LINKED_BOT_ID || '' })
    } else {
      console.log('\n╔══════════════════════════╗')
      console.log(`  CODE DE JUMELAGE : ${code}`)
      console.log('╚══════════════════════════╝\n')
      logger.info(`Code de jumelage : ${code} — à saisir dans WhatsApp > Appareils connectés > Connecter avec un numéro de téléphone. Il reste aussi affiché sur le tableau de bord.`)
    }
  } catch (error) {
    supervisor.recordError(error?.message || '')
    socketState.pairingError = error?.message || 'Code de jumelage impossible'
    metrics.record('pairingError', { message: socketState.pairingError })
    logger.error({ err: error }, 'Impossible de générer le code de jumelage')
    if (config.linkedBotWorker && process.send) process.send({ type: 'pairing-error', error: error.message })
  } finally {
    socketState.pairingInFlight = false
  }
}

// Baileys journalise ses propres erreurs au niveau « info » (« connection errored »).
// On les confine en debug : le résumé lisible est produit par le superviseur.
const summarizeBaileys = args => args
  .map(arg => typeof arg === 'string' ? arg : (arg?.message || arg?.err?.message || ''))
  .filter(Boolean).join(' ').slice(0, 200)
const quietBaileys = {
  level: config.logLevel,
  fatal: (...args) => { const message = summarizeBaileys(args); if (message) logger.fatal({ component: 'baileys' }, message) },
  error: (...args) => { const message = summarizeBaileys(args); if (message) logger.debug({ component: 'baileys' }, message) },
  warn: (...args) => { const message = summarizeBaileys(args); if (message) logger.debug({ component: 'baileys' }, message) },
  info: (...args) => { const message = summarizeBaileys(args); if (message) logger.debug({ component: 'baileys' }, message) },
  debug: () => {},
  trace: () => {},
  child: () => quietBaileys
}

async function startSocket() {
  if (shuttingDown) return null
  const { state, saveCreds } = databasePool
    ? await usePostgresAuthState(databasePool, config.botInstanceId, config.storageEncryptionKey)
    : await useMultiFileAuthState(config.authDir)
  const fingerprint = databasePool ? `postgres:${config.botInstanceId}` : authFingerprint(config.authDir)
  if (socketState.authFingerprint !== fingerprint) {
    socketState.registered = await (databasePool
      ? Promise.resolve(Boolean(state.creds.registered))
      : authWasRegistered(config.authDir))
    socketState.authFingerprint = fingerprint
    socketState.pairingCode = ''
    socketState.pairingError = ''
  }
  socketState.pairingRequested = false

  supervisor.markAttempt()
  supervisor.status = 'connecting'
  metrics.record('connectAttempt', { attempt: supervisor.attempt })

  let version = undefined
  let isLatest = true
  try {
    const latest = await fetchLatestBaileysVersion()
    version = latest.version
    isLatest = latest.isLatest
  } catch (error) {
    supervisor.recordError(error?.message || '')
    logger.warn(`Récupération de la version WhatsApp Web impossible (${describeError(error?.message || error)}). Utilisation de la version embarquée de Baileys.`)
  }
  logger.info(
    { version: version.join('.'), isLatest },
    supervisor.attempt > 1
      ? `Nouvelle tentative de connexion WhatsApp (${supervisor.attempt}/${supervisor.snapshot().maxAttempts})`
      : 'Version WhatsApp Web sélectionnée'
  )

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger)
    },
    logger: quietBaileys,
    browser: Browsers.ubuntu(config.botName),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
    enableAutoSessionRecreation: true,
    enableRecentMessageCache: true,
    connectTimeoutMs: config.connectTimeoutMs,
    keepAliveIntervalMs: config.keepAliveIntervalMs,
    retryRequestDelayMs: 1_000,
    maxMsgRetryCount: 2,
    getMessage: async key => messageCache.get(key.id)?.message,
    cachedGroupMetadata: async jid => groupCache.get(jid)
  })
  safety.protectSocket(sock)
  socket = sock
  const dispatcher = new Dispatcher({
    sock, config, runtime, store, registry, safety, logger,
    getCachedMessage: id => messageCache.get(id)?.message
  })
  dispatcher.setObserver(command => metrics.record('command', command))

  sock.ev.on('creds.update', saveCreds)

  const pairingTimer = (!state.creds.registered && config.pairingCode && config.pairingNumber)
    ? setTimeout(() => requestPairing(sock, state).catch(() => {}), 1_500)
    : null
  socketState.pairingTimer = pairingTimer

  sock.ev.on('connection.update', async update => {
    // Une ancienne session (relance manuelle) ne doit jamais piloter l'état global.
    if (socket !== sock) return
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      supervisor.markQr()
      socketState.qr = {
        at: Date.now(),
        code: qr,
        matrix: createQrMatrix(qr)
      }
      metrics.record('qr')
      if (!state.creds.registered) {
        if (config.pairingCode && config.pairingNumber) requestPairing(sock, state).catch(() => {})
        else if (!config.suppressTerminalQr) qrcode.generate(qr, { small: true })
      }
    }

    if (connection === 'open') {
      connected = true
      if (socketState.pairingTimer) clearTimeout(socketState.pairingTimer)
      socketState.pairingTimer = null
      socketState.pairingCode = ''
      socketState.pairingError = ''
      socketState.registered = true
      const wasRetrying = supervisor.attempt > 1 || supervisor.status === 'disconnected'
      supervisor.open()
      supervisor.user = jidNumber(sock.user?.id || '')
      metrics.record('connected', { attempt: wasRetrying ? supervisor.attempt : 0 })
      if (!config.linkedBotWorker) setLinkedBotControlNumber(jidNumber(sock.user?.id || ''))
      if (config.linkedBotWorker && process.send) {
        process.send({ type: 'connected', id: process.env.LINKED_BOT_ID || '', user: sock.user?.id || '' })
      }
      groupCache.clear()
      logger.info(
        { user: sock.user?.id, commands: registry.all().length, mode: runtime.mode },
        wasRetrying ? `Connexion WhatsApp rétablie (tentative ${supervisor.attempt})` : `${config.botName} connecté`
      )
      await applyConfiguredProfilePicture(sock)
      await sendFirstConnectionWelcome(sock).catch(error => {
        logger.warn({ err: error }, 'Accueil de première connexion non envoyé')
      })
      const owner = toUserJid(config.ownerNumber)
      const notificationDue = Date.now() - lastStartupNotificationAt > 6 * 60 * 60 * 1000
      if (config.startupNotification && owner && notificationDue) {
        await sock.sendMessage(owner, {
          text: [
            `✅ *${config.botName} est connecté*`,
            `Version : ${config.botVersion}`,
            `Commandes : ${registry.all().length}`,
            `Mode : ${runtime.mode}`,
            `Préfixe : ${runtime.prefix}`
          ].join('\n')
        }).then(() => { lastStartupNotificationAt = Date.now() })
          .catch(error => logger.debug({ err: error }, 'Notification de démarrage non envoyée'))
      }
    }

    if (connection === 'close') {
      connected = false
      if (socketState.pairingTimer) clearTimeout(socketState.pairingTimer)
      socketState.pairingTimer = null
      socketState.qr = null
      const code = disconnectCode(lastDisconnect?.error)
      const reason = lastDisconnect?.error?.message || ''
      metrics.record('disconnected', { code })
      if (code === DisconnectReason.loggedOut) {
        supervisor.recordError('Session déconnectée (logged out)')
        supervisor.status = 'logged-out'
        supervisor.connectedSince = 0
        supervisor.lastDisconnectedAt = Date.now()
        socketState.registered = false
        socketState.pairingCode = ''
        if (config.linkedBotWorker && process.send) process.send({ type: 'logged-out', id: process.env.LINKED_BOT_ID || '' })
        const resetHint = databasePool
          ? 'Exécutez CONFIRM_RESET=yes npm run session:reset puis redémarrez le service.'
          : `Supprimez le dossier ${config.authDir} puis reconnectez le compte.`
        logger.error(`Session WhatsApp déconnectée par le téléphone. ${resetHint}`)
        return
      }

      // Un seul message par épisode d’échec : les coupures transitoires très
      // fréquentes (409/428/515) passent en debug pour ne pas saturer le terminal.
      const transient = [DisconnectReason.connectionClosed, DisconnectReason.connectionLost, DisconnectReason.restartRequired, 515].includes(code)
      if (transient) {
        logger.debug({ code, error: reason }, 'Coupure de connexion transitoire')
      } else if (lastFailureReport.code !== code || Date.now() - lastFailureReport.at > 60_000) {
        lastFailureReport.code = code
        lastFailureReport.at = Date.now()
        logger.warn(
          `Connexion WhatsApp interrompue (code ${code || 'inconnu'}) : ${describeError(reason) || 'raison non fournie'}. Reconnexion automatique avec délai croissant.`
        )
      }
      applySupervisorDelay({
        code,
        restartRequired: code === DisconnectReason.restartRequired,
        reason: `code ${code}`
      })
    }
  })

  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages) {
      cacheMessage(msg)
      const incoming = !msg.key?.fromMe && msg.key?.remoteJid !== 'status@broadcast'
      if (incoming) {
        metrics.record('message')
        dispatcher.observe(msg)
      }
      try {
        if (msg.key?.remoteJid === 'status@broadcast') await handleStatus(msg, sock)
        else {
          if (runtime.autoRead && !msg.key?.fromMe) await sock.readMessages([msg.key]).catch(() => {})
          await dispatcher.handle(msg)
        }
      } catch (error) {
        logger.error({ err: error, messageId: msg.key?.id }, 'Erreur de traitement du message')
      }
    }
  })

  sock.ev.on('groups.update', updates => {
    for (const update of updates) {
      if (update.id) groupCache.delete(update.id)
    }
  })

  sock.ev.on('group-participants.update', update => {
    groupCache.delete(update.id)
    handleParticipants(update, sock).catch(error => logger.error({ err: error }, 'Erreur participants'))
  })

  sock.ev.on('call', async calls => {
    if (!runtime.antiCall) return
    for (const call of calls) {
      if (call.status !== 'offer') continue
      await sock.rejectCall(call.id, call.from).catch(error => logger.warn({ err: error }, 'Appel non rejeté'))
    }
  })

  return sock
}

function opsSnapshot() {
  return {
    connected,
    socketState,
    supervisor,
    runtime,
    metrics,
    safety,
    config,
    registry,
    socket,
    shutdown,
    reconnectNow: async () => {
      if (shuttingDown) return false
      if (connected) return false
      supervisor.resume()
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      const previous = socket
      socket = null
      if (previous?.end) await previous.end().catch(() => {})
      logger.info('Relance de la connexion WhatsApp demandée depuis le tableau de bord')
      return startSocket().then(() => true).catch(error => {
        supervisor.recordError(error?.message || '')
        logger.error(`Relance manuelle impossible : ${describeError(error?.message || error)}`)
        applySupervisorDelay({ code: supervisor.lastCloseCode, reason: 'relance manuelle' })
        return false
      })
    }
  }
}

const server = config.linkedBotWorker
  ? null
  : startDashboard({ config, logger, snapshot: opsSnapshot })
if (server && config.quickTunnel) {
  logger.warn(
    'Accès distant rapide : lance « ssh -R 80:localhost:' + config.port + ' nokey@localhost.run » ou un tunnel Cloudflare, ' +
    'puis ouvre l’URL affichée avec ?token=VOTRE_DASHBOARD_TOKEN. Sans jeton, le tableau de bord reste inaccessible à distance.'
  )
}
if (server && !config.linkedBotWorker && !config.dashboardToken && !config.dashboardPublic) {
  logger.info(`Tableau de bord local : http://localhost:${config.port} (ouvre ce lien sur la machine Kali)`)
}

async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  logger.info({ signal }, 'Arrêt propre')
  supervisor.status = 'stopped'
  if (reconnectTimer) clearTimeout(reconnectTimer)
  if (socketState.pairingTimer) clearTimeout(socketState.pairingTimer)
  server?.close()
  if (!config.linkedBotWorker) await stopLinkedBots().catch(() => {})
  await socket?.end?.(new Error(`Arrêt ${signal}`)).catch(() => {})
  await databasePool?.end().catch(() => {})
  process.exit(0)
}

if (config.linkedBotWorker) {
  process.on('message', message => {
    if (message?.type !== 'logout') return
    socket?.logout?.()
      .catch(error => logger.warn({ err: error }, 'Déconnexion de la session liée impossible'))
      .finally(() => shutdown('PARENT_LOGOUT'))
  })
  process.on('disconnect', () => shutdown('PARENT_DISCONNECT'))
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('unhandledRejection', error => logger.error({ err: error }, 'Promesse non gérée'))
process.on('uncaughtException', error => logger.fatal({ err: error }, 'Exception non gérée'))

try {
  await startSocket()
} catch (error) {
  supervisor.recordError(error?.message || '')
  logger.error(`Impossible d’ouvrir la session WhatsApp : ${describeError(error?.message || error)}`)
  applySupervisorDelay({ code: 0, reason: 'échec initial' })
}
if (!config.linkedBotWorker) {
  await configureLinkedBotManager({
    config,
    logger,
    controlNumber: jidNumber(socket?.user?.id || '')
  })
  await restoreLinkedBots()
}
