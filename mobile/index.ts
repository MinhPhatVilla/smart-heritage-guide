import { Platform } from 'react-native';
import { registerRootComponent } from 'expo';

import App from './App';

// Use bundled Be Vietnam Pro for Guest Heritage UI and Admin Studio,
// and inject Sunlit Pearl Ivory (#FAF9F5) + Pure White (#FFFFFF) + Luminous Emerald (#166E53) Web polish.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.title = 'DiGo — Khám phá di sản Việt';

  // Expo serves the original DiGo light mark via web.favicon in app.json.

  const styleId = 'shg-be-vietnam-pro-styles';
  const styleEl =
    (document.getElementById(styleId) as HTMLStyleElement | null) ||
    document.createElement('style');
  styleEl.id = styleId;
  styleEl.textContent = `
      html, body, #root {
        background-color: #FAF9F5;
        color: #142E26;
        font-family: "Be Vietnam Pro", system-ui, sans-serif;
        -webkit-font-smoothing: antialiased;
        -moz-osx-font-smoothing: grayscale;
      }
      ::selection {
        background-color: #E8F5EF;
        color: #115740;
      }
      body:not([data-admin-workspace="true"]) * {
        font-family: "Be Vietnam Pro", system-ui, sans-serif !important;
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

      /* ===== DiGo Web Home: Sharp Architectural Motion & Interaction System ===== */
      [data-digo-reveal] {
        will-change: transform, opacity, clip-path;
        transition:
          opacity 820ms cubic-bezier(0.16, 1, 0.3, 1),
          transform 880ms cubic-bezier(0.16, 1, 0.3, 1),
          clip-path 960ms cubic-bezier(0.16, 1, 0.3, 1);
      }
      [data-digo-reveal="up"] {
        opacity: 0;
        transform: translate3d(0, 48px, 0);
      }
      [data-digo-reveal="down"] {
        opacity: 0;
        transform: translate3d(0, -36px, 0);
      }
      [data-digo-reveal="left"] {
        opacity: 0;
        transform: translate3d(-68px, 0, 0);
      }
      [data-digo-reveal="right"] {
        opacity: 0;
        transform: translate3d(68px, 0, 0);
      }
      [data-digo-reveal="curtain"] {
        opacity: 0.15;
        clip-path: inset(0 0 100% 0);
        transform: translate3d(0, 22px, 0) scale(1.05);
      }
      [data-digo-reveal="curtain-h"] {
        opacity: 0.15;
        clip-path: inset(0 100% 0 0);
        transform: translate3d(-28px, 0, 0);
      }
      [data-digo-reveal="line"] {
        opacity: 0;
        transform-origin: left center;
        transform: scaleX(0);
      }
      [data-digo-reveal][data-digo-visible="true"] {
        opacity: 1;
        clip-path: inset(0 0 0 0);
        transform: translate3d(0, 0, 0) scale(1);
      }
      [data-digo-reveal="line"][data-digo-visible="true"] {
        opacity: 1;
        transform: scaleX(1);
      }

      /* Staggered choreography delays */
      [data-digo-delay="1"] { transition-delay: 80ms; }
      [data-digo-delay="2"] { transition-delay: 160ms; }
      [data-digo-delay="3"] { transition-delay: 240ms; }
      [data-digo-delay="4"] { transition-delay: 320ms; }
      [data-digo-delay="5"] { transition-delay: 400ms; }
      [data-digo-delay="6"] { transition-delay: 480ms; }

      /* Sharp architectural cards with top emerald sweep bar & image glide */
      [data-digo-arch-card="true"] {
        position: relative;
        cursor: pointer;
        transition:
          transform 420ms cubic-bezier(0.16, 1, 0.3, 1),
          box-shadow 420ms cubic-bezier(0.16, 1, 0.3, 1),
          border-color 300ms ease,
          background-color 300ms ease;
      }
      [data-digo-arch-card="true"]::before {
        content: "";
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 3px;
        background-color: #166E53;
        transform: scaleX(0);
        transform-origin: left center;
        transition: transform 420ms cubic-bezier(0.16, 1, 0.3, 1);
        z-index: 5;
        pointer-events: none;
      }
      [data-digo-arch-card="true"]:hover {
        transform: translate3d(0, -5px, 0);
        border-color: #166E53 !important;
        box-shadow: 0 20px 44px rgba(20, 46, 38, 0.10);
      }
      [data-digo-arch-card="true"]:hover::before {
        transform: scaleX(1);
      }
      [data-digo-arch-card="true"]:active {
        transform: translate3d(0, -1px, 0) scale(0.992);
        transition-duration: 120ms;
      }
      [data-digo-arch-card="true"] [data-digo-media="true"] img,
      [data-digo-photo-frame="true"] img {
        transition: transform 720ms cubic-bezier(0.16, 1, 0.3, 1);
      }
      [data-digo-arch-card="true"]:hover [data-digo-media="true"] img,
      [data-digo-photo-frame="true"]:hover img {
        transform: scale(1.07);
      }
      [data-digo-arch-card="true"] [data-digo-arrow="true"],
      [data-digo-btn] [data-digo-arrow="true"] {
        transition: transform 340ms cubic-bezier(0.16, 1, 0.3, 1);
      }
      [data-digo-arch-card="true"]:hover [data-digo-arrow="true"],
      [data-digo-btn]:hover [data-digo-arrow="true"] {
        transform: translate3d(6px, 0, 0);
      }

      /* Architectural curtain-sweep buttons */
      [data-digo-btn] {
        position: relative;
        overflow: hidden;
        cursor: pointer;
        transition:
          transform 300ms cubic-bezier(0.16, 1, 0.3, 1),
          box-shadow 340ms cubic-bezier(0.16, 1, 0.3, 1),
          border-color 280ms ease,
          background-color 280ms ease;
      }
      [data-digo-btn]::before {
        content: "";
        position: absolute;
        inset: 0;
        transform: translate3d(-101%, 0, 0);
        transition: transform 420ms cubic-bezier(0.16, 1, 0.3, 1);
        z-index: 0;
        pointer-events: none;
      }
      [data-digo-btn] > * {
        position: relative;
        z-index: 1;
      }
      [data-digo-btn="primary"]::before {
        background-color: #115740;
      }
      [data-digo-btn="primary"]:hover {
        transform: translate3d(0, -2px, 0);
        box-shadow: 0 14px 28px rgba(17, 87, 64, 0.24);
      }
      [data-digo-btn="primary"]:hover::before {
        transform: translate3d(0, 0, 0);
      }
      [data-digo-btn="outline"]::before {
        background-color: #E8F5EF;
      }
      [data-digo-btn="outline"]:hover {
        transform: translate3d(0, -2px, 0);
        border-color: #166E53 !important;
        box-shadow: 0 10px 24px rgba(20, 46, 38, 0.08);
      }
      [data-digo-btn="outline"]:hover::before {
        transform: translate3d(0, 0, 0);
      }
      [data-digo-btn]:active {
        transform: translate3d(0, 0, 0) scale(0.975);
        transition-duration: 100ms;
      }

      /* Architectural sliding underline links */
      [data-digo-link="true"] {
        position: relative;
        cursor: pointer;
        transition: color 240ms ease;
      }
      [data-digo-link="true"]::after {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 2px;
        background-color: #166E53;
        transform: scaleX(0);
        transform-origin: left center;
        transition: transform 340ms cubic-bezier(0.16, 1, 0.3, 1);
      }
      [data-digo-link="true"]:hover::after,
      [data-digo-link="true"][data-digo-active="true"]::after {
        transform: scaleX(1);
      }

      /* Floating plaques gentle hover glide */
      [data-digo-plaque="true"] {
        transition: transform 380ms cubic-bezier(0.16, 1, 0.3, 1),
                    box-shadow 380ms cubic-bezier(0.16, 1, 0.3, 1);
      }
      [data-digo-plaque="true"]:hover {
        transform: translate3d(6px, -2px, 0);
        box-shadow: 0 16px 32px rgba(20, 46, 38, 0.12);
      }

      /* ===== DiGo Seamless Full-Bleed Hero & Continuous Slow Logo Drawing ===== */
      @keyframes digoKenBurns {
        0% {
          transform: scale(1.06) translate3d(0, 0, 0);
        }
        100% {
          transform: scale(1.15) translate3d(-1.4%, -1.0%, 0);
        }
      }
      @keyframes digoDrawLoop {
        0% {
          stroke-dashoffset: 680;
          opacity: 0;
        }
        6% {
          opacity: 1;
        }
        38% {
          stroke-dashoffset: 0;
          opacity: 1;
        }
        76% {
          stroke-dashoffset: 0;
          opacity: 1;
        }
        92% {
          stroke-dashoffset: -680;
          opacity: 0.08;
        }
        100% {
          stroke-dashoffset: -680;
          opacity: 0;
        }
      }
      @keyframes digoDrawPulse {
        0%, 100% {
          opacity: 0.28;
          transform: scale(0.99);
        }
        50% {
          opacity: 0.58;
          transform: scale(1.03);
        }
      }
      [data-digo-hero-backdrop="true"] img {
        filter: blur(10px) saturate(1.04);
        animation: digoKenBurns 26s ease-in-out infinite alternate;
        will-change: transform;
      }
      [data-digo-hero-veil="true"] {
        background:
          linear-gradient(
            90deg,
            rgba(250, 249, 245, 0.94) 0%,
            rgba(250, 249, 245, 0.88) 46%,
            rgba(250, 249, 245, 0.62) 76%,
            rgba(250, 249, 245, 0.56) 100%
          ),
          linear-gradient(
            180deg,
            rgba(250, 249, 245, 0.15) 0%,
            rgba(250, 249, 245, 0.0) 68%,
            rgba(250, 249, 245, 1) 100%
          );
      }
      [data-digo-logo-stage="true"] svg .digo-stroke {
        stroke-dasharray: 680;
        stroke-dashoffset: 680;
        animation: digoDrawLoop 7.6s cubic-bezier(0.22, 1, 0.36, 1) infinite;
      }
      [data-digo-logo-stage="true"] svg .digo-stroke-1 { animation-delay: 0.00s; }
      [data-digo-logo-stage="true"] svg .digo-stroke-2 { animation-delay: 0.28s; }
      [data-digo-logo-stage="true"] svg .digo-stroke-3 { animation-delay: 0.56s; }
      [data-digo-logo-stage="true"] svg .digo-stroke-4 { animation-delay: 0.86s; }
      [data-digo-logo-stage="true"] svg .digo-stroke-5 { animation-delay: 1.18s; }
      [data-digo-logo-stage="true"] svg .digo-stroke-6 { animation-delay: 1.50s; }
      [data-digo-logo-stage="true"] svg .digo-guide-ring {
        animation: digoDrawPulse 5.4s ease-in-out infinite;
        transform-origin: center;
      }

      @media (prefers-reduced-motion: reduce) {
        [data-shg-card="true"],
        [data-shg-card="true"] [data-shg-media="true"] img,
        [data-digo-reveal],
        [data-digo-arch-card="true"],
        [data-digo-arch-card="true"]::before,
        [data-digo-arch-card="true"] [data-digo-media="true"] img,
        [data-digo-photo-frame="true"] img,
        [data-digo-btn],
        [data-digo-btn]::before,
        [data-digo-link="true"]::after,
        [data-digo-plaque="true"],
        [data-digo-hero-backdrop="true"] img,
        [data-digo-logo-stage="true"] svg .digo-stroke {
          transition: none !important;
          animation: none !important;
          transform: none !important;
          clip-path: none !important;
          stroke-dashoffset: 0 !important;
          opacity: 1 !important;
        }
      }
    `;
  if (!styleEl.parentNode) {
    document.head.appendChild(styleEl);
  }
}

registerRootComponent(App);
