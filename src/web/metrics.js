// Compteurs légers pour le tableau de bord. Volontairement sans dépendance et
// sans historique persistant : les compteurs repartent à zéro au redémarrage.
const COUNTERS = ['message', 'command', 'commandError', 'status', 'connected', 'disconnected', 'connectAttempt', 'pairingCode', 'pairingError', 'qr', 'media']
const MAX_EVENTS = 60

export class BotMetrics {
  constructor({ botName = '', botVersion = '', startedAt = Date.now() } = {}) {
    this.botName = botName
    this.botVersion = botVersion
    this.startedAt = startedAt
    this.counters = Object.fromEntries(COUNTERS.map(name => [name, 0]))
    this.events = []
    this.lastCommand = null
  }

  record(name, details = {}) {
    if (name === 'command') {
      this.counters.command += 1
      this.lastCommand = { at: Date.now(), ...details }
      this.pushEvent('command', details)
      return
    }
    if (name === 'commandError') this.counters.commandError += 1
    if (name in this.counters) this.counters[name] += 1
    if (['connected', 'disconnected', 'pairingCode', 'pairingError'].includes(name)) this.pushEvent(name, details)
  }

  pushEvent(type, details = {}) {
    this.events.unshift({ type, at: Date.now(), ...details })
    if (this.events.length > MAX_EVENTS) this.events.length = MAX_EVENTS
  }

  snapshot() {
    return {
      startedAt: this.startedAt,
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      counters: { ...this.counters },
      lastCommand: this.lastCommand,
      events: this.events.slice(0, 25)
    }
  }
}
