import test from 'node:test'
import assert from 'node:assert/strict'
import mediaCommands from '../src/commands/media.js'

const tovn = mediaCommands.find(command => command.name === 'tovn')
const sticker = mediaCommands.find(command => command.name === 'sticker')

test('tovn est enregistré avec les alias attendus', () => {
  assert.ok(tovn)
  assert.deepEqual(tovn.aliases, ['vn', 'vocal', 'ptt', 'toptt', 'stickeraudio', 'audiosticker'])
  assert.equal(tovn.category, 'Média')
})

test('tovn refuse un média non audio/vidéo', async () => {
  await assert.rejects(() => tovn.run({
    args: [],
    text: '',
    async downloadMedia() { return { kind: 'image', buffer: Buffer.from('x'), extension: 'png', mime: 'image/png' } }
  }), /Répondez à une vidéo ou un audio/)
})

test('sticker audio refuse une image', async () => {
  await assert.rejects(() => sticker.run({
    args: ['audio'],
    text: 'audio',
    async downloadMedia() { return { kind: 'image', buffer: Buffer.from('x'), extension: 'png', mime: 'image/png' } }
  }), /Répondez à une vidéo ou un audio/)
})
