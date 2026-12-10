'use strict'

const { app, BrowserWindow, dialog, Menu, shell, utilityProcess } = require('electron')
const crypto = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')

function recordEarlyStartupFailure(error) {
  const message = error instanceof Error ? (error.stack || error.message) : String(error)
  try {
    const testDirectory = process.env.ZY_LOCAL_ELECTRON_SMOKE === '1'
      ? process.env.ZY_LOCAL_TEST_USER_DATA_DIR?.trim()
      : ''
    const directory = testDirectory
      ? path.resolve(testDirectory)
      : path.join(process.env.APPDATA || app.getPath('appData'), 'ZY LOCAL')
    fs.mkdirSync(directory, { recursive: true })
    fs.appendFileSync(
      path.join(directory, 'zy-local-server.log'),
      '\n[ZY LOCAL] Error crítico antes de iniciar el servidor: ' + message + '\n',
      'utf8',
    )
  } catch {
    // Keep the original fatal error visible even if the diagnostic file cannot be written.
  }
  try {
    dialog.showErrorBox('Error al cargar ZY LOCAL', message)
  } catch {
    // The app may not have reached Electron's ready state yet.
  }
}

process.on('uncaughtException', (error) => {
  recordEarlyStartupFailure(error)
  app.exit(1)
})

process.on('unhandledRejection', (reason) => {
  recordEarlyStartupFailure(reason)
  app.exit(1)
})

const { verifySignedServiceAgentCommand } = require('./service-agent-protocol.cjs')

let serverProcess = null
let serverHasExited = false
let serverExitCode = null
let mainWindow = null
let appUrl = null
let logFile = null
let agentSecret = null
let agentTimer = null
let agentLastCommand = null
let processingAgentCommands = false

const APP_HOST = '127.0.0.1'
const STARTUP_TIMEOUT_MS = 60000
const APP_DATA_FOLDER = 'ZY LOCAL'

function appendLog(message) {
  if (!logFile) return
  try {
    fs.appendFileSync(logFile, String(message), 'utf8')
  } catch {
    // Logging must never prevent the application from starting or closing.
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function ensureDirectory(directory) {
  fs.mkdirSync(directory, { recursive: true })
  return directory
}

function getOrCreateAuthSecret(userDataDirectory) {
  const secretFile = path.join(userDataDirectory, 'auth.secret')
  try {
    const descriptor = fs.openSync(secretFile, 'wx', 0o600)
    try {
      fs.writeFileSync(descriptor, crypto.randomBytes(48).toString('base64url'), 'utf8')
      fs.fsyncSync(descriptor)
    } finally {
      fs.closeSync(descriptor)
    }
  } catch (error) {
    if (!error || error.code !== 'EEXIST') throw error
  }

  const secret = fs.readFileSync(secretFile, 'utf8').trim()
  if (secret.length < 48) {
    throw new Error('El secreto de autenticación local no existe o está dañado. No se pudo desbloquear la base de datos.')
  }
  return secret
}

async function reserveLocalPort() {
  const probe = net.createServer()
  await new Promise((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(0, APP_HOST, resolve)
  })

  const address = probe.address()
  if (!address || typeof address === 'string') {
    await new Promise((resolve) => probe.close(resolve))
    throw new Error('No se pudo reservar un puerto local.')
  }

  await new Promise((resolve, reject) => {
    probe.close((error) => (error ? reject(error) : resolve()))
  })
  return address.port
}

function resolveServerDirectory() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'app')
    : path.resolve(__dirname, '..', '.next', 'standalone')
}

async function waitForServer(url) {
  const startedAt = Date.now()
  let lastError = 'El servidor todavía no responde.'

  while (Date.now() - startedAt < STARTUP_TIMEOUT_MS) {
    if (serverHasExited) {
      throw new Error('El servidor local terminó antes de estar listo (código ' + serverExitCode + ').')
    }

    try {
      const response = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(2000),
      })
      if (response.ok) return
      lastError = 'El servidor respondió con HTTP ' + response.status + '.'
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }

    await delay(300)
  }

  throw new Error('Tiempo de espera agotado al iniciar ZY LOCAL. ' + lastError)
}

