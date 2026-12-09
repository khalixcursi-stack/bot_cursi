// Suivi de la connexion WhatsApp et anti-tempête de reconnexions.
// Baileys peut boucler très vite sur une erreur DNS/TLS; sans garde-fou chaque
// tentative imprime une pile d’appels complète (ce qui a saturé le terminal Kali).
const MAX_ATTEMPTS = 6
const BASE_DELAY_MS = 3_000
const MAX_DELAY_MS = 60_000

export class ConnectionSupervisor {
  constructor({ logger, clock = () => Date.now() } = {}) {
    this.logger = logger
    this.clock = clock
    this.reset()
  }

  reset() {
    this.status = 'idle'
    this.attempt = 0
    this.connectedSince = 0
    this.lastAttemptAt = 0
    this.lastConnectedAt = 0
    this.lastDisconnectedAt = 0
    this.lastCloseCode = 0
    this.lastError = ''
    this.lastQrAt = 0
    this.lastPairingCodeAt = 0
    this.nextRetryAt = 0
    this.paused = false
    this.user = ''
  }

  open() {
    this.attempt = 0
    this.paused = false
    this.status = 'connected'
    this.lastConnectedAt = this.clock()
    this.connectedSince = this.lastConnectedAt
    this.nextRetryAt = 0
    this.lastError = ''
    return this
  }

  markAttempt() {
    this.attempt += 1
    this.lastAttemptAt = this.clock()
    this.status = 'connecting'
    return this.attempt
  }

  markQr() {
    this.lastQrAt = this.clock()
    this.status = 'pairing'
  }

  markPairingCode() {
    this.lastPairingCodeAt = this.clock()
    this.status = 'pairing'
  }

  recordError(message = '') {
    this.lastError = String(message || '').replace(/\s+/g, ' ').slice(0, 200)
    return this.lastError
  }

  // Retourne un délai en millisecondes, ou null si la boucle doit s'arrêter.
  // Le compteur de tentatives est incrémenté par markAttempt() au démarrage
  // d'une session, pas ici : ainsi « tentative 3/6 » correspond au 3e essai réel.
  nextDelay({ code = 0, restartRequired = false } = {}) {
    this.status = 'disconnected'
    this.connectedSince = 0
    this.lastDisconnectedAt = this.clock()
    this.lastCloseCode = Number(code) || 0
    if (restartRequired) return 1_000

    if (this.attempt >= MAX_ATTEMPTS) {
      this.paused = true
      this.status = 'paused'
      this.nextRetryAt = 0
      return null
    }
    const base = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, this.attempt - 1))
    const jitter = Math.round(base * 0.2 * Math.random())
    const delay = base + jitter
    this.nextRetryAt = this.clock() + delay
    return delay
  }

  resume() {
    this.paused = false
    this.attempt = 0
    this.nextRetryAt = 0
    this.status = 'idle'
  }

  snapshot() {
    const now = this.clock()
    return {
      status: this.status,
      attempt: this.attempt,
      maxAttempts: MAX_ATTEMPTS,
      paused: this.paused,
      user: this.user,
      lastError: this.lastError,
      lastCloseCode: this.lastCloseCode,
      connectedSince: this.connectedSince,
      connectedForSeconds: this.connectedSince ? Math.floor((now - this.connectedSince) / 1000) : 0,
      lastConnectedAt: this.lastConnectedAt,
      lastDisconnectedAt: this.lastDisconnectedAt,
      lastAttemptAt: this.lastAttemptAt,
      nextRetryInSeconds: this.nextRetryAt ? Math.max(0, Math.ceil((this.nextRetryAt - now) / 1000)) : 0,
      lastQrAt: this.lastQrAt,
      lastPairingCodeAt: this.lastPairingCodeAt
    }
  }
}
