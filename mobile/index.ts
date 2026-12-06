import React from 'react';
import { Platform, Text, TextInput } from 'react-native';
import { registerRootComponent } from 'expo';

import { APP_FONT } from './src/theme';
import App from './App';

// Enforce Times New Roman for Guest Heritage UI while allowing Admin Studio
// to use a clean modern sans-serif dashboard font (Be Vietnam Pro / Inter / System),
// and inject Sunlit Pearl Ivory (#FAF9F5) + Pure White (#FFFFFF) + Luminous Emerald (#166E53) Web polish.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.title = 'Smart Heritage Guide — Sài Gòn · Di Sản';

  const faviconId = 'shg-brand-favicon';
  const faviconSvg = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <rect width="64" height="64" rx="16" fill="#166E53"/>
      <path d="M17 50V30C17 21.7 23.7 15 32 15C40.3 15 47 21.7 47 30V50" fill="none" stroke="#FFFFFF" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M13 50H51" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M32 21C33.8 27.6 36.4 30.2 43 32C36.4 33.8 33.8 36.4 32 43C30.2 36.4 27.6 33.8 21 32C27.6 30.2 30.2 27.6 32 21Z" fill="#F4B942"/>
      <circle cx="32" cy="32" r="2.3" fill="#FFFFFF"/>
    </svg>`
  );
  let iconLink = document.getElementById(faviconId) as HTMLLinkElement | null;
  if (!iconLink) {
    iconLink = document.createElement('link');
    iconLink.id = faviconId;
    iconLink.rel = 'icon';
    iconLink.type = 'image/svg+xml';
    document.head.appendChild(iconLink);
  }
  iconLink.href = `data:image/svg+xml,${faviconSvg}`;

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
        background-color: #FAF9F5;
        color: #142E26;
        font-family: "Times New Roman", Times, serif;
        -webkit-font-smoothing: antialiased;
        -moz-osx-font-smoothing: grayscale;
      }
      ::selection {
        background-color: #E8F5EF;
        color: #115740;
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
      [data-shg-card="true"] {
        transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1),
                    box-shadow 260ms cubic-bezier(0.22, 1, 0.36, 1),
                    border-color 220ms ease;
      }
      [data-shg-card="true"]:hover {
        transform: translateY(-2px);
        box-shadow: 0 12px 30px rgba(20, 46, 38, 0.08), 0 0 0 1px rgba(22, 110, 83, 0.28);
      }
      [data-shg-card="true"] [data-shg-media="true"] img {
        transition: transform 360ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      [data-shg-card="true"]:hover [data-shg-media="true"] img {
        transform: scale(1.03);
      }
      @media (prefers-reduced-motion: reduce) {
        [data-shg-card="true"],
        [data-shg-card="true"] [data-shg-media="true"] img {
          transition: none !important;
          transform: none !important;
        }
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

registerRootComponent(App);
