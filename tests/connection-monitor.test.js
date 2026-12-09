import test from 'node:test'
import assert from 'node:assert/strict'
import { ConnectionSupervisor } from '../src/core/connection-monitor.js'

const logger = { info() {}, warn() {}, debug() {}, error() {} }

test('les tentatives échouent en délai croissant puis suspendent la boucle', () => {
  let now = 1_000_000
  const supervisor = new ConnectionSupervisor({ logger, clock: () => now })
  const delays = []
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    supervisor.markAttempt()
    now += 1_000
    delays.push(supervisor.nextDelay({ code: 428 }))
  }
  // 5 reconnexions planifiées puis pause au 6e échec.
  assert.equal(delays.length, 6)
  assert.ok(delays.slice(0, 5).every(delay => delay >= 3_000 && delay <= 63_000))
  assert.equal(delays[5], null)
  for (let index = 1; index < 5; index += 1) {
    assert.ok(delays[index] >= delays[index - 1], 'le délai doit augmenter')
  }
  const snapshot = supervisor.snapshot()
  assert.equal(snapshot.paused, true)
  assert.equal(snapshot.status, 'paused')
})

test('restartRequired se reconnecte vite sans consommer de tentative', () => {
  const supervisor = new ConnectionSupervisor({ logger })
  supervisor.markAttempt()
  assert.equal(supervisor.nextDelay({ code: 515, restartRequired: true }), 1_000)
  assert.equal(supervisor.attempt, 1)
  assert.equal(supervisor.paused, false)
})

test('une connexion rétablie remet le compteur à zéro', () => {
  const supervisor = new ConnectionSupervisor({ logger })
  supervisor.markAttempt()
  supervisor.nextDelay({ code: 428 })
  supervisor.markAttempt()
  supervisor.nextDelay({ code: 428 })
  supervisor.open()
  const snapshot = supervisor.snapshot()
  assert.equal(snapshot.attempt, 0)
  assert.equal(snapshot.status, 'connected')
  assert.equal(snapshot.paused, false)
})

test('resume relance après une pause et expose les secondes restantes', () => {
  let now = 5_000
  const supervisor = new ConnectionSupervisor({ logger, clock: () => now })
  for (let index = 0; index < 6; index += 1) {
    supervisor.markAttempt()
    supervisor.nextDelay({ code: 408 })
  }
  supervisor.markAttempt()
  assert.equal(supervisor.nextDelay({ code: 408 }), null)
  supervisor.resume()
  supervisor.markAttempt()
  now += 2_000
  const delay = supervisor.nextDelay({ code: 408 })
  assert.ok(Number.isFinite(delay))
  const snapshot = supervisor.snapshot()
  assert.equal(snapshot.paused, false)
  assert.ok(snapshot.nextRetryInSeconds > 0)
})

test('journalise la dernière erreur sans la laisser grossir', () => {
  const supervisor = new ConnectionSupervisor({ logger })
  const message = supervisor.recordError(`WebSocket Error ${'x'.repeat(500)}`)
  assert.ok(message.length <= 200)
  assert.equal(supervisor.snapshot().lastError.length, 200)
})
