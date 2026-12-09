import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import { startDashboard } from '../src/web/server.js'
import { BotMetrics } from '../src/web/metrics.js'
import { ConnectionSupervisor } from '../src/core/connection-monitor.js'
import { createQrMatrix } from '../src/web/qr.js'

const logger = { info() {}, warn() {}, debug() {}, error() {} }

async function launch(overrides = {}) {
  const config = {
    botName: 'ᴄᴜʀsɪㅤ愛',
    botVersion: '0.0.0-test',
    storageDriver: 'local',
    botInstanceId: 'test',
    port: 0,
    dashboardPublic: true,
    safety: { maxOutgoingQueue: 50 },
    dashboardToken: '',
    dashboardReadOnly: false,
    logLevel: 'info',
    ...overrides
  }
  const supervisor = new ConnectionSupervisor({ logger })
  const metrics = new BotMetrics({ botName: config.botName, botVersion: config.botVersion })
  metrics.record('command', { name: 'menu' })
  const socketState = {
    registered: false,
    pairingCode: 'ABCD-1234',
    pairingError: '',
    qr: { at: Date.now(), matrix: createQrMatrix('2@demo') }
  }
  const snapshot = () => ({
    connected: false,
    socketState,
    supervisor,
    runtime: { mode: 'private', prefix: '.', commands: [] },
    metrics,
    safety: { snapshot: () => ({ enabled: true, dailyOutgoing: 0, outgoingPerDay: 300, queueDepth: 0 }) },
    config,
    registry: { all: () => new Array(126).fill({}) },
    socket: null,
    reconnectNow: async () => true
  })
  const server = startDashboard({ config, logger, snapshot })
  await new Promise(resolve => server.listening ? resolve() : server.once('listening', resolve))
  const port = server.address().port
  return { server, port, base: `http://127.0.0.1:${port}` }
}

test('sert le tableau de bord et un état complet sans fuite de secrets', async t => {
  const { server, base } = await launch()
  t.after(() => new Promise(resolve => server.close(resolve)))

  const page = await fetch(`${base}/`)
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /Tableau de bord/)
  assert.match(await (await fetch(`${base}/app.js`)).text(), /renderStatus/)

  const state = await (await fetch(`${base}/api/state`)).json()
  assert.equal(state.diagnostics.whatsapp.pairingCode, 'ABCD-1234')
  assert.equal(state.diagnostics.whatsapp.qr.matrix.size > 0, true)
  assert.equal(state.diagnostics.runtime.commands, 126)
  assert.equal(state.diagnostics.metrics.counters.command, 1)
  assert.equal(state.diagnostics.dashboard.tokenConfigured, false)

  const health = await (await fetch(`${base}/health`)).json()
  assert.equal(health.ok, true)
  assert.equal((await fetch(`${base}/ready`)).status, 503)

  const csv = await (await fetch(`${base}/api/logs.csv`)).text()
  assert.match(csv, /id;date;niveau/)
})

test('protège les commandes du tableau de bord quand le jeton est absent ou erroné', async t => {
  const { server, base } = await launch({ dashboardToken: 'jeton-de-test-123456', dashboardPublic: false, port: 0 })
  t.after(() => new Promise(resolve => server.close(resolve)))

  assert.equal((await fetch(`${base}/api/state`)).status, 401)
  const withHeader = await fetch(`${base}/api/state`, { headers: { 'x-admin-token': 'jeton-de-test-123456' } })
  assert.equal(withHeader.status, 200)
  const withQuery = await fetch(`${base}/api/state?token=jeton-de-test-123456`)
  assert.equal(withQuery.status, 200)
  const retry = await fetch(`${base}/api/action/reconnect`, { method: 'POST', headers: { 'x-admin-token': 'mauvais-jeton' } })
  assert.equal(retry.status, 401)
})

test('les actions renvoient un état clair en lecture seule', async t => {
  const { server, base } = await launch({ dashboardReadOnly: true })
  t.after(() => new Promise(resolve => server.close(resolve)))
  const response = await fetch(`${base}/api/action/reconnect`, { method: 'POST' })
  assert.equal(response.status, 403)
  assert.match((await response.json()).error, /lecture seule/)
})

test('une matrice QR déterministe est générée et redimensionnée avec marge', () => {
  const matrix = createQrMatrix('2@abcdefgh,ijklmnop==')
  assert.ok(matrix.size >= 21)
  assert.equal(matrix.rows.length, matrix.size)
  assert.ok(matrix.rows.every(row => row.length === matrix.size && /^[01]+$/.test(row)))
})
