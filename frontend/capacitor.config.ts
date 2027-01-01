import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.aksvisionx.app',
  appName: 'AKS VisionX',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
}

export default config
