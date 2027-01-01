const fs = require('node:fs')
const path = require('node:path')
const sharp = require('sharp')

const desktopDir = path.resolve(__dirname, '..')
const sourceIcon = path.resolve(
  desktopDir,
  '..',
  'frontend',
  'src',
  'assets',
  'aks-visionx-logo.png',
)
const frontendPublicDir = path.resolve(desktopDir, '..', 'frontend', 'public')
const frontendAssetsDir = path.resolve(desktopDir, '..', 'frontend', 'src', 'assets')
const assetsDir = path.join(desktopDir, 'assets')
const logoPath = path.join(assetsDir, 'aks-visionx-logo.png')
const pngPath = path.join(assetsDir, 'aks-visionx.png')
const icoPath = path.join(assetsDir, 'aks-visionx.ico')
const logoMarkCrop = { left: 480, top: 24, width: 580, height: 600 }

function toIco(png) {
  const header = Buffer.alloc(22)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(1, 4)
  header.writeUInt8(0, 6)
  header.writeUInt8(0, 7)
  header.writeUInt8(0, 8)
  header.writeUInt8(0, 9)
  header.writeUInt16LE(1, 10)
  header.writeUInt16LE(32, 12)
  header.writeUInt32LE(png.length, 14)
  header.writeUInt32LE(header.length, 18)
  return Buffer.concat([header, png])
}

async function main() {
  fs.mkdirSync(assetsDir, { recursive: true })
  fs.mkdirSync(frontendPublicDir, { recursive: true })
  fs.mkdirSync(frontendAssetsDir, { recursive: true })
  fs.copyFileSync(sourceIcon, logoPath)
  const png = await sharp(sourceIcon)
    .extract(logoMarkCrop)
    .resize(256, 256, { fit: 'contain', background: '#061329' })
    .png()
    .toBuffer()
  fs.writeFileSync(pngPath, png)
  fs.writeFileSync(icoPath, toIco(png))
  fs.writeFileSync(
    path.join(frontendPublicDir, 'aks-visionx-icon.png'),
    png,
  )
  fs.writeFileSync(
    path.join(frontendAssetsDir, 'aks-visionx-icon.png'),
    png,
  )
}

main().catch((error) => {
  console.error('Could not generate the AKS VisionX desktop icon:', error)
  process.exitCode = 1
})
