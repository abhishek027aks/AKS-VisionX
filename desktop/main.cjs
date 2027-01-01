const { app, BrowserWindow, clipboard, dialog, shell } = require('electron')
const { spawn, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { findAvailablePort } = require('./port.cjs')

const googleSignInPort = 5173
let appUrl
let healthUrl
const isPackaged = app.isPackaged
const appRoot = isPackaged
  ? path.resolve(process.resourcesPath, '..', '..')
  : path.resolve(__dirname, '..')
const backendDir = path.join(appRoot, 'backend')
const pythonPath = path.join(appRoot, '.venv-ai', 'Scripts', 'python.exe')
const logDir = path.join(app.getPath('userData'), 'logs')
const tailscaleCandidates = [
  process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Tailscale', 'tailscale.exe'),
  process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Tailscale', 'tailscale.exe'),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Tailscale', 'tailscale.exe'),
].filter(Boolean)

let mainWindow
let backendProcess
let backendClosePromise
let quitting = false
let backendStarting = false
let startupOutput = ''
let backendStartError
let splashLoaded = false
let splashProgress = 1
let splashMessage = 'Preparing your camera service...'
const tailscalePath = findTailscaleCli()

if (process.platform === 'win32') {
  app.setAppUserModelId('com.aksvisionx.desktop')
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(startApplication)
}

function writeLog(stream, chunk) {
  try {
    fs.mkdirSync(logDir, { recursive: true })
    fs.appendFileSync(
      path.join(logDir, `backend-${stream}.log`),
      chunk,
      'utf8',
    )
  } catch (error) {
    console.error('Could not write backend log:', error)
  }
}

function startBackend() {
  if (!fs.existsSync(pythonPath)) {
    throw new Error(
      'AKS VisionX has not finished installing its AI runtime. ' +
      'Run the installer again and complete setup. See the installation log for details.',
    )
  }

  const runtimeCheck = spawnSync(pythonPath, ['-c', 'import django'], {
    encoding: 'utf8',
    windowsHide: true,
  })
  if (runtimeCheck.error || runtimeCheck.status !== 0) {
    const detail = runtimeCheck.stderr?.trim()
    throw new Error(
      'The camera runtime is incomplete. Rerun the AKS VisionX installer and let setup finish.' +
      (detail ? `\n\n${detail}` : ''),
    )
  }

  if (!fs.existsSync(path.join(backendDir, 'manage.py'))) {
    throw new Error('The AKS VisionX backend installation is incomplete.')
  }

  backendProcess = spawn(
    pythonPath,
    ['manage.py', 'runserver', `127.0.0.1:${new URL(appUrl).port}`, '--noreload'],
    {
      cwd: backendDir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        VISIONX_TAILSCALE_SERVE: tailscalePath ? 'true' : 'false',
        PYTHONUNBUFFERED: '1',
      },
    },
  )
  backendStartError = undefined
  const startingProcess = backendProcess
  backendClosePromise = new Promise((resolve) => {
    startingProcess.once('close', resolve)
  })

  startingProcess.stdout.on('data', (chunk) => {
    startupOutput = `${startupOutput}${chunk}`.slice(-8192)
    writeLog('out', chunk)
  })
  startingProcess.stderr.on('data', (chunk) => {
    startupOutput = `${startupOutput}${chunk}`.slice(-8192)
    writeLog('err', chunk)
  })
  startingProcess.once('error', (error) => {
    backendStartError = error
    startupOutput = `${startupOutput}${error.message}\n`.slice(-8192)
    writeLog('err', `Could not launch backend: ${error.stack || error}\n`)
    if (!quitting) showStartupError(error.message)
  })
  startingProcess.once('exit', (code, signal) => {
    backendProcess = undefined
    if (!quitting && !backendStarting) {
      showStartupError(
        `The camera service stopped unexpectedly (exit ${code ?? signal}).`,
      )
    }
  })
}

function findTailscaleCli() {
  const installedPath = tailscaleCandidates.find((candidate) =>
    fs.existsSync(candidate),
  )
  if (installedPath) return installedPath

  const lookup = spawnSync('where.exe', ['tailscale.exe'], {
    encoding: 'utf8',
    windowsHide: true,
  })
  return lookup.status === 0
    ? lookup.stdout.split(/\r?\n/).find((candidate) => candidate && fs.existsSync(candidate))
    : undefined
}

