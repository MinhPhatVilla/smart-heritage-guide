import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

interface GemmaModule {
  isInstalled(): Promise<boolean>;
  install(uri: string): Promise<void>;
  remove(): Promise<void>;
  generate(prompt: string): Promise<string>;
}

export const gemma = Platform.OS === 'android'
  ? requireOptionalNativeModule<GemmaModule>('DigoGemma')
  : null;
