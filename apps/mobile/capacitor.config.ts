import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.weishu.stronghold',
  appName: '卫戍协议助手',
  webDir: '../web/dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    backgroundColor: '#0b0f17',
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
