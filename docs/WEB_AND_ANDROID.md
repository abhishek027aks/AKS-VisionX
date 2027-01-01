# Web and Android access

## Free website hosting

The GitHub Pages workflow builds the React frontend and publishes it at
`https://abhishek027aks.github.io/AKS-VisionX/` after the workflow is enabled
and a change is merged to `main`.

GitHub Pages hosts static files only. It cannot run this application's Django
API, database, video processing, or connect to cameras. The frontend therefore
asks for a **Server / Backend URL** at sign-in. Do not enter `/api` at the end.

## Connect to a Windows camera server

For private access without requiring the phone and camera PC to share Wi-Fi:

1. Install and sign in to Tailscale on the Windows PC and Android device.
2. Keep the Windows PC on, connected to the camera network, and AKS VisionX
   running.
3. Use the private HTTPS address shown by AKS VisionX as the Server / Backend
   URL in the website or Android app.
4. Sign in with an AKS VisionX account.

This keeps the API and camera streams private to the Tailscale network. Anyone
using the website or APK must also be authorized on that network. The public
GitHub Pages site by itself does not expose camera data.

If using a different website origin, add it to
`VISIONX_CORS_ALLOWED_ORIGINS` in the Windows backend `.env`, separated from
other origins by commas, then restart AKS VisionX. Only list origins you
control. The GitHub Pages origin and Android WebView localhost origins are
allowed by default.

## Android APK

The Android client packages the same frontend in a Capacitor WebView. It needs
the Android SDK and a supported JDK. From `frontend`, build and sync the web
assets, then build the debug APK:

```powershell
$env:VITE_BASE_PATH = './'
$env:VITE_ROUTER_MODE = 'hash'
npm run build
npx cap sync android
Set-Location android
.\gradlew.bat assembleDebug
```

The installable debug APK is written to
`frontend\android\app\build\outputs\apk\debug\app-debug.apk`. A Play Store
release needs a separate signing key; never commit that key or its passwords
to GitHub. The GitHub Actions workflow also builds this debug APK on `main`
and uploads it as the `AKS-VisionX-Android-debug` artifact for 30 days.