function configurePrivateAccess(port) {
  if (!tailscalePath) return undefined

  const status = spawnSync(tailscalePath, ['status', '--json'], {
    encoding: 'utf8',
    timeout: 10_000,
    windowsHide: true,
  })
  if (status.error || status.status !== 0) {
    console.warn('Tailscale is installed but is not available for private sharing.')
    return undefined
  }

  let state
  try {
    state = JSON.parse(status.stdout)
  } catch (error) {
    console.error('Could not read Tailscale status:', error)
    return undefined
  }
  const dnsName = state.Self?.DNSName?.replace(/\.$/, '')
  if (state.BackendState !== 'Running' || !dnsName) return undefined

  const serve = spawnSync(
    tailscalePath,
    ['serve', '--bg', `http://127.0.0.1:${port}`],
    {
      encoding: 'utf8',
      timeout: 15_000,
      windowsHide: true,
    },
  )
  if (serve.error || serve.status !== 0) {
    console.warn(
      'Could not enable private Tailscale access:',
      serve.stderr?.trim() || serve.error?.message || `exit ${serve.status}`,
    )
    return undefined
  }

  return `https://${dnsName}`
}

async function waitForBackend() {
  const deadline = Date.now() + 60_000
  let lastError
  let attempts = 0
  const startingProcess = backendProcess
  const processClosed = backendClosePromise

  if (!startingProcess || !processClosed) {
    throw new Error('The AKS VisionX camera service could not be started.')
  }

  while (Date.now() < deadline) {
    if (backendStartError || startingProcess.exitCode !== null) {
      await processClosed
      if (backendStartError) throw backendStartError
      throw new Error('The AKS VisionX camera service stopped during startup.')
    }

    attempts += 1
    updateStartupSplash(
      Math.min(94, 55 + Math.floor(attempts / 2)),
      'Connecting securely to your camera service...',
    )
    try {
      const response = await fetch(healthUrl, {
        signal: AbortSignal.timeout(2000),
      })
      if (response.ok) {
        const health = await response.json()
        if (health.status === 'ok' && health.service === 'AKS VisionX API') {
          return
        }
        lastError = new Error('The local port is serving a different application.')
      } else {
        lastError = new Error(`Camera service returned HTTP ${response.status}.`)
      }
    } catch (error) {
      lastError = error
    }

    await new Promise((resolve) => setTimeout(resolve, 750))
  }

  throw new Error(
    `The camera service did not start within one minute. ${lastError?.message || ''}`,
  )
}

function updateStartupSplash(progress, message) {
  splashProgress = Math.max(splashProgress, Math.min(100, progress))
  splashMessage = message
  if (!splashLoaded || !mainWindow || mainWindow.isDestroyed()) return

  mainWindow.webContents.executeJavaScript(`
    document.querySelector('#progress-value').textContent = '${splashProgress}%';
    document.querySelector('#progress-fill').style.width = '${splashProgress}%';
    document.querySelector('#startup-message').textContent = '${splashMessage}';
    document.querySelector('.progress-track').setAttribute('aria-valuenow', '${splashProgress}');
  `).catch((error) => console.error('Could not update startup progress:', error))
}

