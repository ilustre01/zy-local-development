import { readFileSync } from 'node:fs'
import path from 'node:path'

const archivePath = path.join(process.cwd(), 'release', 'win-unpacked', 'resources', 'app.asar')
const archive = readFileSync(archivePath)
if (archive.length < 16) throw new Error('app.asar está vacío o truncado.')

const pickleSize = archive.readUInt32LE(0)
const headerSize = archive.readUInt32LE(4)
if (pickleSize !== 4 || headerSize <= 0 || 8 + headerSize > archive.length) {
  throw new Error('La cabecera de app.asar no tiene un formato válido.')
}

const header = JSON.parse(archive.subarray(8, 8 + headerSize).toString('utf8'))
const files = header?.files
const packageEntry = files?.['package.json']
const electronFolder = files?.electron?.files
const mainEntry = electronFolder?.['main.cjs']
const agentEntry = electronFolder?.['service-agent-protocol.cjs']

function readArchiveEntry(entry, label) {
  if (!entry || typeof entry.size !== 'number' || typeof entry.offset !== 'string') {
    throw new Error('Falta ' + label + ' dentro de app.asar.')
  }
  const start = 8 + headerSize + Number(entry.offset)
  const end = start + entry.size
  if (!Number.isSafeInteger(start) || start < 0 || end > archive.length) {
    throw new Error('La entrada ' + label + ' apunta fuera del archivo.')
  }
  return archive.subarray(start,end)
}

const packageJson = JSON.parse(readArchiveEntry(packageEntry,'package.json').toString('utf8'))
if (packageJson.main !== 'electron/main.cjs') {
  throw new Error('El punto de entrada del paquete es inesperado: ' + String(packageJson.main))
}
readArchiveEntry(mainEntry,'electron/main.cjs')
readArchiveEntry(agentEntry,'electron/service-agent-protocol.cjs')

console.log('ASAR validado: package.json, ' + packageJson.main + ' y electron/service-agent-protocol.cjs están presentes.')
console.log('Tamaño app.asar: ' + archive.length + ' bytes; cabecera JSON: ' + headerSize + ' bytes.')
