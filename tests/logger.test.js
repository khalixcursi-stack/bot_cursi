import test from 'node:test'
import assert from 'node:assert/strict'
import { createLogger, describeError, formatConsoleLine, summarizeLog } from '../src/core/logger.js'
import { getRecentLogs, getLastLogId } from '../src/core/log-buffer.js'

test('résume un événement pino sans pile d’appels ni secrets', () => {
  const entry = summarizeLog({
    level: 50,
    time: 1_700_000_000_000,
    msg: 'Connexion échouée',
    component: 'connexion',
    err: { message: 'WebSocket Error (ECONNRESET)', stack: 'at a\nat b' },
    apiKey: 'secret-inline',
    databaseUrl: 'postgres://user:pass@host/db'
  })
  assert.equal(entry.level, 50)
  assert.equal(entry.component, 'connexion')
  assert.equal(entry.error, 'WebSocket Error (ECONNRESET)')
  assert.equal(JSON.stringify(entry).includes('at a'), false)
  assert.equal(JSON.stringify(entry).includes('secret-inline'), false)
  assert.equal(JSON.stringify(entry).includes('postgres://'), false)
})

test('tronque les messages et erreurs démesurés', () => {
  const long = 'x'.repeat(1_000)
  const entry = summarizeLog({ level: 30, msg: long, err: { message: long } })
  assert.ok(entry.message.length <= 180)
  assert.ok(entry.error.length <= 180)
  assert.equal(describeError('a\n\n  b   c'), 'a b c')
})

test('le logger alimente le tampon circulaire interrogé par le tableau de bord', () => {
  const before = getLastLogId()
  const logger = createLogger('info', { component: 'test' })
  logger.info('Premier événement')
  logger.warn({ err: new Error('cassé') }, 'Deuxième événement')
  logger.debug('Événement masqué au niveau info')
  const logs = getRecentLogs({ limit: 10 })
  const added = logs.filter(entry => entry.id > before)
  assert.equal(added.length, 2)
  assert.equal(added[0].message, 'Premier événement')
  assert.equal(added[1].error, 'cassé')
  assert.equal(added[1].component, 'test')
  assert.equal(getLastLogId() > before, true)
})

test('formate une ligne console lisible', () => {
  const line = formatConsoleLine({ level: 40, time: 1_700_000_000_000, component: 'connexion', message: 'Coupure', error: 'code 428' })
  assert.match(line, /AVERTISSEMENT/)
  assert.match(line, /\[connexion\] Coupure — code 428/)
  assert.doesNotMatch(formatConsoleLine({ level: 30, time: 1_700_000_000_000, message: 'ok' }), /\u001b\[/)
})
