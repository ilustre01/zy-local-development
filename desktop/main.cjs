"use strict";

const { app, BrowserWindow, dialog, shell, utilityProcess } = require("electron");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const STARTUP_TIMEOUT_MS = 60000;
let mainWindow = null;
let serverProcess = null;
let serverExit = null;
let spawnError = null;
let appUrl = null;
let shuttingDown = false;

const logDirectory = path.join(app.getPath("appData"), "ZY LOCAL", "logs");
const logFile = path.join(logDirectory, "desktop.log");

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  try {
    fs.mkdirSync(logDirectory, { recursive: true });
    fs.appendFileSync(logFile, line + "\n", "utf8");
  } catch {
    // Logging must never prevent the desktop app from starting.
  }
}

function getStandaloneDirectory() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "next")
    : path.resolve(__dirname, "..", ".next", "standalone");
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function reserveLocalPort() {
  const server = net.createServer();

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    await new Promise((resolve) => server.close(resolve));
    throw new Error("No se pudo reservar un puerto local.");
  }

  const port = address.port;
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

  return port;
}

function isServerResponding(port) {
  return new Promise((resolve) => {
    const request = http.get(
      {
        hostname: "127.0.0.1",
        port,
        path: "/",
        timeout: 1500,
      },
      (response) => {
        response.resume();
        resolve((response.statusCode ?? 500) < 500);
      },
    );

    request.once("timeout", () => {
      request.destroy();
      resolve(false);
    });
    request.once("error", () => resolve(false));
  });
}

async function waitForServer(port) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (spawnError) {
      throw new Error(`No se pudo iniciar el servidor local: ${spawnError.message}`);
    }

    if (serverExit) {
      throw new Error(
        `El servidor local terminó durante el inicio (código: ${serverExit.code ?? "—"}).`,
      );
    }

    if (await isServerResponding(port)) {
      return;
    }

    await delay(400);
  }

  throw new Error("El servidor local no respondió dentro del tiempo permitido.");
}

function startNextServer(port) {
  const standaloneDirectory = getStandaloneDirectory();
  const serverEntry = path.join(standaloneDirectory, "server.js");

  if (!fs.existsSync(serverEntry)) {
    throw new Error(
      `No se encontró el servidor de producción: ${serverEntry}. Vuelve a instalar o compilar ZY LOCAL.`,
    );
  }

  const childEnvironment = {
    ...process.env,
    HOSTNAME: "127.0.0.1",
    PORT: String(port),
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
  };

  delete childEnvironment.ELECTRON_RUN_AS_NODE;

  serverProcess = utilityProcess.fork(serverEntry, [], {
    cwd: standaloneDirectory,
    env: childEnvironment,
    stdio: "pipe",
    serviceName: "ZY LOCAL local web server",
  });

  serverProcess.stdout?.on("data", (chunk) => log(`[Next.js] ${chunk.toString().trim()}`));
  serverProcess.stderr?.on("data", (chunk) => log(`[Next.js] ${chunk.toString().trim()}`));
  serverProcess.once("error", (error) => {
    spawnError = error instanceof Error ? error : new Error("Fallo del proceso de utilidad.");
    log(`No se pudo iniciar el proceso Next.js: ${spawnError.message}`);
  });
  serverProcess.once("exit", (code) => {
    serverExit = { code };
    log(`El proceso Next.js terminó (código: ${code ?? "—"}).`);

    if (!shuttingDown) {
      dialog.showErrorBox(
        "ZY LOCAL dejó de funcionar",
        "El servidor local se detuvo inesperadamente. Consulta el registro para ver los detalles.",
      );
      app.quit();
    }
  });

  return serverProcess;
}

async function stopNextServer() {
  const child = serverProcess;
  serverProcess = null;

  if (!child) return;

  await new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (!finished) {
        finished = true;
        resolve();
      }
    };

    child.once("exit", finish);
    if (!child.kill()) {
      finish();
      return;
    }

    setTimeout(finish, 3000).unref();
  });
}

function openExternalUrl(value) {
  try {
    const target = new URL(value);
    if (target.protocol === "https:" || target.protocol === "mailto:") {
      void shell.openExternal(target.toString());
    }
  } catch {
    log(`Se bloqueó una URL externa no válida: ${value}`);
  }
}

async function createMainWindow() {
  if (!appUrl) {
    throw new Error("La dirección local todavía no está lista.");
  }

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#080b12",
    title: "ZY LOCAL",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const localOrigin = new URL(appUrl).origin;

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    try {
      if (new URL(url).origin !== localOrigin) {
        event.preventDefault();
        openExternalUrl(url);
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(appUrl);
}

const hasSingleInstance = app.requestSingleInstanceLock();

if (!hasSingleInstance) {
  app.quit();
} else {
  app.setAppUserModelId("com.ilustre.zylocal.desktop");

  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const port = await reserveLocalPort();
      startNextServer(port);
      await waitForServer(port);
      appUrl = `http://127.0.0.1:${port}`;
      log(`ZY LOCAL está disponible en ${appUrl}`);
      await createMainWindow();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(`Error de inicio: ${message}`);
      dialog.showErrorBox(
        "No se pudo iniciar ZY LOCAL",
        `${message}\n\nRegistro: ${logFile}`,
      );
      app.quit();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0 && appUrl) {
      void createMainWindow().catch((error) => {
        log(`No se pudo volver a abrir la ventana: ${String(error)}`);
      });
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", (event) => {
    if (!shuttingDown) {
      event.preventDefault();
      shuttingDown = true;
      void stopNextServer().finally(() => app.quit());
    }
  });
}
