import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.xiaodoya.tutoring',
  appName: '小豆芽',
  webDir: 'app',
  android: {
    allowMixedContent: false,
    backgroundColor: '#FCFAF2'
  }
};

export default config;
