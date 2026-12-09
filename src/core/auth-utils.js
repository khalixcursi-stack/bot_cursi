import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

export function authFingerprint(authDir) {
  return createHash('sha256').update(`auth:${path.resolve(authDir)}`).digest('hex').slice(0, 24)
}

export function authWasRegistered(authDir) {
  return fs.access(path.join(authDir, 'creds.json')).then(() => true).catch(() => false)
}
