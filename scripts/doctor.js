#!/usr/bin/env node
// Diagnostic d'installation Kali/Linux : vérifie tout ce qui casse le plus
// souvent (Node, dépendances natives, ffmpeg, yt-dlp, réseau WhatsApp, .env).
import { spawn } from 'node:child_process'
import crypto, { randomBytes } from 'node:crypto'
import dns from 'node:dns/promises'
import fs from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import tls from 'node:tls'
import { config } from '../src/config.js'
import { ffmpegAvailable, ffmpegPath } from '../src/services/ffmpeg.js'

const supportsColor = process.stdout.isTTY && !process.env.NO_COLOR
const paint = (code, text) => supportsColor ? `\u001b[${code}m${text}\u001b[0m` : text
const green = text => paint(32, text)
const red = text => paint(31, text)
const yellow = text => paint(33, text)
const dim = text => paint(90, text)
const bold = text => paint(1, text)

const results = []
function report(status, label, detail = '', hint = '') {
  results.push({ status, label })
  const symbol = status === 'ok' ? green('✓') : status === 'warn' ? yellow('!') : red('✗')
  console.log(`${symbol} ${label}${detail ? dim(` — ${detail}`) : ''}`)
  if (hint && status !== 'ok') console.log(`   ${yellow('→')} ${hint}`)
}

function versionAtLeast(current, minimum) {
  const parse = value => String(value).replace(/^v/, '').split('.').map(Number)
  const [a, b] = [parse(current), parse(minimum)]
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const left = a[index] || 0
    const right = b[index] || 0
    if (left !== right) return left > right
  }
  return true
}

function which(command) {
  return new Promise(resolve => {
    const child = spawn('which', [command], { stdio: ['ignore', 'pipe', 'ignore'] })
    let output = ''
    child.stdout.on('data', chunk => { output += chunk })
    child.once('error', () => resolve(''))
    child.once('close', code => resolve(code === 0 ? output.trim() : ''))
  })
}

function reach(host, port, timeout = 6_000) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port: Number(port) })
    const finish = result => {
      socket.destroy()
      resolve(result)
    }
    socket.setTimeout(timeout)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

function tlsHandshake(host, port = 443, timeout = 10_000) {
  return new Promise(resolve => {
    let settled = false
    const finish = result => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(result)
    }
    const socket = tls.connect({ host, port, servername: host, timeout }, () => finish({ ok: true, protocol: socket.getProtocol() }))
    socket.once('timeout', () => finish({ ok: false, error: 'délai dépassé' }))
    socket.once('error', error => finish({ ok: false, error: error.message }))
    socket.once('end', () => finish({ ok: false, error: 'connexion fermée par le serveur' }))
    socket.once('close', () => { if (!socket.encrypted) finish({ ok: false, error: 'connexion fermée avant le handshake TLS' }) })
  })
}

function hasEnvKey(source, key) {
  return new RegExp(`^\\s*${key}\\s*=`, 'm').test(source)
}

console.log(bold(`\nᴄᴜʀsɪㅤ愛 · diagnostic d'installation — ${os.type()} ${os.release()} (${os.arch()})\n`))

// 1. Runtime
const nodeVersion = process.versions.node
report(
  versionAtLeast(nodeVersion, '20.0.0') ? 'ok' : 'fail',
  'Node.js',
  `v${nodeVersion}`,
  'Installe Node.js 20+ : https://nodejs.org ou nvm install --lts'
)
try {
  await import('sharp')
  report('ok', 'Module natif sharp', 'chargé')
} catch (error) {
  report('fail', 'Module natif sharp', error.message, 'npm rebuild sharp (ou réinstalle les dépendances)')
}
try {
  await import('@whiskeysockets/baileys')
  report('ok', 'Bibliothèque WhatsApp (Baileys)', 'chargée')
} catch (error) {
  report('fail', 'Bibliothèque WhatsApp (Baileys)', error.message, 'Lance npm install dans le dossier du bot')
}

// 2. Outils média
const ffmpegOk = await ffmpegAvailable()
report(
  ffmpegOk ? 'ok' : 'warn',
  'FFmpeg',
  ffmpegOk ? ffmpegPath : 'introuvable',
  'sudo apt update && sudo apt install -y ffmpeg (ou définis FFMPEG_PATH dans .env)'
)
if (ffmpegPath && !ffmpegOk) {
  report('warn', 'Binaire ffmpeg déclaré', `${ffmpegPath} inaccessible`, 'npm rebuild ffmpeg-static, ou installe ffmpeg système et définis FFMPEG_PATH')
}

const ytDlpSystem = await which('yt-dlp')
report(
  ytDlpSystem || await fs.access(path.join(config.localDownloaderDir, 'yt-dlp_linux')).then(() => true).catch(() => false) ? 'ok' : 'warn',
  'yt-dlp',
  ytDlpSystem || 'téléchargé automatiquement au premier usage',
  'sudo apt install -y yt-dlp pour éviter le téléchargement automatique'
)
if (ytDlpSystem) process.env.YT_DLP_PATH = process.env.YT_DLP_PATH || ytDlpSystem

// 3. Réseau WhatsApp
const dnsResult = await dns.lookup('web.whatsapp.com', { all: true })
  .then(addresses => ({ ok: true, addresses: addresses.map(item => item.address) }))
  .catch(error => ({ ok: false, error: error.code || error.message }))
