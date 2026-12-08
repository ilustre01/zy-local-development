'use strict'

const { app, BrowserWindow, dialog, Menu, shell, utilityProcess } = require('electron')
const crypto = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')

let serverProcess = null
let serverHasExited = false
let serverExitCode = null
let mainWindow = null
let appUrl = null
let logFile = null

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

async function startLocalServer() {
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
  const port = await reserveLocalPort()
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

async function boot() {
  logFile = path.join(app.getPath('userData'), 'zy-local-server.log')
  appendLog('\n[ZY LOCAL] Inicio ' + new Date().toISOString() + '\n')

  try {
    await startLocalServer()
    await createMainWindow()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    appendLog('\n[ZY LOCAL] Error de inicio: ' + message + '\n')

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

const hasSingleInstance = app.requestSingleInstanceLock()

if (!hasSingleInstance) {
  app.quit()
} else {
  app.setAppUserModelId('com.zy.local')
  app.whenReady().then(() => {
    app.setPath('userData', path.join(app.getPath('appData'), APP_DATA_FOLDER))
    ensureDirectory(app.getPath('userData'))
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

  app.on('before-quit', stopLocalServer)
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
