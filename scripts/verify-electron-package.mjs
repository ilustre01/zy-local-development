import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const releaseDirectory = path.join(process.cwd(), 'release', 'win-unpacked')
const resourcesDirectory = path.join(releaseDirectory, 'resources')
const archivePath = path.join(resourcesDirectory, 'app.asar')
const standaloneDirectory = path.join(resourcesDirectory, 'app')
const serverFile = path.join(standaloneDirectory, 'server.js')
const nextPackagePath = path.join(standaloneDirectory, 'node_modules', 'next', 'package.json')

for (const [label, target] of [
  ['app.asar', archivePath],
  ['servidor Next.js standalone', serverFile],
  ['package.json de Next.js dentro de resources/app/node_modules', nextPackagePath],
]) {
  if (!existsSync(target)) {
    throw new Error('Falta ' + label + ': ' + target + '. El instalador no se debe publicar.')
  }
}

const archive = readFileSync(archivePath)
if (archive.length < 16) throw new Error('app.asar está vacío o truncado.')

const sizePickleLength = archive.readUInt32LE(0)
const headerPickleSize = archive.readUInt32LE(4)
if (
  sizePickleLength !== 4 ||
  headerPickleSize < 8 ||
  8 + headerPickleSize > archive.length
) {
  throw new Error('La cabecera Pickle de app.asar no tiene un formato válido.')
}

// ASAR stores the JSON header in a second Pickle: an 8-byte Pickle prefix
// (payload size + string length) precedes the JSON, so it starts at byte 16.
const headerPayloadSize = archive.readUInt32LE(8)
const jsonLength = archive.readUInt32LE(12)
const jsonStart = 16
const jsonEnd = jsonStart + jsonLength
if (
  headerPayloadSize !== headerPickleSize - 4 ||
  jsonLength <= 0 ||
  jsonEnd > 8 + headerPickleSize
) {
  throw new Error('Las longitudes de la cabecera ASAR no son coherentes.')
}
const header = JSON.parse(archive.subarray(jsonStart, jsonEnd).toString('utf8'))
const dataStart = 8 + headerPickleSize
const files = header?.files
const packageEntry = files?.['package.json']
const electronFolder = files?.electron?.files
const mainEntry = electronFolder?.['main.cjs']
const agentEntry = electronFolder?.['service-agent-protocol.cjs']

function readArchiveEntry(entry, label) {
  if (!entry || typeof entry.size !== 'number' || typeof entry.offset !== 'string') {
    throw new Error('Falta ' + label + ' dentro de app.asar.')
  }
  const start = dataStart + Number(entry.offset)
  const end = start + entry.size
  if (!Number.isSafeInteger(start) || start < 0 || end > archive.length) {
    throw new Error('La entrada ' + label + ' apunta fuera del archivo.')
  }
  return archive.subarray(start, end)
}

const packageJson = JSON.parse(readArchiveEntry(packageEntry, 'package.json').toString('utf8'))
if (packageJson.main !== 'electron/main.cjs') {
  throw new Error('El punto de entrada del paquete es inesperado: ' + String(packageJson.main))
}
readArchiveEntry(mainEntry, 'electron/main.cjs')
readArchiveEntry(agentEntry, 'electron/service-agent-protocol.cjs')

const nextPackage = JSON.parse(readFileSync(nextPackagePath, 'utf8'))
const expectedNextVersion = packageJson.dependencies?.next
if (expectedNextVersion && nextPackage.version !== expectedNextVersion) {
  throw new Error(
    'La versión de Next.js empaquetada (' + nextPackage.version +
    ') no coincide con package.json (' + expectedNextVersion + ').'
  )
}

const runtimeRequire = createRequire(serverFile)
let resolvedNext
try {
  resolvedNext = runtimeRequire.resolve('next')
} catch (error) {
  throw new Error('El servidor empaquetado no puede resolver require("next"): ' + String(error))
}
if (!existsSync(resolvedNext)) {
  throw new Error('El punto de entrada resuelto de Next.js no existe: ' + resolvedNext)
}

console.log('ASAR validado: package.json, ' + packageJson.main + ' y el agente local están presentes.')
console.log('Dependencia Next.js comprobada en el paquete instalado: ' + nextPackage.version + ' (' + resolvedNext + ').')
console.log('Tamaño app.asar: ' + archive.length + ' bytes; cabecera Pickle: ' + headerPickleSize + ' bytes; JSON: ' + jsonLength + ' bytes.')
