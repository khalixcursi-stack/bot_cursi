const state = {
  token: '',
  lastLogId: 0,
  logs: [],
  paused: false,
  level: '',
  lastDiagnostics: null,
  pairingDismissed: false,
  failures: 0,
  timer: null
}

const STATUS_LABELS = {
  connected: 'Connecté à WhatsApp',
  pairing: 'En attente de jumelage',
  connecting: 'Connexion en cours…',
  disconnected: 'Déconnecté',
  paused: 'Reconnexions suspendues',
  'logged-out': 'Session déconnectée',
  stopped: 'Arrêté',
  idle: 'Démarrage…'
}

const HELP_TEXT = {
  connected: 'Le bot reçoit et envoie les messages. Les commandes WhatsApp sont actives.',
  pairing: 'Le bot est prêt : saisis le code de jumelage (ou scanne le QR) dans WhatsApp > Appareils connectés.',
  connecting: 'Le bot ouvre la session WhatsApp Web. Quelques secondes suffisent en général.',
  disconnected: 'La connexion est tombée. Une reconnexion automatique va être tentée avec un délai croissant.',
  paused: 'Trop d’échecs consécutifs : les tentatives automatiques sont stoppées pour éviter la boucle de logs. Vérifie Internet et le DNS, puis clique sur « Relancer la connexion ».',
  'logged-out': 'Le téléphone a déconnecté le bot. Supprime le dossier .auth (ou lance npm run session:reset) puis relance pour un nouveau code.',
  idle: 'Le bot démarre et prépare la session WhatsApp.'
}

const FR_LEVELS = { 20: 'Debug', 30: 'Info', 40: 'Avert.', 50: 'Erreur', 60: 'Fatal' }

const $ = selector => document.querySelector(selector)

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function formatDuration(seconds = 0) {
  const total = Math.max(0, Math.floor(seconds))
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  if (days) return `${days}j ${hours}h`
  if (hours) return `${hours}h ${minutes}min`
  if (minutes) return `${minutes}min ${String(rest).padStart(2, '0')}s`
  return `${rest}s`
}

