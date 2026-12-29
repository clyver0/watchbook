import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.watchbook.couple',
  appName: 'Watchbook',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