function createWindow() {
  const iconPath = path.join(__dirname, 'assets', 'aks-visionx.png')
  const logoPath = path.join(__dirname, 'assets', 'aks-visionx-logo.png')
  const logoDataUrl = `data:image/png;base64,${fs.readFileSync(logoPath).toString('base64')}`
  mainWindow = new BrowserWindow({
    title: 'AKS VisionX',
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0b1020',
    icon: iconPath,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalWebUrl(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('did-finish-load', () => {
    if (mainWindow.webContents.getURL().startsWith('data:text/html')) {
      splashLoaded = true
      updateStartupSplash(splashProgress, splashMessage)
    }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!appUrl && url.startsWith('data:text/html')) return
    if (url !== appUrl && !url.startsWith(`${appUrl}#`)) {
      event.preventDefault()
      if (isExternalWebUrl(url)) shell.openExternal(url)
    }
  })
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('closed', () => {
    mainWindow = undefined
  })

  const splash = `
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>AKS VisionX</title>
        <style>
          * { box-sizing: border-box }
          body {
            align-items: center;
            background: #0b1020;
            color: #e8ebf3;
            display: flex;
            font: 15px "Segoe UI", sans-serif;
            height: 100vh;
            justify-content: center;
            margin: 0;
          }
          main { max-width: 760px; padding: 28px; text-align: center; width: 100% }
          img { display: block; height: auto; margin: 0 auto 22px; max-width: 82vw; width: 620px }
          h1 { color: #f4f8ff; font-size: 24px; margin: 0 0 10px }
          p { color: #a7aec0; margin: 0; text-align: center }
          .progress-row { align-items: center; color: #cbd7e8; display: flex; font-size: 13px; justify-content: space-between; margin: 24px auto 9px; max-width: 500px }
          .progress-track { background: #17233a; border: 1px solid #263957; border-radius: 999px; height: 10px; margin: 0 auto; max-width: 500px; overflow: hidden }
          .progress-fill { background: linear-gradient(90deg, #0879ff, #16d4f4); border-radius: inherit; height: 100%; transition: width 350ms ease; width: 1% }
        </style>
      </head>
      <body>
        <main>
          <img src="${logoDataUrl}" alt="AKS VisionX AI Video Surveillance Platform">
          <h1>Welcome to AKS VisionX</h1>
          <p id="startup-message">Preparing your camera service...</p>
          <div class="progress-row"><span>Loading your workspace</span><span id="progress-value">1%</span></div>
          <div class="progress-track" role="progressbar" aria-label="Application startup" aria-valuemin="0" aria-valuemax="100" aria-valuenow="1">
            <div class="progress-fill" id="progress-fill"></div>
          </div>
        </main>
      </body>
    </html>`
  mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splash)}`)
}

function isExternalWebUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

async function startApplication() {
  createWindow()

  try {
    updateStartupSplash(10, 'Preparing your camera service...')
    updateStartupSplash(25, 'Checking the AI runtime...')
    const port = await findAvailablePort(googleSignInPort, googleSignInPort)
    while (true) {
      appUrl = `http://localhost:${port}/`
      healthUrl = `${appUrl}api/health/`
      startupOutput = ''
      backendStarting = true
      startBackend()
      updateStartupSplash(45, `Starting the camera service on port ${port}...`)
      try {
        await waitForBackend()
        backendStarting = false
        break
      } catch (error) {
        backendStarting = false
        const addressInUse = /port is already in use/i.test(startupOutput)
        if (addressInUse) {
          if (backendProcess && backendProcess.exitCode === null) {
            backendProcess.kill()
          }
          backendProcess = undefined
          throw new Error(
            `Port ${googleSignInPort} is already in use. ` +
            'Google sign-in requires http://localhost:5173. ' +
            'Close the other app using this port and restart AKS VisionX.',
          )
        }
        throw error
      }
    }
    const privateUrl = configurePrivateAccess(port)
    updateStartupSplash(
      100,
      privateUrl
        ? 'Private access is ready. Opening your dashboard...'
        : 'Ready! Opening your dashboard...',
    )
    await new Promise((resolve) => setTimeout(resolve, 600))
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(appUrl)
      if (privateUrl) {
        const { response } = await dialog.showMessageBox(mainWindow, {
          type: 'info',
          title: 'Private access is ready',
          message: 'AKS VisionX is available on your private Tailscale network.',
          detail: `${privateUrl}\n\nOnly devices signed in to your Tailscale network can open this link.`,
          buttons: ['Copy private link', 'OK'],
          defaultId: 1,
          cancelId: 1,
        })
        if (response === 0) clipboard.writeText(privateUrl)
      }
    }
  } catch (error) {
    showStartupError(error.message)
  }
}

function showStartupError(message) {
  if (quitting) return

  quitting = true
  dialog.showErrorBox(
    'AKS VisionX could not start',
    `${message}\n\nDetailed logs: ${logDir}`,
  )
  app.quit()
}

app.on('before-quit', () => {
  quitting = true
  if (backendProcess && backendProcess.exitCode === null) {
    backendProcess.kill()
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
