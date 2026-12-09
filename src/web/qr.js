// Matrice de modules du QR WhatsApp, générée sans dépendance supplémentaire
// (vendor QRCode déjà fourni par qrcode-terminal, qui gère le codage QR complet).
// Le navigateur dessine la grille : pas d’images ANSI, lisible sur Kali comme ailleurs.
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const QRCode = require('qrcode-terminal/vendor/QRCode')

export function createQrMatrix(text, { errorCorrection = 1 } = {}) {
  try {
    const qr = new QRCode(-1, errorCorrection)
    qr.addData(String(text))
    qr.make()
    const size = qr.getModuleCount()
    const rows = []
    for (let row = 0; row < size; row += 1) {
      let line = ''
      for (let col = 0; col < size; col += 1) line += qr.isDark(row, col) ? '1' : '0'
      rows.push(line)
    }
    return { size, rows }
  } catch {
    return null
  }
}
