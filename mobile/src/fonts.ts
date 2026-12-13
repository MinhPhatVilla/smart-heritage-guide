import type { FontFamilyDefinition } from 'expo-font';
import { BeVietnamPro_400Regular } from '@expo-google-fonts/be-vietnam-pro/400Regular';
import { BeVietnamPro_400Regular_Italic } from '@expo-google-fonts/be-vietnam-pro/400Regular_Italic';
import { BeVietnamPro_500Medium } from '@expo-google-fonts/be-vietnam-pro/500Medium';
import { BeVietnamPro_600SemiBold } from '@expo-google-fonts/be-vietnam-pro/600SemiBold';
import { BeVietnamPro_700Bold } from '@expo-google-fonts/be-vietnam-pro/700Bold';
import { BeVietnamPro_800ExtraBold } from '@expo-google-fonts/be-vietnam-pro/800ExtraBold';

// Local assets are bundled by Metro, including Vietnamese glyphs for offline use.
// Register a family so fontWeight selects the actual face on web and native.
export const GUEST_FONT_FAMILY: FontFamilyDefinition[] = [{
  fontFamily: 'Be Vietnam Pro',
  fontDefinitions: [
    { path: BeVietnamPro_400Regular, weight: 400 },
    { path: BeVietnamPro_400Regular_Italic, weight: 400, style: 'italic' },
    { path: BeVietnamPro_500Medium, weight: 500 },
    { path: BeVietnamPro_600SemiBold, weight: 600 },
    { path: BeVietnamPro_700Bold, weight: 700 },
    { path: BeVietnamPro_800ExtraBold, weight: 800 },
  ],
}];
