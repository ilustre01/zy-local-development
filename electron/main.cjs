'use strict'

const { app, BrowserWindow, dialog, Menu, shell } = require('electron')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const net = require('node:net')
const path = require('node:path')

let serverProcess = null
let mainWindow = null
let appUrl = null
let logFile = null
let serverStartError = null

const APP_HOST = '127.0.0.1'
const STARTUP_TIMEOUT_MS = 60000

function appendLog(message) {
  if (!logFile) return
  try {
    fs.appendFileSync(logFile, String(message))
  } catch {
    // Logging must never prevent the application from starting or closing.
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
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
    if (serverStartError) {
      throw new Error(\`No se pudo iniciar el servidor local: \${serverStartError.message}\`)
    }

    if (serverProcess && serverProcess.exitCode !== null) {
      throw new Error(\`El servidor local terminó antes de estar listo (código \${serverProcess.exitCode}).\`)
    }

    try {
      const response = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(2000),
      })
      if (response.ok) return
      lastError = \`El servidor respondió con HTTP \${response.status}.\`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }

    await delay(300)
  }

  throw new Error(\`Tiempo de espera agotado al iniciar ZY LOCAL. \${lastError}\`)
}

async function startLocalServer() {
  const serverDirectory = resolveServerDirectory()
  const serverFile = path.join(serverDirectory, 'server.js')

  if (!fs.existsSync(serverFile)) {
    throw new Error(
      'No se encontró el servidor Next.js empaquetado. Vuelve a compilar el proyecto antes de iniciar ZY LOCAL.'
    )
  }

  const port = await reserveLocalPort()
  appUrl = \`http://\${APP_HOST}:\${port}\`

  serverProcess = spawn(process.execPath, [serverFile], {
    cwd: serverDirectory,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      HOSTNAME: APP_HOST,
      PORT: String(port),
    },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  serverProcess.stdout.on('data', (chunk) => appendLog(chunk))
  serverProcess.stderr.on('data', (chunk) => appendLog(chunk))
  serverProcess.once('error', (error) => {
    serverStartError = error
    appendLog(\`\\n[ZY LOCAL] Error del proceso: \${error.stack || error}\\n\`)
  })
  serverProcess.once('exit', (code, signal) => {
    appendLog(\`\\n[ZY LOCAL] Servidor detenido. code=\${code}, signal=\${signal}\\n\`)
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
  appendLog(\`\\n[ZY LOCAL] Inicio \${new Date().toISOString()}\\n\`)

  try {
    await startLocalServer()
    await createMainWindow()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    appendLog(\`\\n[ZY LOCAL] Error de inicio: \${error.stack || message}\\n\`)

    await dialog.showMessageBox({
      type: 'error',
      title: 'No se pudo iniciar ZY LOCAL',
      message: 'ZY LOCAL no pudo iniciar su servidor privado en este equipo.',
      detail: \`\${message}\\n\\nRegistro de diagnóstico: \${logFile}\`,
      buttons: ['Cerrar'],
      defaultId: 0,
    })
    app.quit()
  }
}

function stopLocalServer() {
  if (serverProcess && serverProcess.exitCode === null && !serverProcess.killed) {
    serverProcess.kill()
  }
}

const hasSingleInstance = app.requestSingleInstanceLock()

if (!hasSingleInstance) {
  app.quit()
} else {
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

  app.on('before-quit', stopLocalServer)
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