async function startLocalServer(preferredPort = null) {
  const serverDirectory = resolveServerDirectory()
  const serverFile = path.join(serverDirectory, 'server.js')

  if (!fs.existsSync(serverFile)) {
    throw new Error(
      'No se encontró el servidor Next.js empaquetado. Vuelve a compilar el proyecto antes de iniciar ZY LOCAL.'
    )
  }

  const userDataDirectory = ensureDirectory(app.getPath('userData'))
  const databaseDirectory = ensureDirectory(path.join(userDataDirectory, 'data'))
  const authSecret = getOrCreateAuthSecret(userDataDirectory)
  agentSecret = authSecret
  const port = preferredPort || await reserveLocalPort()
  appUrl = 'http://' + APP_HOST + ':' + port

  const childEnvironment = {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    HOSTNAME: APP_HOST,
    PORT: String(port),
    BETTER_AUTH_URL: appUrl,
    BETTER_AUTH_SECRET: authSecret,
    ZY_LOCAL_DATA_DIR: databaseDirectory,
    ZY_LOCAL_RUNTIME: 'electron',
    TZ: process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }

  // Strip external database credentials, while preserving Windows runtime variables.
  for (const key of Object.keys(childEnvironment)) {
    if (/^(DB_|ZY_DB_|MYSQL_)/i.test(key) || key === 'DATABASE_URL') {
      delete childEnvironment[key]
    }
  }

  serverProcess = utilityProcess.fork(serverFile, [], {
    cwd: serverDirectory,
    env: childEnvironment,
    serviceName: 'ZY LOCAL Private Server',
    stdio: 'pipe',
  })

  if (serverProcess.stdout) {
    serverProcess.stdout.on('data', (chunk) => appendLog(chunk))
  }
  if (serverProcess.stderr) {
    serverProcess.stderr.on('data', (chunk) => appendLog(chunk))
  }

  serverProcess.on('spawn', () => {
    appendLog('\n[ZY LOCAL] Servidor privado iniciado. PID=' + serverProcess.pid + '\n')
  })

  serverProcess.on('exit', (code) => {
    serverHasExited = true
    serverExitCode = code
    appendLog('\n[ZY LOCAL] Servidor detenido. code=' + code + '\n')
  })

  await waitForServer(appUrl)
}


function getServiceAgentDirectory() {
  return path.join(app.getPath('userData'), 'data', 'agent')
}

function writeServiceAgentStatus(online = true) {
  const directory = getServiceAgentDirectory()
  const statusFile = path.join(directory, 'status.json')
  const temporaryFile = statusFile + '.' + process.pid + '.tmp'

  try {
    ensureDirectory(directory)
    const status = {
      version: 1,
      online,
      controller: 'electron',
      heartbeatAt: new Date().toISOString(),
      processId: process.pid,
      coreServerPid: serverProcess && !serverHasExited ? serverProcess.pid : null,
      coreServerRunning: Boolean(serverProcess && !serverHasExited),
      capabilities: ['restart-core'],
      lastCommand: agentLastCommand,
    }
    fs.writeFileSync(temporaryFile, JSON.stringify(status), { encoding: 'utf8', mode: 0o600 })
    fs.renameSync(temporaryFile, statusFile)
  } catch (error) {
    appendLog('\n[ZY LOCAL AGENT] No se pudo actualizar el estado: ' + String(error) + '\n')
    try { fs.rmSync(temporaryFile, { force: true }) } catch { /* Best effort cleanup. */ }
  }
}

async function restartLocalServer() {
  const previousProcess = serverProcess
  const previousPort = appUrl ? Number(new URL(appUrl).port) : null

  if (previousProcess && !serverHasExited) {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        previousProcess.removeListener('exit', onExit)
        reject(new Error('El servidor no terminó dentro del límite de 15 segundos.'))
      }, 15000)
      const onExit = () => {
        clearTimeout(timeout)
        resolve()
      }
      previousProcess.once('exit', onExit)
      try {
        previousProcess.kill()
      } catch (error) {
        clearTimeout(timeout)
        previousProcess.removeListener('exit', onExit)
        reject(error)
      }
    })
  }

  serverProcess = null
  serverHasExited = false
  serverExitCode = null
  await startLocalServer(previousPort)

  if (mainWindow && !mainWindow.isDestroyed()) {
    await mainWindow.loadURL(appUrl)
    mainWindow.show()
  }
}

