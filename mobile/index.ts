import React from 'react';
import { Platform, Text, TextInput } from 'react-native';
import { registerRootComponent } from 'expo';

import { APP_FONT } from './src/theme';
import App from './App';

// Enforce Times New Roman for Guest Heritage UI while allowing Admin Studio
// to use a clean modern sans-serif dashboard font (Be Vietnam Pro / Inter / System).
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const fontLinkId = 'shg-be-vietnam-pro-font';
  if (!document.getElementById(fontLinkId)) {
    const linkEl = document.createElement('link');
    linkEl.id = fontLinkId;
    linkEl.rel = 'stylesheet';
    linkEl.href =
      'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap';
    document.head.appendChild(linkEl);
  }

  const styleId = 'shg-times-new-roman-font';
  const styleEl =
    (document.getElementById(styleId) as HTMLStyleElement | null) ||
    document.createElement('style');
  styleEl.id = styleId;
  styleEl.textContent = `
      html, body, #root {
        font-family: "Times New Roman", Times, serif;
      }
      body:not([data-admin-workspace="true"]) * {
        font-family: "Times New Roman", Times, serif !important;
      }
      body[data-admin-workspace="true"],
      body[data-admin-workspace="true"] * {
        font-family: "Be Vietnam Pro", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
      }
      input, textarea, select,
      input:focus, textarea:focus, select:focus,
      input:focus-visible, textarea:focus-visible, select:focus-visible {
        outline: none !important;
        box-shadow: none !important;
      }
    `;
  if (!styleEl.parentNode) {
    document.head.appendChild(styleEl);
  }
} else if (APP_FONT) {
  const applyDefaultNativeFont = (Component: unknown) => {
    try {
      const comp = Component as { render?: (...args: unknown[]) => React.ReactElement };
      if (typeof comp?.render !== 'function') return;
      const origRender = comp.render;
      comp.render = function patchedRender(...args: unknown[]) {
        const origin = origRender.apply(this, args);
        if (!origin || typeof origin !== 'object') return origin;
        const props = (origin.props ?? {}) as { style?: unknown };
        return React.cloneElement(origin, {
          style: [{ fontFamily: APP_FONT }, props.style],
        } as Record<string, unknown>);
      };
    } catch {
      // Safe fallback if native renderer is frozen
    }
  };
  applyDefaultNativeFont(Text);
  applyDefaultNativeFont(TextInput);
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately.
registerRootComponent(App);
