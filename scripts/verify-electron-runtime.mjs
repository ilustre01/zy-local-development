import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = process.cwd()
const installerOutput = path.join(root, 'release', 'win-unpacked')
const executable = path.join(installerOutput, 'ZY LOCAL.exe')
if (!existsSync(executable)) {
  throw new Error('No se encontró release/win-unpacked/ZY LOCAL.exe. Primero debe compilarse el paquete Electron de Windows.')
}

const temporaryRoot = mkdtempSync(path.join(os.tmpdir(), 'zy-local-electron-runtime-'))
const appData = path.join(temporaryRoot, 'Roaming')
const localAppData = path.join(temporaryRoot, 'Local')
mkdirSync(appData, { recursive: true })
mkdirSync(localAppData, { recursive: true })

const environment = {
  ...process.env,
  APPDATA: appData,
  LOCALAPPDATA: localAppData,
  ZY_LOCAL_ELECTRON_SMOKE: '1',
  ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
}
const logFile = path.join(appData, 'ZY LOCAL', 'zy-local-server.log')
const timeoutMs = 90000
let child = null
let output = ''
let errorOutput = ''

function readDiagnosticLog() {
  try {
    return readFileSync(logFile, 'utf8')
  } catch {
    return ''
  }
}

try {
  child = spawn(executable, [], {
    cwd: installerOutput,
    env: environment,
    windowsHide: true,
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
    throw new Error(
      'El EXE empaquetado no pudo iniciar correctamente. Exit=' + String(exitCode)
      + ' Signal=' + String(exitSignal)
      + '\n--- Registro de ZY LOCAL ---\n' + (reason || '(sin registro de la aplicación)')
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