async function processServiceAgentCommands() {
  if (processingAgentCommands || !agentSecret) return
  processingAgentCommands = true

  try {
    const directory = path.join(getServiceAgentDirectory(), 'commands')
    let names = []
    try {
      names = fs.readdirSync(directory).sort()
    } catch (error) {
      if (!error || error.code !== 'ENOENT') {
        appendLog('\n[ZY LOCAL AGENT] No se pudo leer la cola: ' + String(error) + '\n')
      }
      return
    }

    for (const name of names) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/i.test(name)) continue
      const filePath = path.join(directory, name)

      try {
        const fileInfo = fs.lstatSync(filePath)
        if (!fileInfo.isFile() || fileInfo.size > 16384) {
          fs.rmSync(filePath, { force: true })
          continue
        }

        const rawCommand = JSON.parse(fs.readFileSync(filePath, 'utf8'))
        fs.rmSync(filePath, { force: true })
        const command = verifySignedServiceAgentCommand(rawCommand, agentSecret)

        if (!command || command.id + '.json' !== name || command.action !== 'restart-core') {
          appendLog('\n[ZY LOCAL AGENT] Se descartó una orden inválida o no autorizada.\n')
          continue
        }

        agentLastCommand = {
          id: command.id,
          action: command.action,
          status: 'running',
          completedAt: null,
          message: 'Reinicio solicitado por un SUPER_ADMIN.',
        }
        writeServiceAgentStatus()
        await delay(400)

        try {
          await restartLocalServer()
          agentLastCommand = {
            id: command.id,
            action: command.action,
            status: 'success',
            completedAt: new Date().toISOString(),
            message: 'Servidor integrado reiniciado correctamente.',
          }
          appendLog('\n[ZY LOCAL AGENT] Reinicio controlado completado. command=' + command.id + '\n')
        } catch (error) {
          agentLastCommand = {
            id: command.id,
            action: command.action,
            status: 'failed',
            completedAt: new Date().toISOString(),
            message: error instanceof Error ? error.message : String(error),
          }
          appendLog('\n[ZY LOCAL AGENT] Falló el reinicio controlado: ' + String(error) + '\n')
        }

        writeServiceAgentStatus()
        return
      } catch (error) {
        try { fs.rmSync(filePath, { force: true }) } catch { /* Best effort cleanup. */ }
        appendLog('\n[ZY LOCAL AGENT] Se descartó una entrada ilegible: ' + String(error) + '\n')
      }
    }
  } finally {
    processingAgentCommands = false
  }
}

function startServiceAgent() {
  if (!agentSecret || agentTimer) return
  ensureDirectory(path.join(getServiceAgentDirectory(), 'commands'))
  writeServiceAgentStatus(true)

  agentTimer = setInterval(() => {
    writeServiceAgentStatus(true)
    void processServiceAgentCommands().catch((error) => {
      appendLog('\n[ZY LOCAL AGENT] Error procesando la cola: ' + String(error) + '\n')
    })
  }, 1000)
  if (typeof agentTimer.unref === 'function') agentTimer.unref()
}

function stopServiceAgent() {
  if (agentTimer) {
    clearInterval(agentTimer)
    agentTimer = null
  }
  writeServiceAgentStatus(false)
}

async function createMainWindow() {
  if (!appUrl) return

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 920,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#080b12',
    title: 'ZY LOCAL',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  const localOrigin = new URL(appUrl).origin

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    let targetOrigin = ''
    try {
      targetOrigin = new URL(targetUrl).origin
    } catch {
      event.preventDefault()
      return
    }

    if (targetOrigin !== localOrigin) {
      event.preventDefault()
      if (targetUrl.startsWith('https://')) {
        void shell.openExternal(targetUrl)
      }
    }
  })

  await mainWindow.loadURL(appUrl)
  mainWindow.show()

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

