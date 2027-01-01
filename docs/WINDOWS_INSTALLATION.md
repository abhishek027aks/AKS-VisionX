# AKS VisionX for Windows

The Windows installer is intended for 64-bit Windows 10/11 PCs. It installs
AKS VisionX as a standalone desktop application with its own window, app icon,
Start Menu shortcut, and camera service; no browser or Node.js installation
is needed on the target PC.

The installer is per-user by default and does not require administrator
privileges. A custom installation directory must be writable by the current
Windows user. The wizard checks for 64-bit Windows 10 or later and requires at
least 3 GB free on the selected installation drive.

## Install

1. Download and run `AKS-VisionX-Setup-<version>-x64.exe`. On the
   **Installation Location** page, keep the per-user default or choose a
   different writable folder before continuing.
2. Keep an internet connection available during first-time setup. The installer
   runs setup before finishing; do not close it while dependencies are being
   installed. If Python 3.11 is missing, setup installs it with Windows
   Package Manager. Setup then downloads the AI and camera dependencies,
   applies database migrations, and asks for the first organization,
   administrator username, and password. The installer does not require Node.js
   on the target PC.
3. Open **AKS VisionX** from the Start Menu or desktop shortcut. The desktop
   app starts its local camera service and opens the dashboard in its own
   application window. Close the app to stop that service.

Do not deselect or close the dependency setup before it completes. If setup is
interrupted, rerun the installer and let setup finish before opening the app.
Silent installs skip the interactive first-run setup and do not start the app;
complete setup from a normal installer run before launching it.

The database, camera recordings, and generated encryption key are kept under
`%LOCALAPPDATA%\AKS VisionX`. Application logs are in
`%APPDATA%\AKS VisionX\logs`. Reinstalling the app does not replace the
database or encryption key. Back up the data folder before moving the
installation to a different PC.

## Camera and network notes

- The service binds to loopback only; this desktop install is not exposed to
  other PCs or the public internet.
- For private remote access, install Tailscale on this PC and the viewing
  devices, then sign each into the same Tailscale network. When the desktop app
  starts, it configures Tailscale Serve and displays the private HTTPS link.
  The PC must stay on, connected to the camera network, and signed into
  Tailscale. Do not share the link outside your private network.
- The PC must be able to reach each camera or NVR over the camera's supported
  network protocol. For a camera at another site, connect the PC to that site
  using a trusted VPN or private network first.
- The camera form supports ONVIF, RTSP/RTSPS IP cameras, DVR/NVR stream URLs,
  local USB cameras, and other RTSP/HTTP/HTTPS network streams. Most network
  cameras still need a working video stream URL even when ONVIF is used for
  discovery or PTZ controls.
- AI inference can run on CPU, but performance depends on the PC. A compatible
  NVIDIA GPU may improve throughput; a GPU is not required for installation.
- Some detection models are downloaded when first needed, so first use may
  also require internet access and additional disk space.
- Indian number-plate OCR scans vehicle regions detected by the camera AI.
  EasyOCR downloads its OCR model files the first time a vehicle is scanned;
  keep the PC online during that initial use. Plate candidates are saved for
  operator review and are not added to Vehicles until confirmed. OCR accuracy
  depends on plate size, angle, focus, lighting, and stream resolution.

## Build a distributable installer

On a Windows build machine with Node.js 20+ and Inno Setup 6, run:

```powershell
.\installer\windows\Build-Installer.ps1 -Version 1.0.0
```

The installer is written to `installer\windows\build\output`. A Windows
GitHub Actions workflow also builds it on version tags (`v*`) or on manual
dispatch and uploads the `.exe` as a workflow artifact.

The desktop shell's Electron dependencies are locked independently in
`desktop\package-lock.json`; the distributable includes the Electron runtime.
The runtime provisions Python 3.11 plus Django, Django REST Framework, OpenCV,
CPU-capable PyTorch/torchvision, Ultralytics, and ONVIF support. A GPU is
optional; the installer does not bundle proprietary camera firmware or
downloaded AI model weights. Those model weights may be fetched the first time
a model is used. It also installs EasyOCR for Indian number-plate candidates;
EasyOCR model files are downloaded on first use rather than bundled in the
installer.

The Traffic Monitor page can show live camera feeds and saved traffic events.
Helmet and seatbelt violation detection stays disabled until compatible
PPE-trained model weights are separately supplied and integrated; the general
object model included by the runtime cannot verify PPE compliance.

No project license file is present in the source, so the installer does not
display or invent a license agreement. The wizard includes a system
requirements information page instead. Uninstall removes application runtime
files but preserves the database, recordings, encryption key, and logs under
the user's application-data directories.

The generated installer is not code-signed. Windows SmartScreen may show a
publisher warning until a trusted code-signing certificate is configured.

## Account sign-in

The application supports password sign-in and self-service account creation.
To enable Google sign-in, create a Google OAuth **Web application** client ID
and add the authorized JavaScript origin `http://localhost:5173`. The desktop
app uses this fixed origin because Google treats every host and port as a
separate origin; it will not silently switch to a different port if 5173 is
occupied. Close the other app using port 5173 before starting AKS VisionX.
For local Vite development, `http://localhost:5173` is the same origin. For a
hosted website, also add its exact origin in Google Cloud Console. Set the
public `GOOGLE_CLIENT_ID` value in `backend\.env`, then restart the application.
Do not put an OAuth client secret in the application. Google sign-in verifies
the ID token and requires Google's `email_verified` claim; password-created
accounts do not send email verification links.

This sign-in uses Google Identity Services to return an ID token to the
frontend, which posts it to `/api/auth/google/` for server verification. It
does not use an OAuth redirect URI.