report(
  dnsResult.ok ? 'ok' : 'fail',
  'DNS web.whatsapp.com',
  dnsResult.ok ? dnsResult.addresses.join(', ') : dnsResult.error,
  'Kali : vérifie /etc/resolv.conf (nameserver 1.1.1.1) puis sudo systemctl restart NetworkManager'
)
const tcpGoogle = await reach('google.com', 443)
const tcpWhatsapp = await reach('web.whatsapp.com', 443)
report(tcpGoogle ? 'ok' : 'fail', 'Internet (TCP 443 google.com)', tcpGoogle ? 'joignable' : 'injoignable', 'Vérifie ta connexion Wi‑Fi/Ethernet et un éventuel proxy')
report(
  tcpWhatsapp ? 'ok' : 'fail',
  'WhatsApp Web (TCP 443)',
  tcpWhatsapp ? 'joignable' : 'injoignable',
  'Un VPN/proxy ou un réseau d’entreprise peut bloquer web.whatsapp.com'
)
if (tcpWhatsapp) {
  const handshake = await tlsHandshake('web.whatsapp.com')
  const tlsWarn = Boolean(process.env.NODE_EXTRA_CA_CERTS) || Boolean(process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
  report(
    handshake.ok ? 'ok' : (tlsWarn ? 'warn' : 'fail'),
    'TLS vers WhatsApp Web',
    handshake.ok ? handshake.protocol : handshake.error,
    tlsWarn
      ? 'Une surcharge TLS est active dans cet environnement (NODE_EXTRA_CA_CERTS / NODE_TLS_REJECT_UNAUTHORIZED) : bot derrière un proxy d’entreprise.'
      : 'Vérifie la date du système (date) et le paquet ca-certificates : sudo apt install --reinstall ca-certificates'
  )
}
const pingArgs = ['-c', '2', '-W', '3', 'web.whatsapp.com']
const pingOutput = await new Promise(resolve => {
  const child = spawn('ping', pingArgs, { stdio: ['ignore', 'pipe', 'ignore'] })
  let output = ''
  child.stdout.on('data', chunk => { output += chunk })
  child.once('error', () => resolve(''))
  child.once('close', code => resolve(code === 0 ? output : ''))
})
const liveness = pingOutput.split('\n').find(line => /time=/.test(line))
if (liveness) report('ok', 'Latence réseau', liveness.trim())

// 4. Configuration
const envExists = await fs.access(path.resolve('.env')).then(() => true).catch(() => false)
if (!envExists) {
  report('warn', 'Fichier .env', 'absent', 'cp .env.example .env puis renseigne OWNER_NUMBER')
} else {
  const envSource = await fs.readFile(path.resolve('.env'), 'utf8')
  report('ok', 'Fichier .env', 'présent')
  report(
    config.ownerNumber ? 'ok' : 'fail',
    'OWNER_NUMBER',
    config.ownerNumber ? `+${config.ownerNumber.slice(0, 3)}••••${config.ownerNumber.slice(-3)}` : 'vide',
    'Renseigne ton numéro au format international sans + dans .env'
  )
  if (config.dashboardPublic && !config.dashboardToken) {
    report('warn', 'Tableau de bord', 'public sans jeton', 'Définis DASHBOARD_TOKEN (openssl rand -hex 16) ou DASHBOARD_PUBLIC=false')
  } else if (config.dashboardToken) {
    report('ok', 'Tableau de bord', 'protégé par DASHBOARD_TOKEN')
  } else {
    report('ok', 'Tableau de bord', 'accès local uniquement (localhost)')
  }
  for (const key of ['OWNER_NUMBER', 'DASHBOARD_TOKEN']) {
    if (hasEnvKey(envSource, key) && config.dashboardToken && key === 'DASHBOARD_TOKEN' && config.dashboardToken.length < 12) {
      report('warn', 'DASHBOARD_TOKEN', 'moins de 12 caractères', 'Utilise openssl rand -hex 16')
    }
  }
}

// 5. Permissions / données
for (const [label, dir] of [['Dossier de session .auth', config.authDir], ['Dossier de données data/', config.dataDir]]) {
  const exists = await fs.access(dir).then(() => true).catch(() => false)
  if (!exists) {
    report('ok', label, 'sera créé au démarrage')
    continue
  }
  const writable = await fs.access(dir, fs.constants.W_OK).then(() => true).catch(() => false)
  report(
    writable ? 'ok' : 'fail',
    label,
    writable ? 'accessible en écriture' : 'lecture seule',
    `sudo chown -R ${os.userInfo().username}:${os.userInfo().username} ${dir}`
  )
}

// 6. Port du tableau de bord
const portFree = await new Promise(resolve => {
  const server = net.createServer()
  server.once('error', () => resolve(false))
  server.listen(config.port, '0.0.0.0', () => server.close(() => resolve(true)))
})
report(
  portFree ? 'ok' : 'warn',
  `Port ${config.port}`,
  portFree ? 'libre' : 'déjà utilisé',
  `Change PORT dans .env ou libère le port : sudo ss -ltnp | grep ${config.port}`
)

// Conclusion
const failed = results.filter(item => item.status === 'fail').length
const warned = results.filter(item => item.status === 'warn').length
console.log('')
if (failed) {
  console.log(red(bold(`✗ ${failed} problème(s) bloquant(s) — corrige-les avant de démarrer le bot.`)))
} else if (warned) {
  console.log(yellow(bold(`! Installation fonctionnelle, ${warned} recommandation(s) à examiner.`)))
} else {
  console.log(green(bold('✓ Tout est prêt : lance npm start puis ouvre http://localhost:' + config.port)))
}
if (!config.dashboardToken && !envExists) {
  console.log(dim(`\nAstuce jeton de tableau de bord : ${randomBytes(16).toString('hex')}`))
}
console.log(dim(`Empreinte de l'installation : ${crypto.createHash('sha256').update(os.hostname()).digest('hex').slice(0, 12)}\n`))
process.exitCode = failed ? 1 : 0