async function verifyPackagedElectronRuntime() {
  const healthResponse = await fetch(appUrl + '/api/health', {
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  })
  const health = await healthResponse.json().catch(() => null)
  if (!healthResponse.ok || health?.database !== 'connected') {
    throw new Error('El servidor empaquetado no superó /api/health. HTTP=' + healthResponse.status + ' database=' + String(health?.database ?? 'unknown'))
  }
  if (
    health?.runtime?.controller !== 'electron' ||
    health?.runtime?.host !== APP_HOST ||
    health?.runtime?.loopbackOnly !== true ||
    !Number.isSafeInteger(health?.runtime?.processId)
  ) {
    throw new Error('El runtime del servidor empaquetado no coincide con el proceso Electron esperado: ' + JSON.stringify(health?.runtime ?? null))
  }
  appendLog('\nELECTRON_RUNTIME_SMOKE_OK ' + JSON.stringify({
    controller: health.runtime.controller,
    host: health.runtime.host,
    port: health.runtime.port,
    processId: health.runtime.processId,
    database: health.database,
    tableCount: health.tableCount,
  }) + '\n')
}

async function boot() {
  logFile = path.join(app.getPath('userData'), 'zy-local-server.log')
  appendLog('\n[ZY LOCAL] Inicio ' + new Date().toISOString() + '\n')

  try {
    await startLocalServer()
    startServiceAgent()
    if (process.env.ZY_LOCAL_ELECTRON_SMOKE === '1') {
      await verifyPackagedElectronRuntime()
      app.quit()
      return
    }
    await createMainWindow()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    appendLog('\n[ZY LOCAL] Error de inicio: ' + message + '\n')
    if (process.env.ZY_LOCAL_ELECTRON_SMOKE === '1') {
      appendLog('\nELECTRON_RUNTIME_SMOKE_FAILED ' + message + '\n')
      app.exit(1)
      return
    }

    await dialog.showMessageBox({
      type: 'error',
      title: 'No se pudo iniciar ZY LOCAL',
      message: 'ZY LOCAL no pudo iniciar su servidor privado en este equipo.',
      detail: message + '\n\nRegistro de diagnóstico: ' + logFile,
      buttons: ['Cerrar'],
      defaultId: 0,
    })
    app.quit()
  }
}

function stopLocalServer() {
  if (serverProcess && !serverHasExited) {
    try {
      serverProcess.kill()
      appendLog('\n[ZY LOCAL] Solicitud de cierre del servidor privado enviada.\n')
    } catch (error) {
      appendLog('\n[ZY LOCAL] No se pudo cerrar limpiamente el servidor: ' + String(error) + '\n')
    }
  }
}

const smokeTestUserDataDirectory = process.env.ZY_LOCAL_ELECTRON_SMOKE === '1'
  ? process.env.ZY_LOCAL_TEST_USER_DATA_DIR?.trim()
  : ''
const userDataDirectory = smokeTestUserDataDirectory
  ? path.resolve(smokeTestUserDataDirectory)
  : path.join(process.env.APPDATA?.trim() || app.getPath('appData'), APP_DATA_FOLDER)

// Electron requires a custom userData directory to exist before app.setPath().
ensureDirectory(userDataDirectory)
app.setPath('userData', userDataDirectory)
logFile = path.join(userDataDirectory, 'zy-local-server.log')
appendLog('\n[ZY LOCAL] Proceso principal Electron cargado. userData=' + userDataDirectory + '\n')

const hasSingleInstance = app.requestSingleInstanceLock()

if (!hasSingleInstance) {
  appendLog('\n[ZY LOCAL] Ya existe otra instancia; se cierra esta instancia secundaria.\n')
  app.quit()
} else {
  appendLog('\n[ZY LOCAL] Bloqueo de instancia única adquirido.\n')
  app.setAppUserModelId('com.zy.local')
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    return boot()
  }).catch(async (error) => {
    const message = error instanceof Error ? error.message : String(error)
    await dialog.showErrorBox('Error de ZY LOCAL', message)
    app.quit()
  })

  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.on('activate', () => {
    if (!mainWindow && appUrl) {
      void createMainWindow()
    }
  })

  app.on('before-quit', () => {
    stopServiceAgent()
    stopLocalServer()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
