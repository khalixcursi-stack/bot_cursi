import { Writable } from 'node:stream'
import pino from 'pino'
import { pushLogEntry, setLogBufferCapacity } from './log-buffer.js'

// pino : 10=trace, 20=debug, 30=info, 40=warn, 50=error, 60=fatal.
const LEVEL_NAMES = ['trace', 'trace', 'débogage', 'info', 'avertissement', 'erreur', 'fatal']
const SUPPRESSED_FIELDS = new Set([
  'level', 'time', 'msg', 'service', 'hostname', 'pid', 'err', 'error',
  'stack', 'component', 'instance', 'id'
])
const SECRET_PATTERN = /(api[-_]?key|token|secret|password|passwd|database[-_]?url|postgres(?:ql)?:\/\/|authorization|credential)/i

const consoleLevel = level => {
  if (level >= 50) return console.error
  if (level >= 40) return console.warn
  if (level <= 20) return console.debug
  return console.log
}

let stdoutTarget = 'text'
let sequence = 0

export function setLogOutput({ format } = {}) {
  if (format === 'json' || format === 'text') stdoutTarget = format
}

export function describeError(value = '') {
  const text = String(value).replace(/\s+/g, ' ').trim()
  return text.length > 180 ? `${text.slice(0, 177)}…` : text
}

// Résume les champs utiles d’un événement pino sans jamais exposer les secrets
// ni les piles d’appels complètes (la cause de la tempête de logs d’origine).
export function summarizeLog(record = {}) {
  const details = {}
  for (const [key, value] of Object.entries(record)) {
    if (SUPPRESSED_FIELDS.has(key) || value === undefined || value === null) continue
    if (typeof value === 'object') continue
    const text = SECRET_PATTERN.test(key) ? '[SECRET]' : String(value)
    details[key] = text.length > 120 ? `${text.slice(0, 117)}…` : text
  }
  const error = record.err || record.error
  const errorText = typeof error === 'object' && error
    ? describeError(error.message || error.type || '')
    : (error ? describeError(error) : '')
  const message = typeof record.msg === 'string' ? record.msg : ''
  return {
    level: Number(record.level) || 30,
    time: Number(record.time) || Date.now(),
    message: describeError(message || (error ? 'Erreur non détaillée' : '')),
    error: errorText,
    component: typeof record.component === 'string' ? record.component : '',
    instance: typeof record.instance === 'string' ? record.instance : '',
    details
  }
}

export function formatConsoleLine(entry, { color = false } = {}) {
  const stamp = new Date(entry.time).toLocaleTimeString('fr-FR', { hour12: false })
  const label = (LEVEL_NAMES[Math.floor(entry.level / 10)] || 'info').toUpperCase().padEnd(14)
  const scope = entry.component ? `[${entry.component}] ` : ''
  const suffix = entry.error ? ` — ${entry.error}` : ''
  const line = `${stamp} ${label} ${scope}${entry.message}${suffix}`
  if (!color) return line
  const code = entry.level >= 50 ? 31 : entry.level >= 40 ? 33 : entry.level <= 20 ? 35 : 36
  return `\u001b[90m${stamp}\u001b[0m \u001b[${code}m${label}\u001b[0m ${scope}${entry.message}${suffix}`
}

class JournalStream extends Writable {
  write(chunk, encoding, callback) {
    const done = typeof encoding === 'function' ? encoding : callback
    const text = String(chunk).trim()
    if (text) for (const line of text.split('\n')) this.emitLine(line)
    if (typeof done === 'function') done()
    return true
  }

  emitLine(line) {
    let record
    try {
      record = JSON.parse(line)
    } catch {
      record = { level: 30, msg: line }
    }
    if (Number(record.level) < stream.level) return
    const entry = summarizeLog(record)
    entry.id = pushLogEntry(entry)
    sequence += 1
    // Mode texte : une ligne lisible par événement, colorée si le terminal le permet.
    // Mode json : une ligne JSON pour les collecteurs (journald, ELK…).
    if (stdoutTarget === 'json') {
      process.stdout.write(`${JSON.stringify(record)}\n`)
    } else {
      consoleLevel(entry.level)(formatConsoleLine(entry, { color: process.stdout.isTTY }))
    }
  }
}

const stream = new JournalStream()

export function createLogger(level = 'info', { component = '', instance = '' } = {}) {
  const logger = pino({
    level,
    base: { service: 'nova-md' },
    timestamp: pino.stdTimeFunctions.epochTime,
    redact: {
      paths: ['*.apiKey', '*.databaseUrl', '*.storageEncryptionKey', 'config.ai.apiKey', 'req.headers.authorization'],
      censor: '[SECRET]'
    }
  }, stream)
  setLogLevel(level)
  const scope = { component, instance }
  return logger.child(scope)
}

export function setLogLevel(level) {
  if (['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'].includes(level)) stream.level = level
}

export function getLogSequence() {
  return sequence
}

setLogBufferCapacity(Number(process.env.LOG_BUFFER_ENTRIES) || 400)
