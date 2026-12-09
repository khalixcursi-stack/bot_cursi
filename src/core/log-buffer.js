// Tampon circulaire en mémoire : le tableau de bord peut relire les derniers
// événements sans relire les fichiers journaux.
const DEFAULT_CAPACITY = 400
const buffer = []
let capacity = DEFAULT_CAPACITY
let sequence = 0

export function setLogBufferCapacity(value) {
  const next = Number.parseInt(value, 10)
  if (Number.isFinite(next) && next >= 50 && next <= 5000) capacity = next
  while (buffer.length > capacity) buffer.shift()
}

export function pushLogEntry(entry) {
  sequence += 1
  buffer.push({ id: sequence, ...entry })
  while (buffer.length > capacity) buffer.shift()
  return sequence
}

export function getRecentLogs({ limit = 200, level = '' } = {}) {
  const max = Math.min(Math.max(Number.parseInt(limit, 10) || 200, 1), capacity)
  const minimum = Number.parseInt(level, 10)
  const filtered = Number.isFinite(minimum) && minimum > 0
    ? buffer.filter(entry => entry.level >= minimum)
    : buffer
  return filtered.slice(-max)
}

export function getLastLogId() {
  return sequence
}

export function clearLogBuffer() {
  buffer.length = 0
}
