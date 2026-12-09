import test from 'node:test'
import assert from 'node:assert/strict'
import whatsappCommands from '../src/commands/whatsapp.js'
import { CommandContext } from '../src/core/context.js'

const save = whatsappCommands.find(item => item.name === 'save')
const owner = '242041029122@s.whatsapp.net'

function viewOnceQuote(participant = '') {
  return {
    participant,
    rawMessage: { viewOnceMessageV2: { message: { imageMessage: { viewOnce: true, mimetype: 'image/jpeg' } } } },
    message: { imageMessage: { viewOnce: true, mimetype: 'image/jpeg' } }
  }
}

test('la commande vv est supprimée', () => {
  assert.equal(whatsappCommands.find(item => item.name === 'vv' || item.aliases?.includes('viewonce')), undefined)
})

test('save regroupe la sauvegarde normale et les vues uniques personnelles', async () => {
  const sent = []
  const replies = []
  const ctx = {
    from: owner,
    quoted: viewOnceQuote(),
    ownerJid: () => owner,
    async downloadMedia() { return { kind: 'image', buffer: Buffer.from('image'), mime: 'image/jpeg' } },
    sock: { async sendMessage(jid, content) { sent.push({ jid, content }) } },
    async reply(text) { replies.push(text) }
  }
  await save.run(ctx)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].jid, owner)
  assert.deepEqual(sent[0].content.image, Buffer.from('image'))
  assert.match(sent[0].content.caption, /Vue unique de test/)
  assert.match(replies[0], /sauvegardé/)
})

test('save sauvegarde aussi la vue unique de l’autre numéro dans le test fermé', async () => {
  const sent = []
  const ctx = {
    from: '123@g.us',
    quoted: viewOnceQuote('242999999999@s.whatsapp.net'),
    ownerJid: () => owner,
    async downloadMedia() { return { kind: 'image', buffer: Buffer.from('second-numero'), mime: 'image/jpeg' } },
    sock: { async sendMessage(jid, content) { sent.push({ jid, content }) } },
    async reply() {}
  }
  await save.run(ctx)
  assert.equal(sent[0].jid, owner)
  assert.deepEqual(sent[0].content.image, Buffer.from('second-numero'))
  assert.match(sent[0].content.caption, /Vue unique de test/)
})

test('save préfère le média à la légende quand la vue unique contient du texte', async () => {
  const sent = []
  const ctx = {
    from: owner,
    quoted: {
      participant: owner,
      rawMessage: { viewOnceMessageV2: { message: { imageMessage: { viewOnce: true, mimetype: 'image/jpeg', caption: '.save' } } } },
      message: { imageMessage: { viewOnce: true, mimetype: 'image/jpeg', caption: '.save' } }
    },
    ownerJid: () => owner,
    async downloadMedia() { return { kind: 'image', buffer: Buffer.from('image-with-caption'), mime: 'image/jpeg' } },
    sock: { async sendMessage(jid, content) { sent.push({ jid, content }) } },
    async reply() {}
  }
  await save.run(ctx)
  assert.equal(sent[0].jid, owner)
  assert.deepEqual(sent[0].content.image, Buffer.from('image-with-caption'))
  assert.match(sent[0].content.caption, /Vue unique de test/)
  assert.match(sent[0].content.caption, /\.save/)
})

test('downloadMedia retombe sur le cache quand le stub cité n’a pas d’URL média', async () => {
  const cachedImage = {
    imageMessage: {
      url: 'https://mmg.whatsapp.net/o/example',
      directPath: '/v/t62.7118-24/example',
      mediaKey: Buffer.alloc(32, 1),
      mimetype: 'image/jpeg',
      viewOnce: true
    }
  }
  const quotedRaw = { viewOnceMessageV2: { message: { imageMessage: { viewOnce: true, mimetype: 'image/jpeg' } } } }
  const ctx = new CommandContext({
    sock: { user: { id: '242041029122@s.whatsapp.net' } },
    msg: {
      key: { remoteJid: '123@g.us', fromMe: false, id: 'MSG1' },
      message: {
        extendedTextMessage: {
          text: '.save',
          contextInfo: {
            stanzaId: 'ABC123',
            participant: '242000@s.whatsapp.net',
            quotedMessage: quotedRaw
          }
        }
      }
    },
    config: { ownerNumber: '242041029122' },
    runtime: {},
    store: { isSudo: () => false },
    registry: { commands: new Map(), aliases: new Map() },
    safety: {},
    logger: { warn() {}, info() {}, debug() {}, error() {} },
    getCachedMessage: id => id === 'ABC123' ? { viewOnceMessageV2: { message: cachedImage } } : null
  })

  // Le nœud cité (sans URL) doit être remplacé par le message en cache.
  // L’échec doit venir du téléchargement lui-même, pas du garde-fou URL manquante.
  await assert.rejects(
    () => ctx.downloadMedia(),
    err => {
      assert.doesNotMatch(err.message, /Média introuvable/)
      assert.doesNotMatch(err.message, /No valid media URL or directPath/)
      return true
    }
  )
})

test('downloadMedia explique clairement l’absence d’URL quand le cache est vide', async () => {
  const quotedRaw = { viewOnceMessageV2: { message: { imageMessage: { viewOnce: true, mimetype: 'image/jpeg' } } } }
  const ctx = new CommandContext({
    sock: { user: { id: '242041029122@s.whatsapp.net' } },
    msg: {
      key: { remoteJid: '123@g.us', fromMe: false, id: 'MSG1' },
      message: {
        extendedTextMessage: {
          text: '.save',
          contextInfo: {
            stanzaId: 'ABC123',
            participant: '242000@s.whatsapp.net',
            quotedMessage: quotedRaw
          }
        }
      }
    },
    config: { ownerNumber: '242041029122' },
    runtime: {},
    store: { isSudo: () => false },
    registry: { commands: new Map(), aliases: new Map() },
    safety: {},
    logger: { warn() {}, info() {}, debug() {}, error() {} },
    getCachedMessage: () => null
  })

  await assert.rejects(
    () => ctx.downloadMedia(),
    /Média introuvable dans le message cité/
  )
})