function formatBytes(bytes = 0) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Mo'
  const units = ['o', 'Ko', 'Mo', 'Go']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`
}

function formatTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString('fr-FR', { hour12: false })
}

function formatDate(timestamp) {
  if (!timestamp) return '—'
  return new Date(timestamp).toLocaleString('fr-FR', { hour12: false })
}

function levelClass(level) {
  if (level >= 50) return 'lv-error'
  if (level >= 40) return 'lv-warn'
  if (level <= 20) return 'lv-debug'
  if (level <= 15) return 'lv-trace'
  return 'lv-info'
}

function tokenFromUrl() {
  const params = new URLSearchParams(window.location.search)
  const token = params.get('token') || ''
  if (token) {
    try { window.localStorage.setItem('cursi-token', token) } catch {}
  }
  return token || (() => { try { return window.localStorage.getItem('cursi-token') || '' } catch { return '' } })()
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) }
  if (state.token) headers['x-admin-token'] = state.token
  const response = await fetch(path, {
    ...options,
    headers,
    cache: 'no-store'
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(payload.error || `Erreur ${response.status}`)
    error.status = response.status
    error.payload = payload
    throw error
  }
  return payload
}

function toast(message) {
  const element = $('#toast')
  element.textContent = message
  element.hidden = false
  clearTimeout(toast.timer)
  toast.timer = setTimeout(() => { element.hidden = true }, 3200)
}

async function copyText(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text)
    toast(successMessage || 'Copié dans le presse-papiers')
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    area.remove()
    toast(successMessage || 'Copié dans le presse-papiers')
  }
}

function setLive(stateName) {
  const dot = $('#live-dot')
  const label = $('#live-label')
  dot.className = `live-dot ${stateName === 'ok' ? 'ok' : stateName === 'warn' ? 'warn' : stateName === 'err' ? 'err' : ''}`
  label.textContent = stateName === 'ok' ? 'Mise à jour en direct' : stateName === 'warn' ? 'Données anciennes' : stateName === 'err' ? 'Hors ligne' : 'Connexion au tableau de bord…'
}

function renderStatus(diagnostics) {
  const wa = diagnostics.whatsapp
  const status = wa.status || 'idle'
  const value = $('#status-title')
  const orb = $('#status-orb')
  value.textContent = STATUS_LABELS[status] || status
  value.dataset.state = status
  orb.dataset.state = status
  $('#status-help').textContent = HELP_TEXT[status] || ''

  $('#connected-for').textContent = wa.connectedForSeconds ? formatDuration(wa.connectedForSeconds) : '—'
  $('#attempt').textContent = wa.attempt ? `${wa.attempt} / ${wa.maxAttempts}` : '—'
  $('#next-retry').textContent = wa.nextRetryInSeconds ? `dans ${wa.nextRetryInSeconds}s` : '—'
  $('#last-code').textContent = wa.lastCloseCode ? String(wa.lastCloseCode) : '—'
  $('#account').textContent = wa.registered ? (wa.userNumber ? `+${wa.userNumber}` : 'compte lié') : 'non jumelé'
  $('#last-incident').textContent = wa.lastError || 'aucun incident'

  const pairing = status === 'pairing' || Boolean(wa.pairingCode)
  renderPairing(wa, pairing)

  if (status === 'connected') setLive('ok')
  else if (status === 'pairing' || status === 'connecting' || status === 'idle') setLive('warn')
  else setLive('err')
}

function renderPairing(wa, visible) {
  const card = $('#pairing-card')
  const shouldShow = visible && !state.pairingDismissed && wa.status !== 'connected'
  card.hidden = !shouldShow

  const codeElement = $('#pairing-code')
  const code = wa.pairingCode || ''
  codeElement.textContent = code
    ? String(code).replace(/(.{4})/g, '$1 ').trim()
    : '— — — — —'
  $('#copy-code').disabled = !code

  $('#pairing-error').hidden = !wa.pairingError
  if (wa.pairingError) $('#pairing-error').textContent = `⚠️ ${wa.pairingError}`

  const qrWrap = $('#pairing-qr-wrap')
  const canvas = $('#pairing-qr')
  const matrix = wa.qr?.matrix
  const qrFresh = wa.qr && Date.now() - wa.qr.at < 55_000
  if (matrix && qrFresh) {
    qrWrap.hidden = false
    drawQr(canvas, matrix)
  } else {
    qrWrap.hidden = true
  }

  $('#pairing-note').textContent = code
    ? 'Ce code change à chaque nouvelle tentative; utilise le plus récent.'
    : 'Génération du code en cours…'
  $('#copy-qr').hidden = qrWrap.hidden
}

function drawQr(canvas, matrix) {
  const context = canvas.getContext('2d')
  const scale = Math.floor(canvas.width / (matrix.size + 8)) || 1
  const margin = (canvas.width - matrix.size * scale) / 2
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#0b1220'
  for (let row = 0; row < matrix.size; row += 1) {
    const line = matrix.rows[row]
    for (let col = 0; col < matrix.size; col += 1) {
      if (line[col] !== '1') continue
      context.fillRect(margin + col * scale, margin + row * scale, scale, scale)
    }
  }
}

function renderKpis(diagnostics) {
  const counters = diagnostics.metrics.counters
  $('#kpi-messages').textContent = counters.message
  $('#kpi-commands').textContent = counters.command
  $('#kpi-errors').textContent = counters.commandError
  const ratio = counters.command ? Math.round((counters.commandError / counters.command) * 100) : 0
  $('#kpi-error-ratio').textContent = counters.command ? `${ratio} % des commandes` : 'aucune erreur'
  $('#kpi-last-command').textContent = diagnostics.metrics.lastCommand
    ? `dernière : ${diagnostics.metrics.lastCommand.name || 'inconnue'}`
    : 'aucune pour l’instant'
  $('#kpi-memory').textContent = formatBytes(diagnostics.bot.memoryRss)
  $('#kpi-load').textContent = `charge ${diagnostics.host.load.map(value => value.toFixed(2)).join(' · ')}`
  $('#kpi-uptime').textContent = formatDuration(diagnostics.bot.uptimeSeconds)
  $('#kpi-storage').textContent = diagnostics.storage.driver === 'postgres' ? `base PostgreSQL · ${diagnostics.storage.instance}` : 'stockage local (data/)'
  $('#kpi-mode').textContent = diagnostics.runtime.mode
  $('#kpi-prefix').textContent = `préfixe « ${diagnostics.runtime.prefix} » · ${diagnostics.runtime.commands} commandes`
}

function renderHeader(diagnostics) {
  $('#bot-name').textContent = diagnostics.bot.name
  $('#bot-version').textContent = `v${diagnostics.bot.version}`
  $('#node-version').textContent = diagnostics.bot.node
  $('#footer-token').textContent = diagnostics.security.tokenConfigured
    ? 'Accès protégé par DASHBOARD_TOKEN.'
    : 'Accès local (localhost). Définis DASHBOARD_TOKEN pour un accès à distance.'
}

function renderLogs(entries) {
  if (!entries.length) return
  const viewport = $('#logs-viewport')
  const empty = $('#logs-empty')
  if (empty) empty.remove()
  const atBottom = viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 40
  for (const entry of entries) {
    if (state.logs.some(item => item.id === entry.id)) continue
    state.logs.push(entry)
    const row = document.createElement('div')
    row.className = `log-row ${levelClass(entry.level)}`
    const details = entry.details && Object.keys(entry.details).length
      ? ` ${Object.entries(entry.details).map(([key, value]) => `${key}=${value}`).join(' ')}`
      : ''
    const scope = entry.component ? `<span class="log-scope">[${escapeHtml(entry.component)}]</span> ` : ''
    row.innerHTML = `<span class="log-time">${formatTime(entry.time)}</span>`
      + `<span class="log-level">${FR_LEVELS[Math.floor(entry.level / 10)] || 'Info'}</span>`
      + `<span class="log-msg">${scope}${escapeHtml(entry.message)}${details ? `<span class="log-extra">${escapeHtml(details)}</span>` : ''}</span>`
    if (entry.error) {
      const extra = document.createElement('span')
      extra.className = 'log-extra'
      extra.innerHTML = `<span class="err">↳ ${escapeHtml(entry.error)}</span>`
      row.appendChild(extra)
    }
    if (entry.level >= 50 && entry.message.startsWith('Code de jumelage')) {
      toast('Nouveau code de jumelage disponible plus bas ⤵')
    }
    viewport.appendChild(row)
    state.lastLogId = Math.max(state.lastLogId, entry.id || 0)
  }
  while (state.logs.length > 400 || viewport.children.length > 400) {
    const removed = state.logs.shift()
    if (removed) viewport.firstElementChild?.remove()
    if (state.logs.length <= 400 && viewport.children.length <= 400) break
  }
  if (atBottom) viewport.scrollTop = viewport.scrollHeight
  $('#logs-footer').textContent = `${state.logs.length} événement${state.logs.length > 1 ? 's' : ''} affiché${state.logs.length > 1 ? 's' : ''} · mise à jour chaque seconde`
}

function renderDiagnosticPanel(diagnostics) {
  const grid = $('#diag-grid')
  const rows = [
    ['Système d’exploitation', `${diagnostics.bot.platform}`, false],
    ['Hôte', diagnostics.host.hostname, false],
    ['Processus', `PID ${diagnostics.bot.pid}`, true],
    ['CPU', `${diagnostics.bot.cpuCount} cœurs`, false],
    ['Mémoire hôte', `${formatBytes(diagnostics.host.freeMemory)} libres / ${formatBytes(diagnostics.host.totalMemory)}`, false],
    ['Tas Node', formatBytes(diagnostics.bot.memoryHeap), false],
    ['Stockage', diagnostics.storage.driver === 'postgres' ? `PostgreSQL · ${diagnostics.storage.instance}` : 'Fichiers locaux', false],
    ['Sécurité', diagnostics.safety.enabled ? 'Garde-fous actifs' : 'Garde-fous désactivés', false],
    ['Quota d’envoi', `${diagnostics.safety.dailyOutgoing}/${diagnostics.safety.outgoingPerDay} aujourd’hui`, false],
    ['File d’envoi', `${diagnostics.safety.queueDepth} message(s) en attente`, false],
    ['Dernière connexion', formatDate(diagnostics.whatsapp.lastConnectedAt), false],
    ['Dernière déconnexion', formatDate(diagnostics.whatsapp.lastDisconnectedAt), false],
    ['Comptes liés', diagnostics.whatsapp.registered ? 'session enregistrée' : 'aucune session', false],
    ['Journal', `${diagnostics.logLevel} · ${diagnostics.security.readOnly ? 'lecture seule' : 'actions autorisées'}`, false]
  ]
  grid.innerHTML = rows.map(([label, value, mono]) => `<div><dt>${escapeHtml(label)}</dt><dd class="${mono ? 'mono' : ''}">${escapeHtml(value)}</dd></div>`).join('')
}

function diagnosticText(diagnostics) {
  const wa = diagnostics.whatsapp
  return [
    `Bot : ${diagnostics.bot.name} v${diagnostics.bot.version} (Node ${diagnostics.bot.node})`,
    `Système : ${diagnostics.bot.platform}`,
    `Hôte : ${diagnostics.host.hostname} · PID ${diagnostics.bot.pid} · uptime ${formatDuration(diagnostics.bot.uptimeSeconds)}`,
    `Mémoire : RSS ${formatBytes(diagnostics.bot.memoryRss)} · heap ${formatBytes(diagnostics.bot.memoryHeap)}`,
    `Charge : ${diagnostics.host.load.map(v => v.toFixed(2)).join(' / ')}`,
    `Stockage : ${diagnostics.storage.driver} (${diagnostics.storage.instance})`,
    `WhatsApp : statut=${wa.status} connecté=${wa.connected} jumelé=${wa.registered} tentatives=${wa.attempt}/${wa.maxAttempts}`,
    `Dernier code de fermeture : ${wa.lastCloseCode || 'aucun'}`,
    `Dernière erreur : ${wa.lastError || 'aucune'}`,
    `Prochaine tentative : ${wa.nextRetryInSeconds ? `dans ${wa.nextRetryInSeconds}s` : 'aucune planifiée'}`,
    `Messages : ${diagnostics.metrics.counters.message} · commandes : ${diagnostics.metrics.counters.command} · erreurs : ${diagnostics.metrics.counters.commandError}`,
    `Mode : ${diagnostics.runtime.mode} · préfixe ${diagnostics.runtime.prefix} · ${diagnostics.runtime.commands} commandes`
  ].join('\n')
}

async function refresh() {
  try {
    const query = new URLSearchParams()
    if (state.lastLogId) query.set('since', String(state.lastLogId))
    if (state.level) query.set('level', state.level)
    query.set('limit', '300')
    const payload = await api(`/api/state?${query.toString()}`)
    state.failures = 0
    $('#offline-banner').hidden = true
    state.lastDiagnostics = payload.diagnostics
    renderHeader(payload.diagnostics)
    renderStatus(payload.diagnostics)
    renderKpis(payload.diagnostics)
    renderDiagnosticPanel(payload.diagnostics)
    if (!state.paused) renderLogs(payload.logs || [])
    if (payload.diagnostics.whatsapp.status === 'connected') setLive('ok')
  } catch (error) {
    state.failures += 1
    if (error.status === 401) {
      setLive('warn')
      $('#status-title').textContent = 'Tableau de bord protégé'
      $('#status-help').textContent = 'Ce serveur attend un jeton d’accès. Ajoute ?token=TOn_TOKEN à l’URL (variable DASHBOARD_TOKEN dans .env).'
      $('#offline-banner').hidden = true
      return
    }
    setLive(state.failures > 2 ? 'err' : 'warn')
    if (state.failures > 2) $('#offline-banner').hidden = false
  }
}

function schedule() {
  clearInterval(state.timer)
  state.timer = setInterval(refresh, 2000)
}

function setupActions() {
  $('#refresh').addEventListener('click', async () => {
    state.lastLogId = 0
    state.logs = []
    $('#logs-viewport').innerHTML = '<p class="logs-empty" id="logs-empty">Chargement…</p>'
    await refresh()
  })

  $('#reconnect').addEventListener('click', async event => {
    const button = event.currentTarget
    button.disabled = true
    button.textContent = 'Reconnexion…'
    try {
      const result = await api('/api/action/reconnect', { method: 'POST' })
      toast(result.ok ? 'Reconnexion WhatsApp lancée' : 'Reconnexion déjà en cours')
    } catch (error) {
      toast(error.message)
    } finally {
      button.disabled = false
      button.textContent = 'Relancer la connexion'
      state.lastLogId = 0
      state.logs = []
      await refresh()
    }
  })

  $('#copy-diagnostic').addEventListener('click', async () => {
    if (!state.lastDiagnostics) return toast('Aucun diagnostic disponible pour l’instant')
    await copyText(diagnosticText(state.lastDiagnostics), 'Diagnostic copié — colle-le où tu veux (WhatsApp, issue GitHub…)')
  })

  $('#copy-code').addEventListener('click', async () => {
    const code = state.lastDiagnostics?.whatsapp?.pairingCode
    if (code) await copyText(code, 'Code de jumelage copié')
  })

  $('#copy-qr').addEventListener('click', async () => {
    const canvas = $('#pairing-qr')
    try {
      const blob = await new Promise(resolve => canvas.toBlob(resolve))
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })])
      toast('QR code copié dans le presse-papiers')
    } catch {
      toast('Ton navigateur ne permet pas la copie d’image; scanne directement le QR affiché.')
    }
  })

  $('#close-pairing').addEventListener('click', () => {
    state.pairingDismissed = true
    $('#pairing-card').hidden = true
  })

  for (const button of document.querySelectorAll('.segmented button')) {
    button.addEventListener('click', async () => {
      document.querySelectorAll('.segmented button').forEach(item => item.classList.toggle('active', item === button))
      state.level = button.dataset.level || ''
      state.lastLogId = 0
      state.logs = []
      $('#logs-viewport').innerHTML = '<p class="logs-empty" id="logs-empty">Chargement…</p>'
      await refresh()
    })
  }

  $('#pause-logs').addEventListener('click', event => {
    state.paused = !state.paused
    event.currentTarget.textContent = state.paused ? '▶ Reprendre' : '⏸ Pause'
    event.currentTarget.setAttribute('aria-pressed', String(state.paused))
    if (!state.paused) refresh()
  })

  $('#download-logs').addEventListener('click', () => {
    window.open(`/api/logs.csv${state.token ? `?token=${encodeURIComponent(state.token)}` : ''}`, '_blank', 'noopener')
  })

  $('#toggle-diag').addEventListener('click', event => {
    const grid = $('#diag-grid')
    const visible = grid.hidden
    grid.hidden = !visible
    event.currentTarget.textContent = visible ? 'Masquer' : 'Afficher'
    event.currentTarget.setAttribute('aria-expanded', String(visible))
  })
}

state.token = tokenFromUrl()
if (state.token) {
  const url = new URL(window.location.href)
  url.searchParams.delete('token')
  window.history.replaceState({}, '', url.toString())
}
setupActions()
refresh()
schedule()
