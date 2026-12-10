import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

const root = process.cwd()
const installerOutput = path.join(root, 'release', 'win-unpacked')
const executable = path.join(installerOutput, 'ZY LOCAL.exe')
const resourcesDirectory = path.join(installerOutput, 'resources')
const appArchive = path.join(resourcesDirectory, 'app.asar')
const standaloneDirectory = path.join(resourcesDirectory, 'app')
const serverFile = path.join(standaloneDirectory, 'server.js')
const nextPackageFile = path.join(standaloneDirectory, 'node_modules', 'next', 'package.json')

for (const [label, target] of [
  ['ejecutable Electron', executable],
  ['app.asar', appArchive],
  ['servidor standalone en extraResources', serverFile],
  ['dependencia Next.js en extraResources', nextPackageFile],
]) {
  if (!existsSync(target)) throw new Error('Falta ' + label + ': ' + target)
}

const bundledNext = JSON.parse(readFileSync(nextPackageFile, 'utf8'))
const runtimeRequire = createRequire(serverFile)
let resolvedNext
try {
  resolvedNext = runtimeRequire.resolve('next')
} catch (error) {
  throw new Error('El runtime empaquetado no puede resolver require("next"): ' + String(error))
}
if (!existsSync(resolvedNext)) {
  throw new Error('El punto de entrada de Next.js no existe: ' + resolvedNext)
}
console.log('Next.js ' + bundledNext.version + ' resuelto correctamente desde ' + resolvedNext)

const temporaryRoot = mkdtempSync(path.join(os.tmpdir(), 'zy-local-electron-runtime-'))
const appData = path.join(temporaryRoot, 'Roaming')
const userDataDirectory = path.join(appData, 'ZY LOCAL')
const localAppData = path.join(temporaryRoot, 'Local')
const electronDebugLog = path.join(temporaryRoot, 'electron-debug.log')
mkdirSync(appData, { recursive: true })
mkdirSync(localAppData, { recursive: true })

const environment = {
  ...process.env,
  APPDATA: appData,
  LOCALAPPDATA: localAppData,
  ZY_LOCAL_ELECTRON_SMOKE: '1',
  ZY_LOCAL_TEST_USER_DATA_DIR: userDataDirectory,
  ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
  ELECTRON_ENABLE_LOGGING: '1',
  ELECTRON_LOG_FILE: electronDebugLog,
  ELECTRON_ENABLE_STACK_DUMPING: '1',
}
const logFile = path.join(userDataDirectory, 'zy-local-server.log')
const timeoutMs = 90000
let child = null
let output = ''
let errorOutput = ''

function readFileSafely(file) {
  try { return readFileSync(file, 'utf8') } catch { return '' }
}

function readDiagnosticLog() {
  return readFileSafely(logFile)
}

try {
  child = spawn(executable, [
    '--enable-logging=file',
    '--log-file=' + electronDebugLog,
    '--v=1',
  ], {
    cwd: installerOutput,
    env: environment,
    windowsHide: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  child.stdout?.on('data', (chunk) => { output += chunk.toString() })
  child.stderr?.on('data', (chunk) => { errorOutput += chunk.toString() })

  const startedAt = Date.now()
  let exitCode = null
  let exitSignal = null
  child.once('exit', (code, signal) => {
    exitCode = code
    exitSignal = signal
  })
  child.once('error', (error) => {
    errorOutput += String(error)
    exitCode = -1
  })

  while (Date.now() - startedAt < timeoutMs) {
    const log = readDiagnosticLog()
    if (log.includes('ELECTRON_RUNTIME_SMOKE_OK')) break
    if (exitCode !== null) break
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  const log = readDiagnosticLog()
  if (!log.includes('ELECTRON_RUNTIME_SMOKE_OK')) {
    const reason = log.includes('ELECTRON_RUNTIME_SMOKE_FAILED')
      ? log.slice(log.lastIndexOf('ELECTRON_RUNTIME_SMOKE_FAILED'))
      : log.slice(-12000)
    const debugText = readFileSafely(electronDebugLog).slice(-12000)
    let diagnosticFiles = []
    try { diagnosticFiles = readdirSync(temporaryRoot, { withFileTypes: true }).map((entry) => entry.name) } catch { /* Best effort listing. */ }
    throw new Error(
      'El EXE empaquetado no pudo iniciar correctamente. Exit=' + String(exitCode)
      + ' Signal=' + String(exitSignal)
      + '\nArchivos presentes en diagnóstico: ' + diagnosticFiles.join(', ')
      + '\napp.asar=' + String(existsSync(appArchive))
      + ' server.js=' + String(existsSync(serverFile))
      + ' next/package.json=' + String(existsSync(nextPackageFile))
      + '\n--- Registro de ZY LOCAL ---\n' + (reason || '(sin registro de la aplicación)')
      + '\n--- Electron/Chromium debug ---\n' + (debugText || '(sin log interno de Electron)')
      + '\n--- stdout ---\n' + output.slice(-4000)
      + '\n--- stderr ---\n' + errorOutput.slice(-4000),
    )
  }

  const exitDeadline = Date.now() + 15000
  while (exitCode === null && Date.now() < exitDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (exitCode !== 0) {
    throw new Error('El EXE validó el servidor, pero no terminó limpiamente. Exit=' + String(exitCode) + '\n' + log.slice(-6000))
  }

  const markerLine = log.split(/\r?\n/).find((line) => line.includes('ELECTRON_RUNTIME_SMOKE_OK'))
  console.log('Arranque real del paquete Electron verificado.')
  console.log(markerLine || 'ELECTRON_RUNTIME_SMOKE_OK')
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    try { child.kill() } catch { /* Best effort. */ }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  rmSync(temporaryRoot, { recursive: true, force: true })
}
