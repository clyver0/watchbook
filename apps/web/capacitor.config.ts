import type { CapacitorConfig } from '@capacitor/cli';

const liveServerUrl =
  process.env.CAPACITOR_SERVER_URL?.trim() ||
  'https://watchbook.clyver-watchbook.workers.dev';

const config: CapacitorConfig = {
  appId: 'app.watchbook.couple',
  appName: 'Watchbook',
  webDir: 'dist',
  server: {
    url: liveServerUrl,
    androidScheme: 'https',
    cleartext: false,
  },
};

export default config;
