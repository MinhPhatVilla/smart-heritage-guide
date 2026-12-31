import { ArrowLeft } from 'lucide-react-native';
import { TripText } from './TripText';
import { tripLabel } from '../services/trip';
import { Text, TextInput } from './Typography';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  AlertTriangle,
  ArrowUp,
  Bike,
  Box,
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  ExternalLink,
  Flag,
  Footprints,
  Globe,
  KeyRound,
  Layers,
  LocateFixed,
  MapPin,
  Maximize2,
  MessageSquareText,
  Moon,
  Navigation,
  Play,
  Plus,
  ShieldAlert,
  Star,
  Sun,
  Sunrise,
  Sunset,
  Utensils,
  Volume2,
  Waves,
  X,
} from 'lucide-react-native';
import {
  HAZARD_SEVERITY_META,
  HAZARD_SOURCE_LABELS,
  HAZARD_TYPE_META,
  HazardSeverity,
  HazardType,
  MapHazardItem,
} from '../types/hazards';
import {
  fetchActiveHazards,
  findHazardsOnRoute,
} from '../services/hazardsService';
import { getApiBaseUrl } from '../services/apiClient';
import { WeatherSnapshot } from '../services/weatherService';
import {
  HeritageSite,
  NearbyRestaurant,
  RouteStep,
  SupportedLanguage,
  TRAVEL_MODE_OPTIONS,
  TravelMode,
  VisitedSiteRecord,
  WalkingRouteResult,
} from '../types/heritage';
import {
  calculateDistanceMeters,
  estimateWalkingSeconds,
  formatDistance,
  formatTravelDuration,
  formatWalkingDuration,
} from '../utils/geoUtils';
import { getOptimizedThumbUrl, mapPhotoSources, PHOTO_PIN_CSS, PHOTO_PIN_SCRIPT } from '../utils/imageUtils';
import {
  BaseMapStyle,
  MAPBOX_TOKEN_STORAGE_KEY,
  SATELLITE_STYLES,
  MapTileConfig,
  MapboxLightPreset,
  buildOsmWalkingUrl,
  getAvailableMapStyles,
  getDefaultMapStyle,
  getLightPresetLabel,
  getRealtimeLightPreset,
  getTileConfig,
  isValidMapboxPublicToken,
  resolveMapboxAccessToken,
} from '../services/mapTiles';
import {
  HCMC_BOUNDARY_RINGS,
  HCMC_FOCUS_BOUNDS,
  HCMC_MAX_BOUNDS,
  HCMC_MIN_ZOOM,
  VIETNAM_BOUNDARY_RINGS,
  VIETNAM_FOCUS_BOUNDS,
  VIETNAM_MAX_BOUNDS,
  VIETNAM_MIN_ZOOM,
} from '../data/vietnamMapBounds';
import { COLORS, RADII, SERIF_FONT, SHADOWS, SPACING } from '../theme';

import type { RestaurantSelection } from '../utils/mapSearch';

export interface MapExplorerProps {
  restaurants?: RestaurantSelection[];
  focusedRestaurant?: RestaurantSelection | null;
  setFocusedRestaurant?: (selection: RestaurantSelection | null) => void;
  userLocation: [number, number];
  userHeading?: number | null;
  sites: HeritageSite[];
  itineraryOrder?: ReadonlyMap<string, number>;
  selectedSiteId?: string | null;
  visitedRecords: VisitedSiteRecord[];
  selectedLanguage: SupportedLanguage;
  activeRoute: WalkingRouteResult | null;
  travelMode?: TravelMode;
  onChangeTravelMode?: (mode: TravelMode) => void;
  isRoutingLoading?: boolean;
  activeWalkSeconds: number;
  isSimulatingWalk: boolean;
  searchRadiusMeters: number;
  focusHcmcOnly?: boolean;
  isVisible?: boolean;
  onToggleFocusHcmcOnly?: (next: boolean) => void;
  onSelectSite: (site: HeritageSite) => void;
  onStartRouteToSite: (site: HeritageSite) => void;
  onStartRouteToRestaurant?: (
    restaurant: NearbyRestaurant,
    parentSite: HeritageSite
  ) => void;
  onSimulateWalkAlongRoute: () => void;
  onFinishWalkAndCheckIn: () => void;
  onCancelRoute: () => void;
  onBack?: () => void;
  onCameraChange?: (view: { lat: number; lng: number; zoom: number }, dragged: boolean) => void;
  radiusCenter?: [number, number];
  onMoveUserLocation: (lat: number, lng: number) => void;
  onDetectRealGps?: () => void;
  onOpenGlobalAiChat?: () => void;
  externalFocusTarget?: {
    lat: number;
    lng: number;
    zoom?: number;
    seq: number;
  } | null;
  hideInternalSitePreview?: boolean;
  onPinSelectSite?: (site: HeritageSite | null) => void;
  topLeftOverlayOffset?: number;
  topLeftOverlayLeft?: number;
  topRightOverlayOffset?: number;
  bottomRightOverlayOffset?: number;
  showRestaurantsOverride?: boolean;
  onToggleRestaurantsOverride?: (next: boolean) => void;
  weather?: WeatherSnapshot | null;
  hazardRefreshNonce?: number;
}

interface SerializedHazardPayload {
  id: string;
  hazardType: HazardType;
  severity: HazardSeverity;
  title: string;
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  polygonCoords: [number, number][];
  verified: boolean;
  reportCount: number;
  source: string;
}

interface SerializedSiteMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  coverImage: string;
  photos: string[];
  stopNumber?: number;
  landmark: boolean;
  index: number;
  isVisited: boolean;
  isSelected: boolean;
}

interface RestaurantMarker {
  siteId: string;
  id: string;
  lat: number;
  lng: number;
  rating: number;
  source?: NearbyRestaurant['source'];
}

interface MapStatePayload {
  radiusCenter?: [number, number];
  tileConfig: MapTileConfig;
  is3D: boolean;
  lightPreset: MapboxLightPreset;
  selectedLanguage: SupportedLanguage;
  userLocation: [number, number];
  userHeading: number | null;
  followNav: boolean;
  isSimulatingWalk: boolean;
  searchRadiusMeters: number;
  focusHcmcOnly: boolean;
  sites: SerializedSiteMarker[];
  restaurants: RestaurantMarker[];
  showRestaurants: boolean;
  showTraffic: boolean;
  showHazards: boolean;
  hazards: SerializedHazardPayload[];
  route: {
    key: string;
    origin: [number, number];
    coordinates: [number, number][];
    destination: [number, number];
    targetName: string;
    destinationSite?: SerializedSiteMarker;
  } | null;
}

type MapCommand =
  | { type: 'FIT_ALL' }
  | { type: 'CENTER_USER' }
  | { type: 'RECENTER_NAV' }
  | { type: 'ZOOM_IN' }
  | { type: 'ZOOM_OUT' }
  | { type: 'SET_3D'; enabled: boolean }
  | { type: 'SET_LIGHT'; preset: MapboxLightPreset }
  | { type: 'FIT_SCOPE'; focusHcmcOnly: boolean }
  | { type: 'FLY_TO'; lat: number; lng: number; zoom?: number; focusSite?: boolean }
  | { type: 'RESIZE' }
  | {
      type: 'UPDATE_USER';
      radiusCenter?: [number, number];
      userLocation: [number, number];
      userHeading: number | null;
      followNav: boolean;
      isSimulatingWalk: boolean;
      searchRadiusMeters: number;
    };

type MapBridgeIncomingMessage =
  | { source: 'shg-map'; mapId: string; type: 'CAMERA'; lat: number; lng: number; zoom: number; dragged: boolean }
  | { source: 'shg-map'; mapId: string; type: 'MAP_READY'; engine?: string }
  | { source: 'shg-map'; mapId: string; type: 'MAP_VISUAL_READY'; engine?: string }
  | { source: 'shg-map'; mapId: string; type: 'HAZARD_CLICK'; hazardId: string }
  | { source: 'shg-map'; mapId: string; type: 'MAPBOX_AUTH_ERROR'; message?: string }
  | { source: 'shg-map'; mapId: string; type: 'NAV_FOLLOW_CHANGED'; following: boolean }
  | { source: 'shg-map'; mapId: string; type: 'SITE_CLICK'; siteId: string }
  | {
      source: 'shg-map';
      mapId: string;
      type: 'RESTAURANT_CLICK';
      restaurantId: string;
      siteId: string;
    }
  | {
      source: 'shg-map';
      mapId: string;
      type: 'MAP_LONG_PRESS';
      lat: number;
      lng: number;
      placeName?: string;
      placeCategory?: string;
    }
  | { source: 'shg-map'; mapId: string; type: 'OUTSIDE_VN_CLICK'; lat: number; lng: number };

/**
 * Trình dựng bản đồ hợp nhất:
 * - Khi có Mapbox Public Token (`pk.`) => chạy **Mapbox GL JS v3.7.0** (Mapbox Standard 3D, ánh sáng Ngày/Hoàng hôn/Đêm, Streets v12, Satellite Streets v12, Outdoors v12).
 * - Khi chưa có token => chạy **MapLibre GL JS + OpenStreetMap Vector 3D** (miễn phí, không cần key), kèm tự động dự phòng sang Leaflet OSM HOT nếu thiết bị thiếu WebGL.
 */
function buildExplorerMapHtml(
  mapId: string,
  initialCenter: [number, number],
  initialTile: MapTileConfig,
  mapboxToken: string,
  initialFocusHcmcOnly: boolean,
  initialLightPreset: MapboxLightPreset,
  trafficTileUrl: string
): string {
  const useMapboxEngine = Boolean(mapboxToken);
  const safeMapId = JSON.stringify(mapId);
  const safeCenter = JSON.stringify(initialCenter);
  const safeTile = JSON.stringify(initialTile);
  const safeMapboxToken = JSON.stringify(mapboxToken);
  const safeTrafficTileUrl = JSON.stringify(trafficTileUrl);
  const safeInitialFocusHcmc = JSON.stringify(initialFocusHcmcOnly);
  const safeInitialLightPreset = JSON.stringify(initialLightPreset);
  const initialCanvasBg =
    initialLightPreset === 'night'
      ? '#0E121B'
      : initialLightPreset === 'dusk'
        ? '#EDE7DC'
        : '#FAF9F5';
  const safeVietnamBounds = JSON.stringify(VIETNAM_MAX_BOUNDS);
  const safeVietnamFocusBounds = JSON.stringify(VIETNAM_FOCUS_BOUNDS);
  const safeVietnamMinZoom = JSON.stringify(VIETNAM_MIN_ZOOM);
  const safeVietnamRings = JSON.stringify(VIETNAM_BOUNDARY_RINGS);
  const safeHcmcBounds = JSON.stringify(HCMC_MAX_BOUNDS);
  const safeHcmcFocusBounds = JSON.stringify(HCMC_FOCUS_BOUNDS);
  const safeHcmcMinZoom = JSON.stringify(HCMC_MIN_ZOOM);
  const safeHcmcRings = JSON.stringify(HCMC_BOUNDARY_RINGS);

  const glCssUrl = useMapboxEngine
    ? 'https://api.mapbox.com/mapbox-gl-js/v3.10.0/mapbox-gl.css'
    : 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css';
  const glJsUrl = useMapboxEngine
    ? 'https://api.mapbox.com/mapbox-gl-js/v3.10.0/mapbox-gl.js'
    : 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js';

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="preconnect" href="${useMapboxEngine ? 'https://api.mapbox.com' : 'https://tiles.openfreemap.org'}" crossorigin />
  <link rel="dns-prefetch" href="https://upload.wikimedia.org" />
  <link rel="dns-prefetch" href="https://cdn.jsdelivr.net" />
  <link rel="stylesheet" href="${glCssUrl}" />
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body, #map {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: ${initialCanvasBg};
      overflow: hidden;
      touch-action: none;
      overscroll-behavior: none;
      -webkit-user-select: none;
      user-select: none;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
    }
    #map, .mapboxgl-canvas, .maplibregl-canvas {
      transform: translate3d(0, 0, 0);
      will-change: transform;
    }
    .mapboxgl-marker, .maplibregl-marker {
      position: absolute !important;
      top: 0 !important;
      left: 0 !important;
      will-change: transform;
    }
    .mapboxgl-map, .maplibregl-map, .leaflet-container {
      background: ${initialCanvasBg};
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
    }
    .mapboxgl-ctrl-attrib, .maplibregl-ctrl-attrib {
      font-size: 9px !important;
      background: rgba(250, 249, 246, 0.78) !important;
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      color: #8A877F !important;
      border-radius: 10px 0 0 0;
      padding: 1px 6px !important;
    }
    .mapboxgl-ctrl-scale, .maplibregl-ctrl-scale {
      background: rgba(250, 249, 246, 0.86) !important;
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      border: 1.5px solid rgba(20, 20, 19, 0.38) !important;
      border-top: none !important;
      color: #57554F !important;
      font-size: 9.5px !important;
      font-weight: 600 !important;
      padding: 0 6px !important;
      border-radius: 0 0 4px 4px;
      box-shadow: 0 2px 6px rgba(20, 20, 19, 0.06);
    }
    .mapboxgl-ctrl-bottom-left, .maplibregl-ctrl-bottom-left {
      left: 12px !important;
      bottom: 12px !important;
    }
    @keyframes shgGpsPulse {
      0% { transform: scale(0.8); opacity: 0.78; }
      70% { transform: scale(2.35); opacity: 0; }
      100% { transform: scale(2.35); opacity: 0; }
    }
    .shg-gps-ring {
      position: absolute;
      width: 20px;
      height: 20px;
      border-radius: 9999px;
      background: rgba(0, 122, 255, 0.34);
      animation: shgGpsPulse 2s ease-out infinite;
    }
    .shg-pin-badge {
      transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.2s ease;
      transform-origin: bottom center;
    }
    .shg-pin-badge:hover {
      transform: translateY(-2px) scale(1.06);
    }
    .shg-pin-badge:active {
      transform: scale(0.94);
    }
    .shg-teardrop-shadow {
      width: 14px;
      height: 4px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.24);
      filter: blur(1.5px);
      margin-top: -1px;
    }
    .shg-dest-pulse {
      position: absolute;
      width: 34px;
      height: 34px;
      border-radius: 9999px;
      background: rgba(22, 110, 83, 0.30);
      animation: shgGpsPulse 1.8s ease-out infinite;
    }
    .custom-user-marker,
    .custom-heritage-marker,
    .custom-restaurant-marker,
    .custom-dest-marker {
      background: transparent !important;
      border: none !important;
    }
    ${PHOTO_PIN_CSS}
    .digo-choices {
      position: absolute; left: 50%; top: 38%; transform: translate(-50%,-50%); z-index: 950;
      width: min(270px, 72vw); max-height: 32vh; overflow-y: auto; border-radius: 16px;
      background: white; box-shadow: 0 6px 24px #173e3238;
    }
    .digo-choices button {
      width: 100%; padding: 12px; background: transparent; border: 0; border-bottom: 1px solid #e5eee9;
      font: 600 13px/1.4 system-ui, sans-serif; color: #104c3b; cursor: pointer;
    }
    .digo-choices button:hover { background: #eaf5ef; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="${glJsUrl}"></script>
  <script>
    (function() {
      var MAP_ID = ${safeMapId};
      var INITIAL_CENTER = ${safeCenter}; // [lat, lng]
      var TRAFFIC_TILE_URL = ${safeTrafficTileUrl};
      var INITIAL_TILE = ${safeTile};
      var MAPBOX_TOKEN = ${safeMapboxToken};
      var USE_MAPBOX = Boolean(MAPBOX_TOKEN);
      var INITIAL_FOCUS_HCMC = ${safeInitialFocusHcmc};
      var INITIAL_LIGHT_PRESET = ${safeInitialLightPreset};
      var VIETNAM_MAX_BOUNDS = ${safeVietnamBounds};
      var VIETNAM_FOCUS_BOUNDS = ${safeVietnamFocusBounds};
      var VIETNAM_MIN_ZOOM = ${safeVietnamMinZoom};
      var VIETNAM_BOUNDARY_RINGS = ${safeVietnamRings};
      var HCMC_MAX_BOUNDS = ${safeHcmcBounds};
      var HCMC_FOCUS_BOUNDS = ${safeHcmcFocusBounds};
      var HCMC_MIN_ZOOM = ${safeHcmcMinZoom};
      var HCMC_BOUNDARY_RINGS = ${safeHcmcRings};

      function ringSignedArea(ring) {
        var area = 0;
        for (var i = 0; i < ring.length - 1; i++) {
          area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
        }
        return area / 2;
      }

      function normalizeRing(ring, wantClockwise) {
        var copy = ring.slice();
        var isCw = ringSignedArea(copy) < 0;
        if (isCw !== wantClockwise) copy.reverse();
        return copy;
      }

      function buildInverseMaskGeoJson(rings) {
        // Outer world cover (CCW), inner cutouts (CW) — covers all surrounding regions cleanly at every zoom
        var outerWorld = [[60, -25], [160, -25], [160, 50], [60, 50], [60, -25]];
        var holes = rings.map(function(r) { return normalizeRing(r, true); });
        return {
          type: 'FeatureCollection',
          features: [{
            type: 'Feature',
            geometry: {
              type: 'Polygon',
              coordinates: [normalizeRing(outerWorld, false)].concat(holes)
            },
            properties: { role: 'spotlight-dim-mask' }
          }]
        };
      }

      var OUTSIDE_VN_DEV_LABELS_GEOJSON = {
        type: 'FeatureCollection',
        features: [
          [105.45, 11.45],
          [104.55, 10.75],
          [106.15, 12.75],
          [104.60, 12.30],
          [105.75, 15.10],
          [104.55, 17.65],
          [102.55, 19.70],
          [101.20, 21.85],
          [105.50, 23.95],
          [108.55, 22.85],
          [101.60, 9.20],
          [113.40, 19.80],
          [116.80, 13.50],
          [109.50, 5.80],
          [103.30, 14.00]
        ].map(function(coord) {
          return {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: coord },
            properties: { label: 'Đang phát triển' }
          };
        })
      };

      function buildBorderGeoJson(rings) {
        return {
          type: 'FeatureCollection',
          features: rings.map(function(ring) {
            return {
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: ring },
              properties: { role: 'spotlight-border' }
            };
          })
        };
      }

      function postToHost(payload) {
        try {
          var msg = JSON.stringify(Object.assign({ source: 'shg-map', mapId: MAP_ID }, payload));
          if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
            window.ReactNativeWebView.postMessage(msg);
          } else if (window.parent && window.parent !== window && typeof window.parent.postMessage === 'function') {
            window.parent.postMessage(msg, '*');
          }
        } catch (err) {}
      }

      function escapeHtml(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function expandSubdomainUrls(template, subdomains) {
        if (!template) return [];
        if (template.indexOf('{s}') === -1) return [template];
        return (subdomains || 'abc').split('').map(function(s) {
          return template.replace('{s}', s);
        });
      }

      function createCircleGeoJson(centerLngLat, radiusMeters, steps) {
        var count = steps || 64;
        var coords = [];
        var km = radiusMeters / 1000;
        var distanceX = km / (111.320 * Math.cos((centerLngLat[1] * Math.PI) / 180));
        var distanceY = km / 110.574;
        for (var i = 0; i <= count; i++) {
          var theta = (i / count) * (2 * Math.PI);
          coords.push([
            centerLngLat[0] + distanceX * Math.cos(theta),
            centerLngLat[1] + distanceY * Math.sin(theta)
          ]);
        }
        return {
          type: 'FeatureCollection',
          features: [{
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: [coords] },
            properties: {}
          }]
        };
      }

      function buildRasterStyleJson(tileCfg) {
        var sources = {
          'osm-raster': {
            type: 'raster',
            tiles: expandSubdomainUrls(tileCfg.url, tileCfg.subdomains),
            tileSize: 256,
            maxzoom: tileCfg.maxZoom || 19,
            attribution: tileCfg.attribution || ''
          }
        };
        var layers = [{
          id: 'osm-raster-layer',
          type: 'raster',
          source: 'osm-raster',
          minzoom: 0,
          maxzoom: 22
        }];
        if (tileCfg.renderMode === 'hybrid' && tileCfg.overlayUrl) {
          sources['hybrid-labels'] = {
            type: 'raster',
            tiles: expandSubdomainUrls(tileCfg.overlayUrl, 'abc'),
            tileSize: 256,
            maxzoom: 19
          };
          layers.push({
            id: 'hybrid-labels-layer',
            type: 'raster',
            source: 'hybrid-labels',
            minzoom: 0,
            maxzoom: 22,
            paint: { 'raster-opacity': 0.96 }
          });
        }
        return {
          version: 8,
          glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
          sources: sources,
          layers: layers
        };
      }

      function resolveGlStyle(tileCfg) {
        if (USE_MAPBOX && tileCfg.renderMode === 'mapbox' && tileCfg.mapboxStyleUrl) {
          return tileCfg.mapboxStyleUrl;
        }
        if (tileCfg.renderMode === 'vector' && tileCfg.vectorStyleUrl) {
          return tileCfg.vectorStyleUrl;
        }
        return buildRasterStyleJson(tileCfg);
      }

      ${PHOTO_PIN_SCRIPT}
      var satelliteStyles = ${JSON.stringify(SATELLITE_STYLES)};
      function usePhotos(tile) {
        return satelliteStyles.indexOf(tile.id) < 0;
      }

      // The two engines share layout in screen pixels, including tilted 3D views.
      // Map-native markers keep their true anchor during a pan, rotation or zoom.
      function createPhotoLayer(map, gl) {
        var root = map.getContainer();
        var markers = new Map();
        var sites = [];
        var user;
        var menu;
        var pending = false;
        var measure = document.createElement('canvas').getContext('2d');
        measure.font = '700 12px system-ui, sans-serif';

        function closeMenu() {
          if (menu) menu.remove();
          menu = null;
        }
        function fly(site, zoom, selected) {
          var w = root.clientWidth, h = root.clientHeight;
          var dx = w >= 720 ? 190 : 0;
          var dy = selected && w < 720 ? Math.min(0, Math.max(215, h - 445) - h / 2) : 0;
          zoom = Math.min(map.getMaxZoom(), zoom);
          if (gl) {
            map.easeTo({ center: [site.lng, site.lat], zoom: zoom, offset: [dx, dy], duration: 430 });
          } else {
            zoom = Math.ceil(zoom);
            var p = map.project([site.lat, site.lng], zoom).subtract([dx, dy]);
            map.flyTo(map.unproject(p, zoom), zoom, { duration: .43 });
          }
        }
        function select(site) {
          closeMenu();
          postToHost({ type: 'SITE_CLICK', siteId: site.id });
          fly(site, Math.max(15.8, map.getZoom()), true);
        }
        function expand(group) {
          var zoom = map.getZoom();
          if (zoom < Math.min(18, map.getMaxZoom()) - .1) {
            var center = { lat: 0, lng: 0 };
            group.members.forEach(function(site) {
              center.lat += site.lat / group.members.length;
              center.lng += site.lng / group.members.length;
            });
            fly(center, zoom + (gl ? 1.5 : 1), false);
            return;
          }
          // Even at maximum zoom two entrances may share exactly the same coordinates.
          closeMenu();
          menu = document.createElement('div');
          menu.className = 'digo-choices';
          menu.onclick = function(e) { e.stopPropagation(); };
          group.members.forEach(function(site) {
            var option = document.createElement('button');
            option.textContent = site.label;
            option.onclick = function() { select(site); };
            menu.appendChild(option);
          });
          root.appendChild(menu);
          menu.querySelector('button').focus({ preventScroll: true });
        }
        function place(entry, size, muted) {
          var site = entry.site;
          var count = entry.members.length;
          var record = markers.get(site.id);
          if (!record) {
            var host = document.createElement('div');
            var marker;
            if (gl) {
              marker = new gl.Marker({ element: host, anchor: 'bottom' })
                .setLngLat([site.lng, site.lat]).addTo(map);
            } else {
              host.style.transform = 'translate(-50%,-100%)';
              host.style.width = 'max-content';
              marker = L.marker([site.lat, site.lng], {
                icon: L.divIcon({ className: 'custom-heritage-marker', html: host,
                  iconSize: [0, 0], iconAnchor: [0, 0] }),
                keyboard: false, zIndexOffset: site.isSelected ? 1000 : 100
              }).addTo(map);
              L.DomEvent.disableClickPropagation(host);
            }
            record = { host: host, marker: marker, lat: site.lat, lng: site.lng };
            markers.set(site.id, record);
            host.onclick = function(e) {
              e.stopPropagation();
              if (record.entry.members.length > 1) expand(record.entry);
              else select(record.entry.site);
            };
          }
          record.entry = entry;
          if (record.lat !== site.lat || record.lng !== site.lng) {
            if (gl) record.marker.setLngLat([site.lng, site.lat]);
            else record.marker.setLatLng([site.lat, site.lng]);
            record.lat = site.lat;
            record.lng = site.lng;
          }
          var photoKey = site.photos.join('|');
          var signature = JSON.stringify([site.label, photoKey, site.isSelected, site.isVisited,
            site.stopNumber, count, entry.label, entry.near, muted]);
          if (signature !== record.signature) {
            record.signature = signature;
            record.host.style.zIndex = site.isSelected ? '45' : '12';
            var previousFace = record.photoKey === photoKey && record.pin.querySelector('.digo-face');
            record.photoKey = photoKey;
            record.pin = photoPin(site, size, count, entry.label, entry.near, muted, previousFace);
            record.host.replaceChildren(record.pin);
          } else {
            record.pin.style.setProperty('--diameter', size + 'px');
          }
        }

        function layout() {
          pending = false;
          var zoom = map.getZoom();
          var size = Math.round(Math.max(36, Math.min(64, 56 + (zoom - 15.5) * 5.4)));
          var width = root.clientWidth, height = root.clientHeight;
          var points = [];
          var chosen = false;
          sites.forEach(function(site) {
            var p = gl ? map.project([site.lng, site.lat]) : map.latLngToContainerPoint([site.lat, site.lng]);
            if (p.x < -40 || p.x > width + 40 || p.y < -20 || p.y > height + 95) return;
            var dist = Math.hypot(site.lat - user[0], (site.lng - user[1]) * .982) * 111195;
            if (site.isSelected) chosen = true;
            points.push({ site: site, x: p.x, y: p.y, near: dist < 150, distance: dist,
              priority: site.isSelected ? 0 : site.stopNumber ? 1 : site.landmark ? 2 : 3,
              size: site.isSelected ? 76 : size, members: [site] });
          });
          points.sort(function(a,b) {
            return a.priority - b.priority || a.distance - b.distance || a.site.id.localeCompare(b.site.id);
          });

          var groups = [];
          points.forEach(function(p) {
            var overlap = groups.find(function(g) {
              var gap = (g.size + p.size) / 2 + (zoom < 13 ? 16 : 9);
              return Math.hypot(p.x - g.x, (p.y - p.size / 2) - (g.y - g.size / 2)) < gap;
            });
            if (!overlap) groups.push(p);
            else if (!overlap.site.isSelected) overlap.members.push(p.site);
          });

          // Reserve the photos first. Optional captions may never displace another photo.
          var occupied = groups.map(function(g) {
            var r = g.size / 2 + 5;
            return { left:g.x-r, right:g.x+r, top:g.y-g.size-13, bottom:g.y };
          });
          var visible = new Set();
          groups.forEach(function(g) {
            var s = g.site;
            if (g.members.length === 1 && (s.isSelected || zoom >= 15 || (zoom >= 13 && g.priority <= 2))) {
              var half = s.isSelected ? 104 : Math.min(72, measure.measureText(s.label).width / 2 + 10);
              var box = { left:g.x-half, right:g.x+half, top:g.y+2, bottom:g.y+44 };
              g.label = s.isSelected || (box.left > 2 && box.right < width-2 && !occupied.some(function(b) {
                return b.right > box.left && b.left < box.right && b.top < box.bottom && b.bottom > box.top;
              }));
              if (g.label) occupied.push(box);
            }
            visible.add(s.id);
            place(g, g.members.length > 1 ? (zoom < 10 ? 42 : Math.max(40, g.size)) : g.size,
              chosen && !s.isSelected);
          });
          markers.forEach(function(record, id) {
            if (!visible.has(id)) {
              record.marker.remove();
              markers.delete(id);
            }
          });
        }
        var settleTimer = null;
        var gestureActive = false;
        function schedule() {
          if (pending || gestureActive || !sites.length) return;
          pending = true;
          requestAnimationFrame(layout);
        }
        function onGestureStart() {
          gestureActive = true;
          closeMenu();
          if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
          if (typeof setPhotoLoadPaused === 'function') setPhotoLoadPaused(true);
        }
        function onGestureEnd() {
          if (settleTimer) clearTimeout(settleTimer);
          settleTimer = setTimeout(function() {
            settleTimer = null;
            gestureActive = false;
            if (typeof setPhotoLoadPaused === 'function') setPhotoLoadPaused(false);
            schedule();
          }, 110);
        }
        map.on('movestart', onGestureStart);
        map.on('zoomstart', onGestureStart);
        map.on('click', closeMenu);
        map.on('moveend', onGestureEnd);
        map.on('zoomend', onGestureEnd);
        map.on('resize', schedule);
        return {
          update: function(next, coords) {
            closeMenu();
            sites = next;
            user = coords;
            if (sites.length) schedule();
            else if (markers.size) layout();
          },
          locate: function(coords) {
            if (coords && (!user || coords[0] !== user[0] || coords[1] !== user[1])) {
              user = coords;
              schedule();
            }
          },
          fly: fly
        };
      }

      function createSiteMarkerElement(site, compactMode) {
        var el = document.createElement('div');
        el.style.cursor = 'pointer';
        el.style.zIndex = site.isSelected ? '45' : '15';
        var accent = site.isVisited ? '#157347' : '#166E53';
        var badgeText = site.isVisited ? '✓' : String(site.index);

        if (site.isSelected) {
          var shortLabel = site.label.length > 20 ? site.label.slice(0, 18) + '…' : site.label;
          var selBadgeBg = site.isVisited ? '#157347' : '#166E53';
          var selBadgeText = '#FFFFFF';
          el.style.willChange = 'transform';
          el.innerHTML = '<div class="shg-pin-badge" style="display:inline-flex;flex-direction:column;align-items:center;user-select:none;">'
            + '<div style="display:inline-flex;align-items:center;gap:7px;padding:4px 11px 4px 4px;border-radius:999px;background:rgba(255,255,255,0.97);border:2px solid #166E53;box-shadow:0 8px 22px rgba(20,46,38,0.20),0 0 0 4px rgba(22,110,83,0.20);">'
            + '<div style="width:26px;height:26px;border-radius:999px;overflow:hidden;flex-shrink:0;background:#FAF9F5;border:1px solid #B4DFCD;">'
            + '<img src="' + escapeHtml(site.coverImage) + '" alt="" style="width:26px;height:26px;object-fit:cover;display:block;" />'
            + '</div>'
            + '<span style="font-size:12px;font-weight:700;color:#142E26;letter-spacing:-0.01em;white-space:nowrap;">'
            + escapeHtml(shortLabel)
            + '</span>'
            + '<span style="display:inline-flex;align-items:center;justify-content:center;min-width:19px;height:19px;padding:0 5px;border-radius:999px;background:' + selBadgeBg + ';color:' + selBadgeText + ';font-size:10px;font-weight:700;">'
            + badgeText
            + '</span>'
            + '</div>'
            + '<div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid #166E53;margin-top:-1px;"></div>'
            + '<div class="shg-teardrop-shadow" style="width:18px;"></div>'
            + '</div>';
          return el;
        }

        if (compactMode) {
          // Clean minimalist medallion for city/province overview — zero overlap clutter
          el.innerHTML = '<div class="shg-pin-badge" style="display:inline-flex;flex-direction:column;align-items:center;user-select:none;">'
            + '<div style="position:relative;width:30px;height:30px;border-radius:999px;background:#FFFFFF;padding:2px;box-shadow:0 4px 12px rgba(20,46,38,0.16),0 1px 2px rgba(20,46,38,0.08);border:1.5px solid ' + accent + ';">'
            + '<div style="width:100%;height:100%;border-radius:999px;overflow:hidden;background:#FAF9F5;">'
            + '<img src="' + escapeHtml(site.coverImage) + '" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" />'
            + '</div>'
            + '<span style="position:absolute;bottom:-2px;right:-2px;width:9px;height:9px;border-radius:999px;background:' + accent + ';border:1.5px solid #FFFFFF;"></span>'
            + '</div>'
            + '</div>';
          return el;
        }

        // Sunlit Indochine Teardrop Photo Pin — crisp Pure White frame + Emerald badge
        el.innerHTML = '<div class="shg-pin-badge" style="display:inline-flex;flex-direction:column;align-items:center;user-select:none;">'
          + '<div style="position:relative;width:34px;height:34px;border-radius:999px;background:#FFFFFF;padding:2.5px;box-shadow:0 6px 14px rgba(20,46,38,0.16),0 1px 3px rgba(20,46,38,0.08);border:1px solid rgba(22,110,83,0.18);">'
          + '<div style="width:100%;height:100%;border-radius:999px;overflow:hidden;background:#FAF9F5;">'
          + '<img src="' + escapeHtml(site.coverImage) + '" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" />'
          + '</div>'
          + '<span style="position:absolute;bottom:-3px;right:-3px;display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 3.5px;border-radius:999px;background:' + accent + ';color:#FFFFFF;border:1.5px solid #FFFFFF;font-size:8.5px;font-weight:700;line-height:1;box-shadow:0 2px 5px rgba(20,46,38,0.18);">'
          + badgeText
          + '</span>'
          + '</div>'
          + '<div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:7px solid #FFFFFF;margin-top:-2px;filter:drop-shadow(0 2px 2px rgba(20,46,38,0.14));"></div>'
          + '<div class="shg-teardrop-shadow"></div>'
          + '</div>';
        return el;
      }

      function createClusterMarkerElement(count, allVisited) {
        var el = document.createElement('div');
        el.style.cursor = 'pointer';
        el.style.zIndex = '24';
        var bg = allVisited ? '#157347' : '#166E53';
        var borderCol = '#FFFFFF';
        var haloCol = allVisited ? 'rgba(21,115,71,0.18)' : 'rgba(22,110,83,0.22)';
        var size = count >= 15 ? 40 : (count >= 6 ? 36 : 32);
        el.innerHTML = '<div class="shg-pin-badge" style="display:inline-flex;align-items:center;justify-content:center;width:' + size + 'px;height:' + size + 'px;border-radius:999px;background:' + bg + ';color:#FFFFFF;border:2.2px solid ' + borderCol + ';box-shadow:0 6px 16px rgba(20,46,38,0.20),0 0 0 4px ' + haloCol + ';font-size:12px;font-weight:800;letter-spacing:-0.02em;user-select:none;">'
          + String(count)
          + '</div>';
        return el;
      }

      function createRestaurantMarkerElement(res, asDot) {
        var el = document.createElement('div');
        el.style.cursor = 'pointer';
        el.style.zIndex = '9';
        var isOverture = res.source === 'overture';
        var starColor = isOverture ? '#D99B26' : '#166E53';
        if (asDot) {
          el.innerHTML = '<div class="shg-pin-badge" style="width:11px;height:11px;border-radius:999px;background:' + starColor + ';border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(20,46,38,0.20);"></div>';
          return el;
        }
        // Bright Pure White Glass Pill for eateries
        el.innerHTML = '<div class="shg-pin-badge" style="display:inline-flex;align-items:center;gap:3px;padding:2.5px 7px;border-radius:999px;background:rgba(255,255,255,0.96);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:#142E26;border:1px solid #E2E8E4;box-shadow:0 3px 9px rgba(20,46,38,0.12),0 1px 2px rgba(20,46,38,0.06);font-size:9.5px;font-weight:700;letter-spacing:-0.01em;white-space:nowrap;">'
          + '<span style="color:#D99B26;font-size:9px;line-height:1;">★</span>'
          + '<span>' + Number(res.rating).toFixed(1) + '</span>'
          + '</div>';
        return el;
      }

      function routeBottomInset() {
        return Math.min(340, Math.floor(window.innerHeight * 0.48));
      }

      // Observe pointer events without capturing them: the map owns pan and pinch.
      // Supports both press-and-hold (550ms) and double-click/double-tap to pick a point on the map.
      function bindPlaceHold(map, pick) {
        var surface = map.getContainer();
        var start = null;
        var timer;
        var held = false;
        try {
          if (map.doubleClickZoom && typeof map.doubleClickZoom.disable === 'function') {
            map.doubleClickZoom.disable();
          }
        } catch (e) {}
        function cancel() {
          clearTimeout(timer);
          start = null;
        }
        surface.addEventListener('pointerdown', function(ev) {
          cancel();
          held = false;
          if (!ev.isPrimary || ev.button !== 0 ||
              ev.target.closest('button,a,.leaflet-control,.maplibregl-ctrl,.mapboxgl-ctrl')) return;
          start = { x: ev.clientX, y: ev.clientY };
          timer = setTimeout(function() {
            if (!start) return;
            var rect = surface.getBoundingClientRect();
            var point = [start.x - rect.left, start.y - rect.top];
            cancel();
            held = true;
            pick(point);
          }, 550);
        }, true);
        window.addEventListener('pointermove', function(ev) {
          if (start && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 8) cancel();
        }, true);
        ['pointerup', 'pointercancel', 'blur'].forEach(function(name) {
          window.addEventListener(name, cancel, true);
        });
        ['dragstart', 'zoomstart', 'rotatestart'].forEach(function(name) {
          map.on(name, cancel);
        });
        surface.addEventListener('dblclick', function(ev) {
          if (ev.target && ev.target.closest &&
              ev.target.closest('button,a,.leaflet-control,.maplibregl-ctrl,.mapboxgl-ctrl')) return;
          cancel();
          ev.preventDefault();
          ev.stopPropagation();
          var rect = surface.getBoundingClientRect();
          var point = [ev.clientX - rect.left, ev.clientY - rect.top];
          pick(point);
        }, true);
        surface.addEventListener('contextmenu', function(ev) { ev.preventDefault(); });
        surface.addEventListener('click', function(ev) {
          if (held) { ev.stopImmediatePropagation(); ev.preventDefault(); }
        }, true);
        return function() { return held; };
      }

      function createUserMarkerElement() {
        var el = document.createElement('div');
        el.style.width = '56px';
        el.style.height = '56px';
        el.style.pointerEvents = 'none';
        el.innerHTML = '<div style="position:relative;display:flex;align-items:center;justify-content:center;width:56px;height:56px;pointer-events:none;">'
          + '<span class="shg-heading-cone" style="position:absolute;top:-2px;left:50%;width:40px;height:36px;margin-left:-20px;background:radial-gradient(ellipse at 50% 100%, rgba(26,115,232,0.52) 0%, rgba(26,115,232,0.16) 52%, rgba(26,115,232,0) 80%);clip-path:polygon(50% 96%, 6% 4%, 94% 4%);opacity:0;transition:opacity 0.25s ease;pointer-events:none;"></span>'
          + '<span class="shg-gps-ring"></span>'
          + '<span class="shg-gps-core" style="position:relative;display:flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:9999px;background:#1A73E8;border:3px solid #FFFFFF;box-shadow:0 3px 12px rgba(26,115,232,0.6);">'
          + '<svg class="shg-nav-arrow" viewBox="0 0 24 24" width="11" height="11" style="opacity:0;transition:opacity 0.2s ease;"><path d="M12 2L19 20L12 16.5L5 20L12 2Z" fill="#FFFFFF"/></svg>'
          + '</span>'
          + '</div>';
        return el;
      }

      function createDestMarkerElement() {
        var el = document.createElement('div');
        el.style.width = '34px';
        el.style.height = '34px';
        el.style.pointerEvents = 'none';
        el.innerHTML = '<div style="position:relative;display:flex;align-items:center;justify-content:center;width:34px;height:34px;pointer-events:none;">'
          + '<span class="shg-dest-pulse"></span>'
          + '<span style="position:relative;width:22px;height:22px;border-radius:9999px;background:#166E53;border:3px solid #FFFFFF;box-shadow:0 4px 12px rgba(20,46,38,0.34);display:flex;align-items:center;justify-content:center;">'
          + '<span style="width:6px;height:6px;border-radius:9999px;background:#FFE082;"></span>'
          + '</span>'
          + '</div>';
        return el;
      }

      function recolorAllRoadsAndBridges(map, lightPreset) {
        var style = map.getStyle();
        if (!style || !Array.isArray(style.layers)) return;
        var isNight = lightPreset === 'night';
        var isDusk = lightPreset === 'dusk';
        var isDawn = lightPreset === 'dawn';
        var fillBridge = isNight ? '#263044' : (isDusk ? '#DED5C7' : (isDawn ? '#EDE3D8' : '#E7E2D8'));
        var caseMajor = isNight ? '#171E2C' : (isDusk ? '#C6BBA9' : (isDawn ? '#DDD3C6' : '#D6D0C4'));
        var caseMinor = isNight ? '#1B2333' : (isDusk ? '#D4CABE' : (isDawn ? '#E9E0D4' : '#E5E0D7'));
        var pathColor = isNight ? '#20293B' : (isDusk ? '#DDD4C7' : (isDawn ? '#EFE6DC' : '#EAE5DB'));
        var majorColor = isNight ? '#344159' : (isDusk ? '#E2D8C9' : (isDawn ? '#F3EAE0' : '#F1EEE7'));
        var minorColor = isNight ? '#263145' : (isDusk ? '#F2ECE2' : (isDawn ? '#FFFBF5' : '#FFFFFF'));

        for (var i = 0; i < style.layers.length; i++) {
          var lyr = style.layers[i];
          var id = lyr.id || '';
          if (!id || id.indexOf('shg-') === 0) continue;
          var lower = id.toLowerCase();
          if (
            lower.indexOf('rail') !== -1 ||
            lower.indexOf('ferry') !== -1 ||
            lower.indexOf('aerial') !== -1 ||
            lower.indexOf('water') !== -1 ||
            lower.indexOf('boundary') !== -1 ||
            lower.indexOf('contour') !== -1
          ) {
            continue;
          }
          if (lyr.type === 'fill' && lower.indexOf('bridge') !== -1) {
            try { map.setPaintProperty(id, 'fill-color', fillBridge); } catch (e) {}
            continue;
          }
          // Giảm độ rực màu xanh lá của công viên / thảm thực vật để đường phố & cảnh báo kẹt xe/ngập lụt nổi rõ
          if (
            lyr.type === 'fill' &&
            (lower.indexOf('park') !== -1 ||
              lower.indexOf('grass') !== -1 ||
              lower.indexOf('wood') !== -1 ||
              lower.indexOf('forest') !== -1 ||
              lower.indexOf('green') !== -1 ||
              lower.indexOf('meadow') !== -1 ||
              lower.indexOf('recreation') !== -1)
          ) {
            try {
              map.setPaintProperty(
                id,
                'fill-color',
                isNight ? '#192230' : (isDusk ? '#DEDBD2' : (isDawn ? '#E6E4DC' : '#E7EBE4'))
              );
            } catch (e) {}
            continue;
          }
          if (lyr.type !== 'line') continue;
          var isTransport =
            lower.indexOf('road') !== -1 ||
            lower.indexOf('bridge') !== -1 ||
            lower.indexOf('tunnel') !== -1 ||
            lower.indexOf('highway') !== -1 ||
            lower.indexOf('motorway') !== -1 ||
            lower.indexOf('trunk') !== -1 ||
            lower.indexOf('primary') !== -1 ||
            lower.indexOf('secondary') !== -1 ||
            lower.indexOf('tertiary') !== -1 ||
            lower.indexOf('street') !== -1;
          if (!isTransport) continue;

          var isCasing =
            lower.indexOf('case') !== -1 ||
            lower.indexOf('casing') !== -1 ||
            lower.indexOf('outline') !== -1;
          var isMajor =
            lower.indexOf('motorway') !== -1 ||
            lower.indexOf('trunk') !== -1 ||
            lower.indexOf('primary') !== -1 ||
            lower.indexOf('expressway') !== -1;
          var isPath =
            lower.indexOf('path') !== -1 ||
            lower.indexOf('pedestrian') !== -1 ||
            lower.indexOf('footway') !== -1 ||
            lower.indexOf('cycle') !== -1 ||
            lower.indexOf('steps') !== -1;

          try {
            if (isCasing) {
              map.setPaintProperty(id, 'line-color', isMajor ? caseMajor : caseMinor);
            } else if (isPath) {
              map.setPaintProperty(id, 'line-color', pathColor);
            } else if (isMajor) {
              // Đồng màu trung tính cho cả đường lớn lẫn cầu vượt / cầu sông theo đúng khung giờ thực tế
              map.setPaintProperty(id, 'line-color', majorColor);
            } else {
              map.setPaintProperty(id, 'line-color', minorColor);
            }
          } catch (e) {}
        }
      }

      function applyMapboxOrOsmEnhancements(map, tileCfg, is3D, lightPreset) {
        var preset = lightPreset || 'day';
        var isNight = preset === 'night';
        var isDusk = preset === 'dusk';
        var isDawn = preset === 'dawn';

        // 1. Mapbox Standard 3D (v3): bảng màu Faded hiện đại + ánh sáng realtime Bình minh/Ngày/Hoàng hôn/Đêm + đường/cầu đồng màu
        if (USE_MAPBOX && tileCfg.id === 'mapbox_standard') {
          var setBasemapCfg = function(prop, val) {
            try { map.setConfigProperty('basemap', prop, val); } catch (e) {}
          };
          setBasemapCfg('theme', 'faded');
          setBasemapCfg('lightPreset', preset);
          setBasemapCfg('colorMotorways', isNight ? '#333B4C' : (isDusk ? '#D8CEC0' : (isDawn ? '#ECE2D6' : '#E8E3D9')));
          setBasemapCfg('colorTrunks', isNight ? '#2B3242' : (isDusk ? '#E2D9CC' : (isDawn ? '#F3EAE0' : '#EFECE4')));
          setBasemapCfg('colorRoads', isNight ? '#222836' : (isDusk ? '#F2ECE2' : (isDawn ? '#FFFBF5' : '#FFFFFF')));
          setBasemapCfg('showPointOfInterestLabels', true);
          setBasemapCfg('showRoadLabels', true);
          setBasemapCfg('showTransitLabels', true);
          setBasemapCfg('show3dObjects', is3D);
          try {
            if (typeof map.setFog === 'function') {
              map.setFog(is3D ? {
                color: isNight ? '#0E121B' : (isDusk ? '#ECE1D4' : (isDawn ? '#F3E6DC' : '#F4F2EC')),
                'high-color': isNight ? '#05070D' : (isDusk ? '#D8C3AD' : (isDawn ? '#D9C5CE' : '#E3E9EE')),
                'space-color': isNight ? '#05070D' : (isDusk ? '#A99282' : '#DAE3EB'),
                'horizon-blend': 0.10,
                range: [1.8, 12]
              } : null);
            }
          } catch (e) {}
          return;
        }

        // 2. Mapbox Streets / Outdoors / Satellite v12: đồng màu toàn bộ đường + cầu + khối kiến trúc 3D
        if (USE_MAPBOX && tileCfg.renderMode === 'mapbox') {
          if (tileCfg.id !== 'mapbox_satellite') {
            recolorAllRoadsAndBridges(map, preset);
          }
          try {
            if (is3D && map.getSource('composite') && !map.getLayer('shg-mapbox-3d-buildings')) {
              var layers = (map.getStyle() && map.getStyle().layers) || [];
              var labelLayerId = undefined;
              for (var i = 0; i < layers.length; i++) {
                if (layers[i].type === 'symbol' && layers[i].layout && layers[i].layout['text-field']) {
                  labelLayerId = layers[i].id;
                  break;
                }
              }
              map.addLayer({
                id: 'shg-mapbox-3d-buildings',
                source: 'composite',
                'source-layer': 'building',
                filter: ['==', 'extrude', 'true'],
                type: 'fill-extrusion',
                minzoom: 14.3,
                paint: {
                  'fill-extrusion-color': [
                    'interpolate', ['linear'],
                    ['coalesce', ['get', 'height'], 10],
                    0, '#F5F2EC',
                    25, '#EAE5DC',
                    75, '#DDD7CC',
                    160, '#CFC8BC'
                  ],
                  'fill-extrusion-height': ['get', 'height'],
                  'fill-extrusion-base': ['get', 'min_height'],
                  'fill-extrusion-opacity': 0.86,
                  'fill-extrusion-vertical-gradient': true
                }
              }, labelLayerId);
            } else if (map.getLayer('shg-mapbox-3d-buildings')) {
              map.setLayoutProperty('shg-mapbox-3d-buildings', 'visibility', is3D ? 'visible' : 'none');
            }
          } catch (e) {}
          return;
        }

        // 3. OpenStreetMap Vector 3D (OpenFreeMap) — Tự động chuyển bảng màu Bình minh / Ngày / Hoàng hôn / Đêm theo thời gian thực!
        if (tileCfg.renderMode !== 'vector') return;
        var style = map.getStyle();
        if (!style || !Array.isArray(style.layers)) return;

        var setPaint = function(id, prop, val) {
          try { if (map.getLayer(id)) map.setPaintProperty(id, prop, val); } catch (e) {}
        };
        var setLayout = function(id, prop, val) {
          try { if (map.getLayer(id)) map.setLayoutProperty(id, prop, val); } catch (e) {}
        };

        if (tileCfg.googleLikePalette) {
          if (isNight) {
            setPaint('background', 'background-color', '#121722');
            setPaint('water', 'fill-color', '#0B1320');
            setPaint('waterway_river', 'line-color', '#0D1829');
            setPaint('waterway_other', 'line-color', '#0E192B');
            setPaint('park', 'fill-color', '#15251E');
            setPaint('park_outline', 'line-color', '#1A2E25');
            setPaint('landcover_wood', 'fill-color', '#14221C');
            setPaint('landcover_grass', 'fill-color', '#172821');
            setPaint('landuse_residential', 'fill-color', '#151B28');
            setPaint('landuse_commercial_area', 'fill-color', '#1A2130');
            setPaint('landuse_hospital', 'fill-color', '#241B26');
            setPaint('landuse_school', 'fill-color', '#1D2230');
            setPaint('building', 'fill-color', '#1B2333');
            setPaint('building', 'fill-outline-color', '#253046');
          } else if (isDusk) {
            setPaint('background', 'background-color', '#EFE7DC');
            setPaint('water', 'fill-color', '#AFC4D6');
            setPaint('waterway_river', 'line-color', '#A1BACF');
            setPaint('waterway_other', 'line-color', '#AFC4D6');
            setPaint('park', 'fill-color', '#CBD6C2');
            setPaint('park_outline', 'line-color', '#BECBB3');
            setPaint('landcover_wood', 'fill-color', '#C3D0B9');
            setPaint('landcover_grass', 'fill-color', '#D2DCC8');
            setPaint('landuse_residential', 'fill-color', '#EAE1D5');
            setPaint('landuse_commercial_area', 'fill-color', '#EDE2D3');
            setPaint('landuse_hospital', 'fill-color', '#EEDDD9');
            setPaint('landuse_school', 'fill-color', '#ECE2D2');
            setPaint('building', 'fill-color', '#E0D7C9');
            setPaint('building', 'fill-outline-color', '#D3C9BA');
          } else if (isDawn) {
            setPaint('background', 'background-color', '#F6F0E9');
            setPaint('water', 'fill-color', '#CADCEB');
            setPaint('waterway_river', 'line-color', '#BCD2E4');
            setPaint('waterway_other', 'line-color', '#CADCEB');
            setPaint('park', 'fill-color', '#D7E3CF');
            setPaint('park_outline', 'line-color', '#C9D8BF');
            setPaint('landcover_wood', 'fill-color', '#CFDEC6');
            setPaint('landcover_grass', 'fill-color', '#DDE8D4');
            setPaint('landuse_residential', 'fill-color', '#F3ECE4');
            setPaint('landuse_commercial_area', 'fill-color', '#F6ECE2');
            setPaint('landuse_hospital', 'fill-color', '#F6E7E7');
            setPaint('landuse_school', 'fill-color', '#F4ECE0');
            setPaint('building', 'fill-color', '#EAE2D9');
            setPaint('building', 'fill-outline-color', '#DDD4CA');
          } else {
            setPaint('background', 'background-color', '#F6F4EF');
            setPaint('water', 'fill-color', '#D2E2EE');
            setPaint('waterway_river', 'line-color', '#C3D9E8');
            setPaint('waterway_other', 'line-color', '#D2E2EE');
            setPaint('park', 'fill-color', '#DCE7D4');
            setPaint('park_outline', 'line-color', '#CEDCC4');
            setPaint('landcover_wood', 'fill-color', '#D4E2CB');
            setPaint('landcover_grass', 'fill-color', '#E2ECD9');
            setPaint('landuse_residential', 'fill-color', '#F2EFE9');
            setPaint('landuse_commercial_area', 'fill-color', '#F4EEE4');
            setPaint('landuse_hospital', 'fill-color', '#F5EAE8');
            setPaint('landuse_school', 'fill-color', '#F4EFE3');
            setPaint('building', 'fill-color', '#EBE7DF');
            setPaint('building', 'fill-outline-color', '#DED9CF');
          }
          // Tô đồng màu toàn bộ road_*, bridge_*, tunnel_*, highway_* theo khung giờ hiện tại
          recolorAllRoadsAndBridges(map, preset);
        }

        if (map.getLayer('building-3d')) {
          setLayout('building-3d', 'visibility', is3D ? 'visible' : 'none');
          var extrudeColors = isNight
            ? [0, '#1D2536', 18, '#253046', 50, '#2E3C57', 130, '#3C4D6E']
            : isDusk
              ? [0, '#E9DFD2', 18, '#DDD2C2', 50, '#CFC3B2', 130, '#C0B3A1']
              : isDawn
                ? [0, '#F5ECE4', 18, '#EAE0D6', 50, '#DDD2C6', 130, '#CFC3B6']
                : [0, '#F5F2EC', 18, '#EAE5DC', 50, '#DDD7CC', 130, '#CFC8BC'];
          setPaint('building-3d', 'fill-extrusion-color', [
            'interpolate', ['linear'],
            ['coalesce', ['get', 'render_height'], 10]
          ].concat(extrudeColors));
          setPaint('building-3d', 'fill-extrusion-opacity', 0.88);
          setPaint('building-3d', 'fill-extrusion-vertical-gradient', true);
        }
      }

      function initGlMap() {
        var gl = USE_MAPBOX ? window.mapboxgl : window.maplibregl;
        if (USE_MAPBOX) {
          gl.accessToken = MAPBOX_TOKEN;
        }

        var currentTile = INITIAL_TILE;
        var currentStyleId = INITIAL_TILE.id;
        var is3DEnabled = true;
        var currentLightPreset = INITIAL_LIGHT_PRESET || 'day';
        var prevUserCenter = INITIAL_CENTER;
        var lastSitesSignature = '';
        var lastRouteKey = '';
        var pendingRouteFit = false;
        var lastKnownSites = [];
        var lastKnownUser = INITIAL_CENTER;
        var lastRadiusMeters = 0;
        var lastRouteData = null;
        var styleReady = false;

        var userMarker = null;
        var userMarkerEl = null;
        var destMarker = null;
        var entranceMarker = null;
        var selectedSiteMarker = null;
        var isFollowingNav = false;
        var lastKnownHeading = null;
        var wasInNavMode = false;
        var isFocusHcmcOnly = Boolean(INITIAL_FOCUS_HCMC);
        var loadedPhotoSprites = {};
        var loadingPhotoSprites = {};
        var spriteRefreshTimer = null;

        var isInteracting = false;
        var interactCooldownTimer = null;
        var pendingSpriteBatches = [];
        var lastRadiusSig = '';
        var lastRestaurantsSig = '';

        var dpr = typeof window.devicePixelRatio === 'number' ? window.devicePixelRatio : 1;
        function easeOutQuint(t) {
          return 1 - Math.pow(1 - t, 5);
        }
        var mapInitOpts = {
          container: 'map',
          style: resolveGlStyle(INITIAL_TILE),
          center: [INITIAL_CENTER[1], INITIAL_CENTER[0]],
          zoom: 15.6,
          minZoom: isFocusHcmcOnly ? HCMC_MIN_ZOOM : VIETNAM_MIN_ZOOM,
          maxBounds: isFocusHcmcOnly ? HCMC_MAX_BOUNDS : VIETNAM_MAX_BOUNDS,
          renderWorldCopies: false,
          pitch: 50,
          bearing: -15,
          maxPitch: 70,
          // Quán tính kéo mượt kiểu game 120fps (lướt nhẹ có đà, giảm tốc êm không khựng)
          dragPan: {
            linearity: 0.12,
            easing: easeOutQuint,
            maxSpeed: 2600,
            deceleration: 1850
          },
          // Tắt MSAA trên màn hình HiDPI & cross-source collision để giữ ổn định 60-120fps khi zoom 3D
          antialias: dpr < 1.25,
          crossSourceCollisions: false,
          fadeDuration: 0,
          maxTileCacheSize: 320,
          collectResourceTiming: false,
          performanceMetricsCollection: false,
          preserveDrawingBuffer: false,
          refreshExpiredTiles: false,
          attributionControl: true
        };
        if (USE_MAPBOX && INITIAL_TILE.id === 'mapbox_standard') {
          var initNight = currentLightPreset === 'night';
          var initDusk = currentLightPreset === 'dusk';
          var initDawn = currentLightPreset === 'dawn';
          mapInitOpts.config = {
            basemap: {
              theme: 'faded',
              lightPreset: currentLightPreset,
              colorMotorways: initNight ? '#333B4C' : (initDusk ? '#D8CEC0' : (initDawn ? '#ECE2D6' : '#E8E3D9')),
              colorTrunks: initNight ? '#2B3242' : (initDusk ? '#E2D9CC' : (initDawn ? '#F3EAE0' : '#EFECE4')),
              colorRoads: initNight ? '#222836' : (initDusk ? '#F2ECE2' : (initDawn ? '#FFFBF5' : '#FFFFFF')),
              showPointOfInterestLabels: true,
              showRoadLabels: true,
              showTransitLabels: true,
              show3dObjects: true
            }
          };
        }
        var map = new gl.Map(mapInitOpts);
        var photos = createPhotoLayer(map, gl);

        // Giới hạn pixelRatio hợp lý (1.5x trên di động cảm ứng, 1.75x trên desktop) để giảm tải GPU fragment shader và khóa khung hình mượt
        try {
          var isTouchDevice = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
          var maxPr = isTouchDevice ? 1.5 : 1.75;
          if (typeof map.setPixelRatio === 'function' && dpr > maxPr) {
            map.setPixelRatio(maxPr);
          }
        } catch (e) {}

        // Tối ưu độ nhạy & độ mượt khi lăn chuột / chụm tay phóng to thu nhỏ
        try {
          if (map.scrollZoom) {
            if (typeof map.scrollZoom.setWheelZoomRate === 'function') {
              map.scrollZoom.setWheelZoomRate(1 / 340);
            }
            if (typeof map.scrollZoom.setZoomRate === 'function') {
              map.scrollZoom.setZoomRate(1 / 115);
            }
          }
        } catch (e) {}

        map.addControl(new gl.ScaleControl({ maxWidth: 90, unit: 'metric' }), 'bottom-left');

        // =========================================================================
        // 100% GPU WebGL HiDPI Canvas Sprites — zero DOM lag during 60-120fps zoom!
        // =========================================================================
        function drawPinCanvas(img, accent, badgeText) {
          var w = 88;
          var h = 98;
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          var cx = w / 2;
          var cy = 40;
          var r = 32;

          // Subtle ground ellipse shadow
          ctx.save();
          ctx.fillStyle = 'rgba(20, 20, 19, 0.22)';
          ctx.beginPath();
          ctx.ellipse(cx, h - 6, 13, 3.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Teardrop pointer tip
          ctx.save();
          ctx.shadowColor = 'rgba(20, 46, 38, 0.18)';
          ctx.shadowBlur = 10;
          ctx.shadowOffsetY = 4;
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.moveTo(cx - 10, cy + r - 5);
          ctx.lineTo(cx, h - 8);
          ctx.lineTo(cx + 10, cy + r - 5);
          ctx.closePath();
          ctx.fill();

          // Outer pure-white medallion frame
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Subtle emerald rim
          ctx.strokeStyle = 'rgba(22, 110, 83, 0.22)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, r - 0.75, 0, Math.PI * 2);
          ctx.stroke();

          // Inner circular photo or sunlit fallback icon
          var ir = r - 5;
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, ir, 0, Math.PI * 2);
          ctx.clip();
          if (img) {
            var iw = img.naturalWidth || img.width || 1;
            var ih = img.naturalHeight || img.height || 1;
            var scale = Math.max((ir * 2) / iw, (ir * 2) / ih);
            var dw = iw * scale;
            var dh = ih * scale;
            ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
          } else {
            ctx.fillStyle = '#FAF9F5';
            ctx.fillRect(cx - ir, cy - ir, ir * 2, ir * 2);
            ctx.fillStyle = accent;
            ctx.beginPath();
            ctx.arc(cx, cy, 10, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();

          // Corner index / visited badge
          if (badgeText) {
            var bx = cx + 22;
            var by = cy + 21;
            ctx.fillStyle = accent;
            ctx.beginPath();
            ctx.arc(bx, by, 13, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 2.6;
            ctx.stroke();
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '700 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(badgeText, bx, by + 0.5);
          }
          return ctx.getImageData(0, 0, w, h);
        }

        function drawRestaurantPillCanvas(starColor) {
          var w = 104;
          var h = 44;
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          var x = 8;
          var y = 6;
          var pw = w - 16;
          var ph = h - 14;
          var rad = ph / 2;

          ctx.save();
          ctx.shadowColor = 'rgba(20, 46, 38, 0.14)';
          ctx.shadowBlur = 7;
          ctx.shadowOffsetY = 2;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
          ctx.beginPath();
          ctx.moveTo(x + rad, y);
          ctx.lineTo(x + pw - rad, y);
          ctx.arcTo(x + pw, y, x + pw, y + rad, rad);
          ctx.arcTo(x + pw, y + ph, x + pw - rad, y + ph, rad);
          ctx.lineTo(x + rad, y + ph);
          ctx.arcTo(x, y + ph, x, y + ph - rad, rad);
          ctx.arcTo(x, y, x + rad, y, rad);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          ctx.strokeStyle = '#E2E8E4';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          // Tiny accent star dot on the left of the pill
          ctx.fillStyle = starColor;
          ctx.font = '700 15px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('★', x + 17, y + ph / 2 + 0.5);
          return ctx.getImageData(0, 0, w, h);
        }

        function drawOutsideVnBadgeCanvas() {
          var w = 276;
          var h = 60;
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          var x = 8;
          var y = 8;
          var pw = w - 16;
          var ph = h - 16;
          var rad = ph / 2;

          ctx.save();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.moveTo(x + rad, y);
          ctx.lineTo(x + pw - rad, y);
          ctx.arcTo(x + pw, y, x + pw, y + rad, rad);
          ctx.arcTo(x + pw, y + ph, x + pw - rad, y + ph, rad);
          ctx.lineTo(x + rad, y + ph);
          ctx.arcTo(x, y + ph, x, y + ph - rad, rad);
          ctx.arcTo(x, y, x + rad, y, rad);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#E2E8E4';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();

          // Chấm nhỏ tinh tế + chữ "Đang phát triển" sắc nét chuẩn tiếng Việt
          ctx.fillStyle = '#166E53';
          ctx.beginPath();
          ctx.arc(x + 26, y + ph / 2, 5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#3E564E';
          ctx.font = '700 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText('Đang phát triển', x + 42, y + ph / 2 + 1);
          return ctx.getImageData(0, 0, w, h);
        }

        function ensureMarkerSprites() {
          try {
            if (!map.hasImage('shg-pin-default')) {
              map.addImage('shg-pin-default', drawPinCanvas(null, '#166E53', ''), { pixelRatio: 2 });
            }
            if (!map.hasImage('shg-pin-visited')) {
              map.addImage('shg-pin-visited', drawPinCanvas(null, '#157347', '✓'), { pixelRatio: 2 });
            }
            if (!map.hasImage('shg-res-pill-curated')) {
              map.addImage('shg-res-pill-curated', drawRestaurantPillCanvas('#D99B26'), { pixelRatio: 2 });
            }
            if (!map.hasImage('shg-res-pill-overture')) {
              map.addImage('shg-res-pill-overture', drawRestaurantPillCanvas('#D99B26'), { pixelRatio: 2 });
            }
            if (!map.hasImage('shg-outside-vn-badge')) {
              map.addImage('shg-outside-vn-badge', drawOutsideVnBadgeCanvas(), { pixelRatio: 2 });
            }
          } catch (e) {}
        }

        var pinImageCache = {};
        var photoLoadQueue = [];
        var activePhotoLoads = 0;
        var MAX_CONCURRENT_PHOTO_LOADS = 5;
        var directWikimediaErrors = 0;

        function scheduleSpriteSourceRefresh() {
          if (spriteRefreshTimer || isInteracting) return;
          spriteRefreshTimer = setTimeout(function() {
            spriteRefreshTimer = null;
            if (styleReady && !isInteracting && lastKnownSites.length) {
              syncSitesSourceOnly(lastKnownSites);
            }
          }, 260);
        }

        function flushPendingSpriteRegistrations() {
          if (!styleReady || isInteracting || pendingSpriteBatches.length === 0) return;
          var batch = pendingSpriteBatches.splice(0, 12);
          var addedAny = false;
          for (var i = 0; i < batch.length; i++) {
            var item = batch[i];
            if (registerSiteSpriteFromImgImmediate(item.site, item.spriteId, item.imgObj)) {
              addedAny = true;
            }
          }
          if (addedAny) {
            scheduleSpriteSourceRefresh();
          }
          if (pendingSpriteBatches.length > 0 && !isInteracting) {
            setTimeout(flushPendingSpriteRegistrations, 48);
          }
        }

        function buildPinPhotoCandidates(rawUrl) {
          if (!rawUrl) return [];
          var clean = String(rawUrl).split('?')[0];
          if (clean.indexOf('https://thumb.wikimedia.org/') === 0) {
            clean = 'https://upload.wikimedia.org/' + clean.slice('https://thumb.wikimedia.org/'.length);
          }

          var thumbUrl = '';
          var thumbPrefix = 'https://upload.wikimedia.org/wikipedia/commons/thumb/';
          var directPrefix = 'https://upload.wikimedia.org/wikipedia/commons/';
          if (clean.indexOf(thumbPrefix) === 0) {
            var lastSlash = clean.lastIndexOf('/');
            var basePart = clean.slice(0, lastSlash + 1);
            var leaf = clean.slice(lastSlash + 1);
            var pxIdx = leaf.indexOf('px-');
            if (pxIdx > 0 && pxIdx <= 5) {
              thumbUrl = basePart + '250px-' + leaf.slice(pxIdx + 3);
            }
          } else if (clean.indexOf(directPrefix) === 0) {
            var rel = clean.slice(directPrefix.length);
            var segs = rel.split('/');
            if (segs.length === 3 && segs[0].length === 1 && segs[1].length === 2) {
              var fname = segs[2];
              var ext = fname.toLowerCase();
              var isStandardExt = ext.indexOf('.jpg') === ext.length - 4 || ext.indexOf('.jpeg') === ext.length - 5 || ext.indexOf('.png') === ext.length - 4;
              var thumbName = isStandardExt ? ('250px-' + fname) : ('250px-' + fname + '.jpg');
              thumbUrl = thumbPrefix + segs[0] + '/' + segs[1] + '/' + fname + '/' + thumbName;
            }
          }

          var wsrvUrl = 'https://wsrv.nl/?url=' + encodeURIComponent(clean) + '&w=128&h=128&fit=cover&output=webp';
          var list = [];
          if (directWikimediaErrors >= 2) {
            list.push({ url: wsrvUrl, isDirectWm: false });
            if (thumbUrl && thumbUrl !== clean) list.push({ url: thumbUrl, isDirectWm: true });
            list.push({ url: clean, isDirectWm: true });
          } else {
            if (thumbUrl && thumbUrl !== clean) list.push({ url: thumbUrl, isDirectWm: true });
            list.push({ url: wsrvUrl, isDirectWm: false });
            list.push({ url: clean, isDirectWm: true });
          }
          return list;
        }

        function registerSiteSpriteFromImgImmediate(site, spriteId, imgObj) {
          var accent = site.isVisited ? '#157347' : '#166E53';
          var badge = site.isVisited ? '✓' : String(site.index);
          try {
            if (styleReady && !map.hasImage(spriteId)) {
              map.addImage(spriteId, drawPinCanvas(imgObj, accent, badge), { pixelRatio: 2 });
            }
            loadedPhotoSprites[spriteId] = true;
            return true;
          } catch (err) {
            return false;
          }
        }

        function registerSiteSpriteFromImg(site, spriteId, imgObj) {
          if (isInteracting) {
            pendingSpriteBatches.push({ site: site, spriteId: spriteId, imgObj: imgObj });
            return true;
          }
          var ok = registerSiteSpriteFromImgImmediate(site, spriteId, imgObj);
          if (ok) {
            scheduleSpriteSourceRefresh();
          }
          return ok;
        }

        function prioritizePhotoQueueByViewport() {
          if (photoLoadQueue.length < 2 || !map || typeof map.getBounds !== 'function') return;
          try {
            var b = map.getBounds();
            var c = map.getCenter();
            photoLoadQueue.sort(function(a, bb) {
              var sa = a.site;
              var sb = bb.site;
              var aIn = b.contains([sa.lng, sa.lat]) ? 0 : 1;
              var bIn = b.contains([sb.lng, sb.lat]) ? 0 : 1;
              if (aIn !== bIn) return aIn - bIn;
              var da = Math.pow(sa.lat - c.lat, 2) + Math.pow(sa.lng - c.lng, 2);
              var db = Math.pow(sb.lat - c.lat, 2) + Math.pow(sb.lng - c.lng, 2);
              return da - db;
            });
          } catch (e) {}
        }

        function pumpPhotoLoadQueue() {
          if (!styleReady || isInteracting) return;
          prioritizePhotoQueueByViewport();
          while (activePhotoLoads < MAX_CONCURRENT_PHOTO_LOADS && photoLoadQueue.length > 0) {
            var job = photoLoadQueue.shift();
            if (!job) break;
            if (map.hasImage(job.spriteId)) {
              loadedPhotoSprites[job.spriteId] = true;
              delete loadingPhotoSprites[job.spriteId];
              continue;
            }
            activePhotoLoads++;
            (function(task) {
              var candidates = buildPinPhotoCandidates(task.site.coverImage);
              var candIdx = 0;

              function finishJob(imgObj) {
                activePhotoLoads = Math.max(0, activePhotoLoads - 1);
                delete loadingPhotoSprites[task.spriteId];
                if (imgObj) {
                  pinImageCache[task.site.coverImage] = imgObj;
                  if (!registerSiteSpriteFromImg(task.site, task.spriteId, imgObj)) {
                    registerSiteSpriteFromImg(task.site, task.spriteId, null);
                  }
                } else {
                  registerSiteSpriteFromImg(task.site, task.spriteId, null);
                }
                setTimeout(pumpPhotoLoadQueue, 35);
              }

              function tryNextCandidate() {
                if (candIdx >= candidates.length) {
                  finishJob(null);
                  return;
                }
                var cand = candidates[candIdx++];
                var img = new Image();
                img.crossOrigin = 'anonymous';
                var settled = false;
                var timeoutId = setTimeout(function() {
                  if (settled) return;
                  settled = true;
                  if (cand.isDirectWm) directWikimediaErrors++;
                  tryNextCandidate();
                }, 7500);
                img.onload = function() {
                  if (settled) return;
                  settled = true;
                  clearTimeout(timeoutId);
                  if (cand.isDirectWm) directWikimediaErrors = 0;
                  finishJob(img);
                };
                img.onerror = function() {
                  if (settled) return;
                  settled = true;
                  clearTimeout(timeoutId);
                  if (cand.isDirectWm) directWikimediaErrors++;
                  tryNextCandidate();
                };
                img.src = cand.url;
              }

              tryNextCandidate();
            })(job);
          }
        }

        function ensureSitePhotoSprite(site) {
          var spriteId = 'shg-site-' + site.id + (site.isVisited ? '-v' : '-i' + site.index);
          if (map.hasImage(spriteId)) {
            loadedPhotoSprites[spriteId] = true;
            return spriteId;
          }
          if (!site.coverImage) {
            registerSiteSpriteFromImg(site, spriteId, null);
            return map.hasImage(spriteId) ? spriteId : (site.isVisited ? 'shg-pin-visited' : 'shg-pin-default');
          }
          // Instant RAM redraw after style switches (0 network requests!)
          if (pinImageCache[site.coverImage]) {
            if (registerSiteSpriteFromImg(site, spriteId, pinImageCache[site.coverImage])) {
              return spriteId;
            }
          }
          if (!loadingPhotoSprites[spriteId]) {
            loadingPhotoSprites[spriteId] = true;
            photoLoadQueue.push({ site: site, spriteId: spriteId });
            pumpPhotoLoadQueue();
          }
          return site.isVisited ? 'shg-pin-visited' : 'shg-pin-default';
        }

        function getSpotlightTheme() {
          var isDark = currentTile.id === 'mapbox_satellite' || currentTile.id === 'satellite' || currentLightPreset === 'night';
          var isDusk = !isDark && currentLightPreset === 'dusk';
          var isDawn = !isDark && currentLightPreset === 'dawn';
          if (isDark) {
            return {
              maskColor: '#0B0F17',
              maskOpacity: 0.62,
              featherColor: '#142E26',
              featherOpacity: 0.22,
              casingColor: 'rgba(255, 255, 255, 0.30)',
              lineColor: '#20A478',
              lineOpacity: 0.88
            };
          }
          if (isDusk) {
            return {
              maskColor: '#EDE7DC',
              maskOpacity: 0.72,
              featherColor: '#667B73',
              featherOpacity: 0.14,
              casingColor: '#FFFFFF',
              lineColor: '#166E53',
              lineOpacity: 0.72
            };
          }
          if (isDawn) {
            return {
              maskColor: '#F5F2EA',
              maskOpacity: 0.72,
              featherColor: '#667B73',
              featherOpacity: 0.12,
              casingColor: '#FFFFFF',
              lineColor: '#166E53',
              lineOpacity: 0.72
            };
          }
          // Sunlit Pearl Frosted Veil — harmonized 1:1 with #FAF9F5, #FFFFFF & #166E53
          return {
            maskColor: '#FAF9F5',
            maskOpacity: 0.74,
            featherColor: '#667B73',
            featherOpacity: 0.12,
            casingColor: '#FFFFFF',
            lineColor: '#166E53',
            lineOpacity: 0.74
          };
        }

        function ensureCustomOverlayLayers() {
          var slotProps = (USE_MAPBOX && currentTile.id === 'mapbox_standard') ? { slot: 'middle' } : {};
          var topSlotProps = (USE_MAPBOX && currentTile.id === 'mapbox_standard') ? { slot: 'top' } : {};
          var theme = getSpotlightTheme();

          // 1. Lớp sương mờ các tỉnh Việt Nam ngoài TP.HCM (chỉ bật khi chọn chế độ Chỉ TP.HCM)
          // maxzoom: 12 + tolerance: 0.75 giúp tránh re-tiling / re-triangulation đa giác lớn khi phóng to từ mức 12 -> 20!
          if (!map.getSource('shg-hcmc-mask')) {
            map.addSource('shg-hcmc-mask', {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] },
              maxzoom: 12,
              tolerance: 0.75,
              buffer: 32
            });
            map.addLayer(Object.assign({
              id: 'shg-hcmc-mask-fill',
              type: 'fill',
              source: 'shg-hcmc-mask',
              paint: {
                'fill-color': theme.maskColor,
                'fill-opacity': theme.maskOpacity
              }
            }, topSlotProps));
          }

          // 2. Lớp phủ TRẮNG ĐỤC 100% ngoài lãnh thổ & lãnh hải Việt Nam (ẩn toàn bộ đường, địa danh, POI các nước khác + ghi "Đang phát triển")
          ensureMarkerSprites();
          if (!map.getSource('shg-outside-vn-mask')) {
            map.addSource('shg-outside-vn-mask', {
              type: 'geojson',
              data: buildInverseMaskGeoJson(VIETNAM_BOUNDARY_RINGS),
              maxzoom: 12,
              tolerance: 0.75,
              buffer: 32
            });
            map.addLayer(Object.assign({
              id: 'shg-outside-vn-mask-fill',
              type: 'fill',
              source: 'shg-outside-vn-mask',
              paint: {
                'fill-color': '#FAF9F5',
                'fill-opacity': 1
              }
            }, topSlotProps));
          }

          if (!map.getSource('shg-outside-vn-border')) {
            map.addSource('shg-outside-vn-border', {
              type: 'geojson',
              data: buildBorderGeoJson(VIETNAM_BOUNDARY_RINGS),
              maxzoom: 12,
              tolerance: 0.75,
              buffer: 32
            });
            map.addLayer(Object.assign({
              id: 'shg-outside-vn-border-line',
              type: 'line',
              source: 'shg-outside-vn-border',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': '#166E53',
                'line-width': 1.5,
                'line-opacity': 0.55
              }
            }, topSlotProps));
          }

          if (!map.getSource('shg-outside-vn-labels')) {
            map.addSource('shg-outside-vn-labels', {
              type: 'geojson',
              data: OUTSIDE_VN_DEV_LABELS_GEOJSON
            });
            map.addLayer(Object.assign({
              id: 'shg-outside-vn-labels-layer',
              type: 'symbol',
              source: 'shg-outside-vn-labels',
              minzoom: 4,
              layout: {
                'icon-image': 'shg-outside-vn-badge',
                'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.78, 8, 0.94, 12, 1.0],
                'icon-allow-overlap': false,
                'icon-padding': 18
              }
            }, topSlotProps));
          }

          if (!map.getSource('shg-hcmc-border')) {
            map.addSource('shg-hcmc-border', {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] },
              maxzoom: 12,
              tolerance: 0.75,
              buffer: 32
            });
            // 1. Subtle lightweight halo along the border (bỏ line-blur tốn GPU fragment shader khi zoom!)
            map.addLayer(Object.assign({
              id: 'shg-hcmc-border-glow',
              type: 'line',
              source: 'shg-hcmc-border',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': theme.featherColor,
                'line-width': 5.5,
                'line-opacity': theme.featherOpacity
              }
            }, topSlotProps));
            // 2. Crisp warm-ivory rim separating land/sea from border hairline
            map.addLayer(Object.assign({
              id: 'shg-hcmc-border-casing',
              type: 'line',
              source: 'shg-hcmc-border',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': theme.casingColor,
                'line-width': 3.2,
                'line-opacity': 0.92
              }
            }, topSlotProps));
            // 3. Refined Heritage Terracotta border hairline
            map.addLayer(Object.assign({
              id: 'shg-hcmc-border-line',
              type: 'line',
              source: 'shg-hcmc-border',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': theme.lineColor,
                'line-width': 1.6,
                'line-opacity': theme.lineOpacity
              }
            }, topSlotProps));
          }

          if (!map.getSource('shg-radius')) {
            map.addSource('shg-radius', {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] },
              maxzoom: 14,
              tolerance: 0.6,
              buffer: 32
            });
            map.addLayer(Object.assign({
              id: 'shg-radius-fill',
              type: 'fill',
              source: 'shg-radius',
              paint: {
                'fill-color': '#166E53',
                'fill-opacity': 0.06
              }
            }, slotProps));
            map.addLayer(Object.assign({
              id: 'shg-radius-line',
              type: 'line',
              source: 'shg-radius',
              paint: {
                'line-color': '#166E53',
                'line-width': 1.25,
                'line-dasharray': [4, 4],
                'line-opacity': 0.55
              }
            }, slotProps));
          }

          if (!map.getSource('shg-route')) {
            var routeOuterColor = '#1E3A8A';
            var routeCoreColor = '#2563EB';
            var routeAccentColor = '#FFFFFF';

            map.addSource('shg-route', {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] }
            });
            // Soft outer Royal Blue halo so route separates crisply from green/amber/red traffic & 3D buildings
            map.addLayer(Object.assign({
              id: 'shg-route-halo',
              type: 'line',
              source: 'shg-route',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': 'rgba(37, 99, 235, 0.28)',
                'line-width': ['interpolate', ['linear'], ['zoom'], 9, 13, 14, 17, 18, 22],
                'line-blur': 3,
                'line-opacity': 0.92
              }
            }, topSlotProps));
            // Crisp Deep Cobalt outer casing (#1E3A8A)
            map.addLayer(Object.assign({
              id: 'shg-route-casing',
              type: 'line',
              source: 'shg-route',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': routeOuterColor,
                'line-width': ['interpolate', ['linear'], ['zoom'], 9, 8.5, 14, 11.5, 18, 14.5],
                'line-opacity': 0.98
              }
            }, topSlotProps));
            // Crisp Navigation Royal Blue core (#2563EB — distinct from green/amber/red live traffic)
            map.addLayer(Object.assign({
              id: 'shg-route-core',
              type: 'line',
              source: 'shg-route',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': routeCoreColor,
                'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5.5, 14, 7.5, 18, 9.5],
                'line-opacity': 1
              }
            }, topSlotProps));
            // Crisp Pure White walking breadcrumb dots
            map.addLayer(Object.assign({
              id: 'shg-route-dashes',
              type: 'line',
              source: 'shg-route',
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': routeAccentColor,
                'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.8, 14, 2.2, 18, 2.8],
                'line-dasharray': [0.25, 2.6],
                'line-opacity': 0.78
              }
            }, topSlotProps));
          }

          // =========================================================================
          // Live Traffic Layer (Mapbox Traffic v1 + TomTom Relative-Delay Flow on OSM) & 3-Tier Flood/Hazard Layers
          // =========================================================================
          if (USE_MAPBOX && currentTile.renderMode === 'mapbox' && !map.getSource('shg-mapbox-traffic')) {
            try {
              map.addSource('shg-mapbox-traffic', {
                type: 'vector',
                url: 'mapbox://mapbox.mapbox-traffic-v1'
              });
              map.addLayer(Object.assign({
                id: 'shg-mapbox-traffic-line',
                type: 'line',
                source: 'shg-mapbox-traffic',
                'source-layer': 'traffic',
                // 3 mức gọn nhẹ: Thông (xanh) · Đông (vàng) · Kẹt (đỏ)
                filter: ['in', ['get', 'congestion'], ['literal', ['low', 'moderate', 'heavy', 'severe']]],
                layout: {
                  'visibility': lastShowTraffic ? 'visible' : 'none',
                  'line-join': 'round',
                  'line-cap': 'round'
                },
                paint: {
                  'line-color': [
                    'match',
                    ['get', 'congestion'],
                    'low', '#22C55E',
                    'moderate', '#F59E0B',
                    'heavy', '#EF4444',
                    'severe', '#EF4444',
                    '#22C55E'
                  ],
                  'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 14, 3.0, 17, 4.8],
                  'line-opacity': 0.9
                }
              }, slotProps));
            } catch (e) {}
          }

          if (TRAFFIC_TILE_URL && !map.getSource('shg-tomtom-traffic-flow')) {
            try {
              map.addSource('shg-tomtom-traffic-flow', {
                type: 'vector',
                tiles: [TRAFFIC_TILE_URL],
                minzoom: 10,
                // Vector overzooming: zoom 14 already contains all city roads; zooming 15..18 renders at 0ms with 1/16th tile count
                maxzoom: 14,
                bounds: [106.36, 10.37, 107.03, 11.16]
              });
              // Place traffic lines ABOVE all base roads/landcover/satellite, and strictly UNDER the HCMC spotlight mask, routes & site pins
              var trafficBeforeId = map.getLayer('shg-hcmc-mask-fill') ? 'shg-hcmc-mask-fill' : undefined;

              var trafficFlowFilter = [
                'all',
                ['has', 'traffic_level'],
                ['!', ['==', ['get', 'road_closure'], true]]
              ];

              map.addLayer(Object.assign({
                id: 'shg-tomtom-traffic-flow-casing',
                type: 'line',
                source: 'shg-tomtom-traffic-flow',
                'source-layer': 'Traffic flow',
                minzoom: 10,
                filter: trafficFlowFilter,
                layout: {
                  'line-cap': 'round',
                  'line-join': 'round',
                  'visibility': lastShowTraffic ? 'visible' : 'none'
                },
                paint: {
                  'line-color': currentTile.id === 'satellite' ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.85)',
                  'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.4, 12, 3.4, 14, 4.6, 16, 6.0, 18, 7.6],
                  'line-opacity': 0.82
                }
              }, slotProps), trafficBeforeId);

              map.addLayer(Object.assign({
                id: 'shg-tomtom-traffic-flow-layer',
                type: 'line',
                source: 'shg-tomtom-traffic-flow',
                'source-layer': 'Traffic flow',
                minzoom: 10,
                filter: trafficFlowFilter,
                layout: {
                  'line-cap': 'round',
                  'line-join': 'round',
                  'visibility': lastShowTraffic ? 'visible' : 'none'
                },
                paint: {
                  'line-color': [
                    'step',
                    ['get', 'traffic_level'],
                    '#EF4444',
                    0.40, '#F59E0B',
                    0.72, '#22C55E'
                  ],
                  'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 12, 2.2, 14, 3.1, 16, 4.2, 18, 5.2],
                  'line-opacity': 0.9
                }
              }, slotProps), trafficBeforeId);
            } catch (e) {}
          }

          if (!map.getSource('shg-hazards-poly-src')) {
            map.addSource('shg-hazards-poly-src', {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] }
            });
            map.addLayer(Object.assign({
              id: 'shg-hazards-fill',
              type: 'fill',
              source: 'shg-hazards-poly-src',
              paint: {
                'fill-color': [
                  'match',
                  ['get', 'hazardType'],
                  'flood', '#0EA5E9',
                  'heavy_traffic', '#EF4444',
                  'storm', '#8B5CF6',
                  'road_closure', '#F59E0B',
                  '#0EA5E9'
                ],
                'fill-opacity': [
                  'match',
                  ['get', 'severity'],
                  'critical', 0.34,
                  'high', 0.28,
                  'medium', 0.22,
                  0.15
                ]
              }
            }, slotProps));
            map.addLayer(Object.assign({
              id: 'shg-hazards-outline',
              type: 'line',
              source: 'shg-hazards-poly-src',
              paint: {
                'line-color': [
                  'match',
                  ['get', 'hazardType'],
                  'flood', '#0284C7',
                  'heavy_traffic', '#DC2626',
                  'storm', '#7C3AED',
                  'road_closure', '#D97706',
                  '#0284C7'
                ],
                'line-width': 2.2,
                'line-dasharray': [3, 2],
                'line-opacity': 0.9
              }
            }, slotProps));
          }

          if (!map.getSource('shg-hazards-pts-src')) {
            map.addSource('shg-hazards-pts-src', {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] }
            });
            var hazFontProps = (USE_MAPBOX && currentTile.renderMode === 'mapbox')
              ? (currentTile.id === 'mapbox_standard' ? {} : { 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'] })
              : { 'text-font': ['Noto Sans Bold'] };
            map.addLayer(Object.assign({
              id: 'shg-hazards-badge-circle',
              type: 'circle',
              source: 'shg-hazards-pts-src',
              paint: {
                'circle-radius': 13,
                'circle-color': [
                  'match',
                  ['get', 'hazardType'],
                  'flood', '#0284C7',
                  'heavy_traffic', '#DC2626',
                  'storm', '#7C3AED',
                  'road_closure', '#D97706',
                  '#0284C7'
                ],
                'circle-stroke-width': 2.2,
                'circle-stroke-color': '#FFFFFF',
                'circle-opacity': 0.95
              }
            }, topSlotProps));
            map.addLayer(Object.assign({
              id: 'shg-hazards-badge-label',
              type: 'symbol',
              source: 'shg-hazards-pts-src',
              layout: Object.assign({
                'text-field': ['get', 'badgeLabel'],
                'text-size': 11,
                'text-offset': [0, 1.55],
                'text-anchor': 'top',
                'text-allow-overlap': false,
                'text-optional': true
              }, hazFontProps),
              paint: {
                'text-color': '#0F172A',
                'text-halo-color': '#FFFFFF',
                'text-halo-width': 1.8
              }
            }, topSlotProps));
          }

          // =========================================================================
          // GPU-Accelerated Native WebGL Layers for Restaurants (250+) & Heritage Sites
          // =========================================================================
          ensureMarkerSprites();
          var gpuTextFontProps = (USE_MAPBOX && currentTile.renderMode === 'mapbox')
            ? (currentTile.id === 'mapbox_standard' ? {} : { 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'] })
            : { 'text-font': ['Noto Sans Bold'] };

          if (!map.getSource('shg-restaurants-src')) {
            map.addSource('shg-restaurants-src', {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] },
              maxzoom: 15,
              buffer: 32
            });
            // District zoom (12.8 - 15.2): ultra-fast GPU dots (0ms collision CPU cost during zoom!)
            map.addLayer(Object.assign({
              id: 'shg-res-dots',
              type: 'circle',
              source: 'shg-restaurants-src',
              minzoom: 12.8,
              maxzoom: 15.3,
              filter: ['!=', ['get', 'isSelectedSite'], 1],
              paint: {
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 12.8, 3.2, 14.8, 5.2],
                'circle-color': ['case', ['==', ['get', 'isOverture'], 1], '#D99B26', '#166E53'],
                'circle-stroke-width': 1.8,
                'circle-stroke-color': '#FFFFFF',
                'circle-opacity': ['interpolate', ['linear'], ['zoom'], 12.8, 0, 13.3, 0.92, 14.9, 0.92, 15.3, 0],
                'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 12.8, 0, 13.3, 0.95, 14.9, 0.95, 15.3, 0]
              }
            }, topSlotProps));
            // Street zoom (>= 15.0): crisp GPU Pure-White Rating Pills with automatic WebGL collision detection
            map.addLayer(Object.assign({
              id: 'shg-res-pills',
              type: 'symbol',
              source: 'shg-restaurants-src',
              minzoom: 15.0,
              filter: ['!=', ['get', 'isSelectedSite'], 1],
              layout: Object.assign({
                'icon-image': ['case', ['==', ['get', 'isOverture'], 1], 'shg-res-pill-overture', 'shg-res-pill-curated'],
                'icon-allow-overlap': false,
                'icon-padding': 4,
                'text-field': ['get', 'ratingText'],
                'text-size': 10,
                'text-offset': [0.62, -0.05],
                'text-anchor': 'center',
                'text-allow-overlap': false,
                'symbol-sort-key': ['*', -1, ['get', 'rating']]
              }, gpuTextFontProps),
              paint: {
                'text-color': '#142E26'
              }
            }, topSlotProps));
            // Selected site's nearby restaurants ALWAYS appear immediately at any zoom
            map.addLayer(Object.assign({
              id: 'shg-res-selected-pills',
              type: 'symbol',
              source: 'shg-restaurants-src',
              minzoom: 9,
              filter: ['==', ['get', 'isSelectedSite'], 1],
              layout: Object.assign({
                'icon-image': ['case', ['==', ['get', 'isOverture'], 1], 'shg-res-pill-overture', 'shg-res-pill-curated'],
                'icon-allow-overlap': false,
                'icon-padding': 3,
                'text-field': ['get', 'ratingText'],
                'text-size': 10,
                'text-offset': [0.62, -0.05],
                'text-anchor': 'center',
                'text-allow-overlap': false
              }, gpuTextFontProps),
              paint: {
                'text-color': '#142E26'
              }
            }, topSlotProps));
          }

          // Satellite retains the original clustered GPU sprites and badges.
          if (!usePhotos(currentTile) && !map.getSource('shg-sites-src')) {
            map.addSource('shg-sites-src', {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] },
              buffer: 64,
              cluster: true,
              clusterMaxZoom: 13,
              clusterRadius: 42,
              clusterProperties: {
                visitedCount: ['+', ['get', 'isVisited']]
              }
            });
            map.addLayer(Object.assign({
              id: 'shg-sites-cluster-halo',
              type: 'circle',
              source: 'shg-sites-src',
              filter: ['has', 'point_count'],
              paint: {
                'circle-color': ['case', ['==', ['get', 'visitedCount'], ['get', 'point_count']], 'rgba(21, 115, 71, 0.20)', 'rgba(22, 110, 83, 0.22)'],
                'circle-radius': ['step', ['get', 'point_count'], 21, 8, 24, 18, 27]
              }
            }, topSlotProps));
            map.addLayer(Object.assign({
              id: 'shg-sites-cluster-circle',
              type: 'circle',
              source: 'shg-sites-src',
              filter: ['has', 'point_count'],
              paint: {
                'circle-color': ['case', ['==', ['get', 'visitedCount'], ['get', 'point_count']], '#157347', '#166E53'],
                'circle-radius': ['step', ['get', 'point_count'], 15, 8, 17.5, 18, 20],
                'circle-stroke-width': 2.4,
                'circle-stroke-color': '#FFFFFF'
              }
            }, topSlotProps));
            map.addLayer(Object.assign({
              id: 'shg-sites-cluster-count',
              type: 'symbol',
              source: 'shg-sites-src',
              filter: ['has', 'point_count'],
              layout: Object.assign({
                'text-field': ['get', 'point_count_abbreviated'],
                'text-size': 12,
                'text-allow-overlap': true
              }, gpuTextFontProps),
              paint: {
                'text-color': '#FFFFFF'
              }
            }, topSlotProps));
            map.addLayer(Object.assign({
              id: 'shg-sites-unclustered',
              type: 'symbol',
              source: 'shg-sites-src',
              filter: ['!', ['has', 'point_count']],
              layout: {
                'icon-image': ['get', 'iconName'],
                'icon-size': ['interpolate', ['linear'], ['zoom'], 8.5, 0.72, 13, 0.88, 15.5, 1.0],
                'icon-anchor': 'bottom',
                'icon-allow-overlap': true,
                'icon-ignore-placement': true,
                'symbol-sort-key': ['get', 'index']
              }
            }, topSlotProps));
          }
        }

        function syncHcmcFocusLayer(enabled, shouldAdjustCamera) {
          isFocusHcmcOnly = Boolean(enabled);
          try {
            map.setMaxBounds(isFocusHcmcOnly ? HCMC_MAX_BOUNDS : VIETNAM_MAX_BOUNDS);
            map.setMinZoom(isFocusHcmcOnly ? HCMC_MIN_ZOOM : VIETNAM_MIN_ZOOM);
          } catch (e) {}

          if (styleReady && map.getSource('shg-hcmc-mask') && map.getSource('shg-hcmc-border')) {
            var theme = getSpotlightTheme();
            try {
              if (map.getLayer('shg-hcmc-mask-fill')) {
                map.setPaintProperty('shg-hcmc-mask-fill', 'fill-color', theme.maskColor);
                map.setPaintProperty('shg-hcmc-mask-fill', 'fill-opacity', theme.maskOpacity);
              }
              if (map.getLayer('shg-hcmc-border-glow')) {
                map.setPaintProperty('shg-hcmc-border-glow', 'line-color', theme.featherColor);
                map.setPaintProperty('shg-hcmc-border-glow', 'line-opacity', theme.featherOpacity);
              }
              if (map.getLayer('shg-hcmc-border-casing')) {
                map.setPaintProperty('shg-hcmc-border-casing', 'line-color', theme.casingColor);
              }
              if (map.getLayer('shg-hcmc-border-line')) {
                map.setPaintProperty('shg-hcmc-border-line', 'line-color', theme.lineColor);
                map.setPaintProperty('shg-hcmc-border-line', 'line-opacity', theme.lineOpacity);
                map.setPaintProperty('shg-hcmc-border-line', 'line-width', isFocusHcmcOnly ? 1.8 : 1.4);
              }
            } catch (e) {}

            // Ngoài lãnh thổ Việt Nam luôn được phủ trắng đục 100% + nhãn "Đang phát triển" ở lớp shg-outside-vn-mask.
            // Khi chọn Chỉ TP.HCM: làm mờ dịu các tỉnh Việt Nam lân cận và tô viền TP.HCM; khi chọn Việt Nam: hiển thị rõ toàn lãnh thổ VN.
            if (isFocusHcmcOnly) {
              map.getSource('shg-hcmc-mask').setData(buildInverseMaskGeoJson(HCMC_BOUNDARY_RINGS));
              map.getSource('shg-hcmc-border').setData(buildBorderGeoJson(HCMC_BOUNDARY_RINGS));
            } else {
              map.getSource('shg-hcmc-mask').setData({ type: 'FeatureCollection', features: [] });
              map.getSource('shg-hcmc-border').setData({ type: 'FeatureCollection', features: [] });
            }
          }

          if (shouldAdjustCamera && !isFollowingNav) {
            try {
              if (isFocusHcmcOnly) {
                map.fitBounds(HCMC_FOCUS_BOUNDS, {
                  padding: { top: 72, bottom: 108, left: 28, right: 56 },
                  pitch: 0,
                  bearing: 0,
                  duration: 850
                });
              } else {
                map.fitBounds(VIETNAM_FOCUS_BOUNDS, {
                  padding: { top: 64, bottom: 90, left: 24, right: 48 },
                  pitch: 0,
                  bearing: 0,
                  duration: 900
                });
              }
            } catch (e) {}
          }
        }

        var lastShowTraffic = false;
        var lastShowHazards = true;
        var lastHazardsList = [];

        function syncTrafficAndHazardLayers(showTraffic, showHazards, hazardsList) {
          lastShowTraffic = Boolean(showTraffic);
          lastShowHazards = showHazards !== false;
          lastHazardsList = Array.isArray(hazardsList) ? hazardsList : [];
          if (!styleReady) return;

          if (map.getLayer('shg-mapbox-traffic-line')) {
            try {
              map.setLayoutProperty(
                'shg-mapbox-traffic-line',
                'visibility',
                lastShowTraffic ? 'visible' : 'none'
              );
            } catch (e) {}
          }
          if (map.getLayer('shg-tomtom-traffic-flow-casing')) {
            try {
              map.setLayoutProperty(
                'shg-tomtom-traffic-flow-casing',
                'visibility',
                lastShowTraffic ? 'visible' : 'none'
              );
            } catch (e) {}
          }
          if (map.getLayer('shg-tomtom-traffic-flow-layer')) {
            try {
              map.setLayoutProperty(
                'shg-tomtom-traffic-flow-layer',
                'visibility',
                lastShowTraffic ? 'visible' : 'none'
              );
            } catch (e) {}
          }

          var polySrc = map.getSource('shg-hazards-poly-src');
          var ptsSrc = map.getSource('shg-hazards-pts-src');
          if (!polySrc || !ptsSrc) return;

          if (!lastShowHazards || lastHazardsList.length === 0) {
            polySrc.setData({ type: 'FeatureCollection', features: [] });
            ptsSrc.setData({ type: 'FeatureCollection', features: [] });
            return;
          }

          var shortMap = {
            flood: 'Nguy cơ ngập',
            heavy_traffic: 'Kẹt xe',
            storm: 'Bão / Gió lớn',
            road_closure: 'Cấm đường'
          };
          var polyFeats = [];
          var ptFeats = [];

          for (var i = 0; i < lastHazardsList.length; i++) {
            var h = lastHazardsList[i];
            if (!h || typeof h.centerLat !== 'number' || typeof h.centerLng !== 'number') continue;
            var ring = Array.isArray(h.polygonCoords) && h.polygonCoords.length >= 4
              ? h.polygonCoords
              : createCircleGeoJson([h.centerLng, h.centerLat], h.radiusMeters || 350, 24).features[0].geometry.coordinates[0];
            var shortTxt = shortMap[h.hazardType] || 'Cảnh báo';
            var badgeLabel = (h.reportCount && h.reportCount >= 2)
              ? (shortTxt + ' (' + h.reportCount + ')')
              : shortTxt;
            polyFeats.push({
              type: 'Feature',
              properties: {
                id: h.id,
                hazardType: h.hazardType,
                severity: h.severity,
                title: h.title
              },
              geometry: {
                type: 'Polygon',
                coordinates: [ring]
              }
            });
            ptFeats.push({
              type: 'Feature',
              properties: {
                id: h.id,
                hazardType: h.hazardType,
                severity: h.severity,
                badgeLabel: badgeLabel
              },
              geometry: {
                type: 'Point',
                coordinates: [h.centerLng, h.centerLat]
              }
            });
          }

          polySrc.setData({ type: 'FeatureCollection', features: polyFeats });
          ptsSrc.setData({ type: 'FeatureCollection', features: ptFeats });
        }

        function syncRadiusLayer(coords, radiusMeters, force) {
          lastRadiusMeters = radiusMeters || 0;
          if (!styleReady || !map.getSource('shg-radius')) return;
          var nextSig = lastRadiusMeters > 0 && lastRadiusMeters <= 25000
            ? (coords[0].toFixed(5) + ',' + coords[1].toFixed(5) + ':' + lastRadiusMeters)
            : 'none';
          if (!force && nextSig === lastRadiusSig) return;
          lastRadiusSig = nextSig;
          if (lastRadiusMeters > 0 && lastRadiusMeters <= 25000) {
            map.getSource('shg-radius').setData(
              createCircleGeoJson([coords[1], coords[0]], lastRadiusMeters, 48)
            );
          } else {
            map.getSource('shg-radius').setData({ type: 'FeatureCollection', features: [] });
          }
        }

        function syncRouteLayer(route, shouldFit) {
          if (shouldFit || !route) pendingRouteFit = !!route && shouldFit;
          lastRouteData = route || null;
          if (!styleReady || !map.getSource('shg-route')) return;

          if (destMarker) {
            destMarker.remove();
            destMarker = null;
          }
          if (entranceMarker) {
            entranceMarker.remove();
            entranceMarker = null;
          }

          if (!route || !Array.isArray(route.coordinates) || route.coordinates.length < 2) {
            map.getSource('shg-route').setData({ type: 'FeatureCollection', features: [] });
            return;
          }

          var lngLatCoords = route.coordinates.map(function(pt) {
            return [pt[1], pt[0]];
          });
          if (Array.isArray(route.origin) && route.origin.length === 2) {
            var origPt = [route.origin[1], route.origin[0]];
            var firstPt = lngLatCoords[0];
            if (firstPt && (Math.abs(firstPt[0] - origPt[0]) > 0.00003 || Math.abs(firstPt[1] - origPt[1]) > 0.00003)) {
              lngLatCoords.unshift(origPt);
            }
          }
          if (Array.isArray(route.destination) && route.destination.length === 2) {
            var destPt = [route.destination[1], route.destination[0]];
            var lastPt = lngLatCoords[lngLatCoords.length - 1];
            if (lastPt && (Math.abs(lastPt[0] - destPt[0]) > 0.00003 || Math.abs(lastPt[1] - destPt[1]) > 0.00003)) {
              lngLatCoords.push(destPt);
            }
          }

          map.getSource('shg-route').setData({
            type: 'FeatureCollection',
            features: [{
              type: 'Feature',
              geometry: { type: 'LineString', coordinates: lngLatCoords },
              properties: {}
            }]
          });

          // Tuyến dẫn đường Xanh lam đậm (#1E3A8A) + Xanh dương chuẩn điều hướng (#2563EB) tách biệt hoàn toàn với lớp giao thông Xanh lá/Vàng/Đỏ
          try {
            var mode = route.travelMode || 'walking';
            if (map.getLayer('shg-route-core')) {
              map.setPaintProperty('shg-route-core', 'line-color', '#2563EB');
            }
            if (map.getLayer('shg-route-casing')) {
              map.setPaintProperty('shg-route-casing', 'line-color', '#1E3A8A');
            }
            if (map.getLayer('shg-route-dashes')) {
              map.setPaintProperty(
                'shg-route-dashes',
                'line-opacity',
                mode === 'walking' ? 0.78 : 0
              );
            }
          } catch (e) {}

          if (route.destination) {
            var photoDest = usePhotos(currentTile) && route.destinationSite;
            var destinationEl = photoDest ? photoPin(photoDest, 76, 1, true) : createDestMarkerElement();
            if (photoDest) {
              destinationEl.disabled = true;
              destinationEl.style.pointerEvents = 'none';
              destinationEl.style.zIndex = '42';
            }
            var arrival = [route.destination[1], route.destination[0]];
            if (photoDest && (photoDest.lng !== arrival[0] || photoDest.lat !== arrival[1])) {
              entranceMarker = new gl.Marker({ element: createDestMarkerElement() })
                .setLngLat(arrival).addTo(map);
            }
            destMarker = new gl.Marker({
              element: destinationEl,
              anchor: photoDest ? 'bottom' : 'center'
            })
              .setLngLat(photoDest ? [photoDest.lng, photoDest.lat] : arrival)
              .addTo(map);
          }

          if (pendingRouteFit && !isFollowingNav) {
            pendingRouteFit = false;
            stopSpringCameraFollow();
            try {
              var bounds = new gl.LngLatBounds(lngLatCoords[0], lngLatCoords[0]);
              lngLatCoords.forEach(function(c) { bounds.extend(c); });
              bounds.extend([route.origin[1], route.origin[0]]);
              bounds.extend([route.destination[1], route.destination[0]]);
              if (photoDest) bounds.extend([photoDest.lng, photoDest.lat]);
              map.stop();
              map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
              map.fitBounds(bounds, {
                padding: { top: photoDest ? 110 : 60, bottom: routeBottomInset(), left: 44, right: 56 },
                pitch: 0, bearing: 0,
                maxZoom: 16.5,
                duration: 700
              });
            } catch (e) {}
          }
        }

        function updateUserHeadingVisual(heading, isNavigating) {
          if (!userMarker || !userMarkerEl) return;
          var cone = userMarkerEl.querySelector('.shg-heading-cone');
          var arrow = userMarkerEl.querySelector('.shg-nav-arrow');
          var showDir = typeof heading === 'number' && !isNaN(heading);
          if (cone) cone.style.opacity = showDir ? '1' : '0';
          if (arrow) arrow.style.opacity = (showDir && isNavigating) ? '1' : '0';
          if (showDir && typeof userMarker.setRotation === 'function') {
            userMarker.setRotation(heading);
          }
        }

        // =========================================================================
        // 120 FPS VSync requestAnimationFrame Critically-Damped Game Camera Engine
        // =========================================================================
        var springCam = {
          rafId: null,
          lastTs: 0,
          followCam: false,
          isSim: false,
          initialized: false,
          curLat: INITIAL_CENTER[0],
          curLng: INITIAL_CENTER[1],
          tgtLat: INITIAL_CENTER[0],
          tgtLng: INITIAL_CENTER[1],
          curBearing: 0,
          tgtBearing: 0,
          hasBearing: false,
          curZoom: 18.0,
          tgtZoom: 18.0,
          curPitch: 60,
          tgtPitch: 60
        };

        function shortestAngleDelta(fromDeg, toDeg) {
          var d = ((toDeg - fromDeg + 540) % 360) - 180;
          return d;
        }

        function stopSpringCameraFollow() {
          springCam.followCam = false;
        }

        function tickSpringCamera(now) {
          springCam.rafId = null;
          var dt = springCam.lastTs ? Math.min(0.05, Math.max(0.002, (now - springCam.lastTs) / 1000)) : 0.016;
          springCam.lastTs = now;

          // Nội suy hàm mũ bất biến theo FPS (chạy chuẩn tốc độ trên 60Hz, 90Hz, 120Hz ProMotion & 144Hz)
          var posLambda = springCam.isSim ? 9.5 : 7.5;
          var rotLambda = springCam.isSim ? 7.5 : 6.0;
          var camLambda = 5.5;
          var posAlpha = 1 - Math.exp(-posLambda * dt);
          var rotAlpha = 1 - Math.exp(-rotLambda * dt);
          var camAlpha = 1 - Math.exp(-camLambda * dt);

          var dLat = springCam.tgtLat - springCam.curLat;
          var dLng = springCam.tgtLng - springCam.curLng;
          springCam.curLat += dLat * posAlpha;
          springCam.curLng += dLng * posAlpha;

          var dAng = 0;
          if (springCam.hasBearing) {
            dAng = shortestAngleDelta(springCam.curBearing, springCam.tgtBearing);
            springCam.curBearing = (springCam.curBearing + dAng * rotAlpha + 360) % 360;
          }

          var dZoom = springCam.tgtZoom - springCam.curZoom;
          var dPitch = springCam.tgtPitch - springCam.curPitch;
          springCam.curZoom += dZoom * camAlpha;
          springCam.curPitch += dPitch * camAlpha;

          // Cập nhật vị trí & hướng mũi tên người dùng đồng bộ 1:1 với VSync GPU
          if (userMarker) {
            userMarker.setLngLat([springCam.curLng, springCam.curLat]);
            if (springCam.hasBearing && typeof userMarker.setRotation === 'function') {
              userMarker.setRotation(springCam.curBearing);
            }
          }

          // Nếu đang theo sát dẫn đường -> jumpTo trực tiếp trong cùng frame VSync (0ms giật easeTo!)
          if (springCam.followCam && isFollowingNav && !isInteracting) {
            try {
              var jumpOpts = {
                center: [springCam.curLng, springCam.curLat],
                zoom: springCam.curZoom,
                pitch: springCam.curPitch,
                padding: { top: 230, bottom: 185, left: 0, right: 0 }
              };
              if (springCam.hasBearing) {
                jumpOpts.bearing = springCam.curBearing;
              }
              map.jumpTo(jumpOpts);
            } catch (e) {}
          }

          var settledPos = Math.abs(dLat) < 1e-7 && Math.abs(dLng) < 1e-7;
          var settledRot = !springCam.hasBearing || Math.abs(dAng) < 0.08;
          var settledCam = !springCam.followCam || (Math.abs(dZoom) < 0.005 && Math.abs(dPitch) < 0.08);

          if (!settledPos || !settledRot || !settledCam) {
            springCam.rafId = window.requestAnimationFrame(tickSpringCamera);
          } else {
            // Chốt vị trí chính xác & tự ngủ để tiết kiệm 100% GPU khi đứng yên
            springCam.curLat = springCam.tgtLat;
            springCam.curLng = springCam.tgtLng;
            if (userMarker) {
              userMarker.setLngLat([springCam.curLng, springCam.curLat]);
            }
            springCam.lastTs = 0;
          }
        }

        function feedSpringCamera(coords, heading, followCam, isSim) {
          var lat = coords[0];
          var lng = coords[1];
          var jumpDist = Math.abs(lat - springCam.curLat) + Math.abs(lng - springCam.curLng);

          if (!springCam.initialized || jumpDist > 0.04) {
            springCam.initialized = true;
            springCam.curLat = lat;
            springCam.curLng = lng;
            if (typeof heading === 'number' && !isNaN(heading)) {
              springCam.curBearing = heading;
              springCam.tgtBearing = heading;
              springCam.hasBearing = true;
            }
            springCam.curZoom = map.getZoom();
            springCam.curPitch = map.getPitch();
          }

          springCam.tgtLat = lat;
          springCam.tgtLng = lng;
          springCam.followCam = Boolean(followCam);
          springCam.isSim = Boolean(isSim);
          if (typeof heading === 'number' && !isNaN(heading)) {
            if (!springCam.hasBearing) {
              springCam.curBearing = heading;
            }
            springCam.tgtBearing = heading;
            springCam.hasBearing = true;
          }
          if (followCam) {
            springCam.curZoom = map.getZoom();
            springCam.curPitch = map.getPitch();
            var mode = (lastRouteData && lastRouteData.travelMode) || 'walking';
            springCam.tgtZoom = mode === 'car' ? 16.4 : (mode === 'motorbike' ? 17.1 : 17.9);
            springCam.tgtPitch = is3DEnabled ? 60 : 0;
          }

          if (!springCam.rafId) {
            springCam.lastTs = 0;
            springCam.rafId = window.requestAnimationFrame(tickSpringCamera);
          }
        }

        function engageNavCamera(coords, heading, durationMs, linear) {
          var targetBearing = (typeof heading === 'number' && !isNaN(heading))
            ? heading
            : map.getBearing();
          if (linear) {
            // Chế độ di chuyển liên tục -> giao toàn quyền cho vòng lặp 120 FPS VSync Spring Camera!
            feedSpringCamera(coords, targetBearing, true, true);
            return;
          }
          stopSpringCameraFollow();
          var mode = (lastRouteData && lastRouteData.travelMode) || 'walking';
          var targetZoom = mode === 'car' ? 16.4 : (mode === 'motorbike' ? 17.1 : 17.9);
          map.easeTo({
            center: [coords[1], coords[0]],
            zoom: targetZoom,
            pitch: is3DEnabled ? 60 : 0,
            bearing: targetBearing,
            padding: { top: 230, bottom: 185, left: 0, right: 0 },
            duration: durationMs,
            easing: easeOutQuint
          });
        }

        function ensureUserMarker(coords, heading, isNavigating, isSim) {
          if (!userMarker) {
            userMarkerEl = createUserMarkerElement();
            userMarker = new gl.Marker({
              element: userMarkerEl,
              draggable: false,
              anchor: 'center',
              rotationAlignment: 'map',
              pitchAlignment: 'map'
            })
              .setLngLat([coords[1], coords[0]])
              .addTo(map);
            springCam.initialized = true;
            springCam.curLat = coords[0];
            springCam.curLng = coords[1];
            springCam.tgtLat = coords[0];
            springCam.tgtLng = coords[1];

          } else {
            // Luôn trượt marker mượt theo VSync 120fps thay vì giật cục từng bước
            feedSpringCamera(coords, heading, false, Boolean(isSim));
          }
          updateUserHeadingVisual(heading, isNavigating);
        }

        var lastShowRestaurants = true;
        var lastRestaurants = [];

        function syncSitesSourceOnly(sites) {
          if (usePhotos(currentTile) || !styleReady || !map.getSource('shg-sites-src')) return;
          ensureMarkerSprites();
          var siteFeatures = [];
          for (var i = 0; i < sites.length; i++) {
            var site = sites[i];
            var iconName = ensureSitePhotoSprite(site);
            siteFeatures.push({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [site.lng, site.lat] },
              properties: {
                id: site.id,
                index: site.index,
                isVisited: site.isVisited ? 1 : 0,
                isSelected: site.isSelected ? 1 : 0,
                iconName: iconName
              }
            });
          }
          try {
            map.getSource('shg-sites-src').setData({
              type: 'FeatureCollection',
              features: siteFeatures
            });
          } catch (e) {}
        }

        function syncGpuMarkers(sites, showRestaurants, forceRestaurants) {
          if (usePhotos(currentTile)) photos.update(sites, lastKnownUser);
          if (!styleReady) return;
          ensureMarkerSprites();

          var selectedSiteObj = null;
          for (var i = 0; i < sites.length; i++) {
            if (sites[i].isSelected) {
              selectedSiteObj = sites[i];
              break;
            }
          }

          if (!usePhotos(currentTile)) syncSitesSourceOnly(sites);

          // Chỉ cập nhật GeoJSON 250+ quán ăn khi danh sách/bộ lọc/điểm chọn thực sự thay đổi (không chạy lại khi tải ảnh!)
          var resSig = JSON.stringify([showRestaurants, selectedSiteObj && selectedSiteObj.id, lastRestaurants]);
          if (forceRestaurants || resSig !== lastRestaurantsSig) {
            lastRestaurantsSig = resSig;
            var resFeatures = [];
            if (showRestaurants) {
              lastRestaurants.forEach(function(res) {
                var ratingNum = Number(res.rating) || 4.5;
                resFeatures.push({
                  type: 'Feature',
                  geometry: { type: 'Point', coordinates: [res.lng, res.lat] },
                  properties: {
                    id: res.id,
                    siteId: res.siteId,
                    rating: ratingNum,
                    ratingText: ratingNum.toFixed(1),
                    isOverture: res.source === 'overture' ? 1 : 0,
                    isSelectedSite: selectedSiteObj && selectedSiteObj.id === res.siteId ? 1 : 0
                  }
                });
              });
            }
            try {
              if (map.getSource('shg-restaurants-src')) {
                map.getSource('shg-restaurants-src').setData({
                  type: 'FeatureCollection',
                  features: resFeatures
                });
              }
            } catch (e) {}
          }

          // Chỉ dùng đúng 1 DOM marker nổi duy nhất cho địa điểm đang chọn
          if (selectedSiteMarker) {
            selectedSiteMarker.remove();
            selectedSiteMarker = null;
          }
          if (selectedSiteObj && !usePhotos(currentTile)) {
            var selEl = createSiteMarkerElement(selectedSiteObj, false);
            selEl.addEventListener('click', function(ev) {
              ev.stopPropagation();
              postToHost({ type: 'SITE_CLICK', siteId: selectedSiteObj.id });
            });
            selectedSiteMarker = new gl.Marker({
              element: selEl,
              anchor: 'bottom'
            })
              .setLngLat([selectedSiteObj.lng, selectedSiteObj.lat])
              .addTo(map);
          }
        }

        function renderSites(sites, showRestaurants, forceRedraw) {
          lastShowRestaurants = !!showRestaurants;
          var sig = JSON.stringify({
            showRestaurants: lastShowRestaurants,
            restaurants: lastRestaurants,
            sites: sites.map(function(s) {
              return [s.id, s.label, s.lat, s.lng, s.photos, s.index, s.isVisited, s.isSelected, s.stopNumber, s.landmark];
            })
          });
          if (!forceRedraw && sig === lastSitesSignature) return;
          lastSitesSignature = sig;
          syncGpuMarkers(sites, lastShowRestaurants);
        }

        function setTileConfig(cfg) {
          if (!cfg || currentStyleId === cfg.id) return;
          currentStyleId = cfg.id;
          currentTile = cfg;
          photos.update(usePhotos(cfg) ? lastKnownSites : [], lastKnownUser);
          if (selectedSiteMarker) {
            selectedSiteMarker.remove();
            selectedSiteMarker = null;
          }
          styleReady = false;
          loadedPhotoSprites = {};
          loadingPhotoSprites = {};
          photoLoadQueue = [];

          var is3DCapable = cfg.renderMode === 'mapbox' || cfg.renderMode === 'vector';
          if (!is3DCapable) {
            map.easeTo({ pitch: 0, bearing: 0, duration: 350 });
          } else if (is3DEnabled) {
            map.easeTo({ pitch: 45, duration: 400 });
          }

          map.setStyle(resolveGlStyle(cfg), { diff: false });
          map.once('idle', function() {
            if (!map.getSource('shg-route')) {
              styleReady = true;
              ensureCustomOverlayLayers();
              syncHcmcFocusLayer(isFocusHcmcOnly, false);
              syncRadiusLayer(lastKnownUser, lastRadiusMeters, true);
              syncRouteLayer(lastRouteData, false);
              syncTrafficAndHazardLayers(lastShowTraffic, lastShowHazards, lastHazardsList);
              if (lastKnownSites.length || lastRestaurants.length) {
                syncGpuMarkers(lastKnownSites, lastShowRestaurants, true);
              }
            }
          });
        }

        var visualReadySent = false;
        function notifyVisualReady() {
          if (visualReadySent) return;
          visualReadySent = true;
          postToHost({ type: 'MAP_VISUAL_READY', engine: USE_MAPBOX ? 'mapbox-gl-v3' : 'maplibre-osm-3d' });
        }

        map.on('style.load', function() {
          styleReady = true;
          loadedPhotoSprites = {};
          loadingPhotoSprites = {};
          photoLoadQueue = [];
          pendingSpriteBatches = [];
          lastRadiusSig = '';
          lastRestaurantsSig = '';
          applyMapboxOrOsmEnhancements(map, currentTile, is3DEnabled, currentLightPreset);
          ensureCustomOverlayLayers();
          syncHcmcFocusLayer(isFocusHcmcOnly, false);
          syncRadiusLayer(lastKnownUser, lastRadiusMeters, true);
          syncRouteLayer(lastRouteData, false);
          // Tách việc nạp pin ảnh & lớp cảnh báo sang khung hình kế tiếp để bản đồ nền hiển thị mượt ngay lập tức
          requestAnimationFrame(function() {
            setTimeout(function() {
              syncTrafficAndHazardLayers(lastShowTraffic, lastShowHazards, lastHazardsList);
              if (lastKnownSites.length || lastRestaurants.length) {
                syncGpuMarkers(lastKnownSites, lastShowRestaurants, true);
              }
              notifyVisualReady();
            }, 35);
          });
        });

        function markInteractingStart() {
          isInteracting = true;
          if (interactCooldownTimer) {
            clearTimeout(interactCooldownTimer);
            interactCooldownTimer = null;
          }
          if (spriteRefreshTimer) {
            clearTimeout(spriteRefreshTimer);
            spriteRefreshTimer = null;
          }
        }

        function markInteractingEnd() {
          if (interactCooldownTimer) clearTimeout(interactCooldownTimer);
          // Đợi 150ms sau khi dừng lăn chuột / chụm tay mới giải mã ảnh & cập nhật sprite (0ms giật khung hình khi zoom!)
          interactCooldownTimer = setTimeout(function() {
            interactCooldownTimer = null;
            isInteracting = false;
            if (!styleReady) return;
            if (pendingSpriteBatches.length > 0) {
              flushPendingSpriteRegistrations();
            }
            if (photoLoadQueue.length > 0) {
              pumpPhotoLoadQueue();
            }
          }, 150);
        }

        var userPanned = false;
        map.on('dragstart', function() { userPanned = true; });
        function reportCamera() {
          var center = map.getCenter();
          postToHost({ type: 'CAMERA', lat: center.lat, lng: center.lng, zoom: map.getZoom(), dragged: userPanned });
          userPanned = false;
        }
        map.on('moveend', reportCamera);
        reportCamera();
        map.on('movestart', markInteractingStart);
        map.on('zoomstart', markInteractingStart);
        map.on('moveend', markInteractingEnd);
        map.on('zoomend', markInteractingEnd);

        var fallbackTriggered = false;
        map.on('error', function(e) {
          var status = e && e.error && e.error.status;
          var msg = (e && e.error && e.error.message) ? String(e.error.message) : '';
          if (USE_MAPBOX && (status === 401 || status === 403 || msg.indexOf('Unauthorized') !== -1 || msg.indexOf('access token') !== -1)) {
            if (!fallbackTriggered) {
              fallbackTriggered = true;
              postToHost({
                type: 'MAPBOX_AUTH_ERROR',
                message: 'Mapbox Access Token không hợp lệ hoặc đã hết hạn. Đã tự động chuyển sang bản đồ OSM 3D.'
              });
              currentTile = Object.assign({}, currentTile, { renderMode: 'raster' });
              map.setStyle(buildRasterStyleJson(currentTile));
            }
            return;
          }
          if (!fallbackTriggered && currentTile.renderMode === 'vector' && (msg.indexOf('openfreemap') !== -1 || msg.indexOf('Failed to fetch') !== -1)) {
            fallbackTriggered = true;
            currentTile = Object.assign({}, currentTile, { renderMode: 'raster' });
            map.setStyle(buildRasterStyleJson(currentTile));
          }
        });

        var interactiveGpuLayers = [
          'shg-sites-unclustered',
          'shg-sites-cluster-circle',
          'shg-hazards-badge-circle',
          'shg-hazards-fill',
          'shg-res-selected-pills',
          'shg-res-pills',
          'shg-res-dots'
        ];

        // Dùng sự kiện cấp layer native của Mapbox thay vì queryRenderedFeatures trên từng pixel mousemove (giảm tải CPU rõ rệt)
        var hoveredInteractiveCount = 0;
        interactiveGpuLayers.forEach(function(layerId) {
          map.on('mouseenter', layerId, function() {
            hoveredInteractiveCount++;
            map.getCanvas().style.cursor = 'pointer';
          });
          map.on('mouseleave', layerId, function() {
            hoveredInteractiveCount = Math.max(0, hoveredInteractiveCount - 1);
            if (hoveredInteractiveCount === 0) {
              map.getCanvas().style.cursor = '';
            }
          });
        });

        map.on('click', function(e) {
          if (wasHeld() || lastRouteData) return;
          // 1. Ưu tiên xử lý chạm vào điểm di tích, cụm di tích hoặc quán ăn trên lớp GPU WebGL
          if (styleReady) {
            try {
              var activeLayers = interactiveGpuLayers.filter(function(id) { return !!map.getLayer(id); });
              if (activeLayers.length) {
                var hits = map.queryRenderedFeatures(e.point, { layers: activeLayers });
                if (hits && hits.length > 0) {
                  var top = hits[0];
                  var lid = top.layer && top.layer.id;
                  var props = top.properties || {};
                  if (lid === 'shg-sites-unclustered' && props.id) {
                    var coords = top.geometry && top.geometry.coordinates;
                    postToHost({ type: 'SITE_CLICK', siteId: String(props.id) });
                    if (coords && coords.length >= 2) {
                      stopSpringCameraFollow();
                      map.easeTo({
                        center: [coords[0], coords[1]],
                        zoom: Math.max(map.getZoom(), 15.8),
                        duration: 420,
                        easing: easeOutQuint
                      });
                    }
                    return;
                  }
                  if ((lid === 'shg-hazards-badge-circle' || lid === 'shg-hazards-fill') && props.id) {
                    postToHost({ type: 'HAZARD_CLICK', hazardId: String(props.id) });
                    return;
                  }
                  if (lid === 'shg-sites-cluster-circle' && typeof props.cluster_id !== 'undefined') {
                    var cCoords = top.geometry && top.geometry.coordinates;
                    var src = map.getSource('shg-sites-src');
                    if (src && typeof src.getClusterExpansionZoom === 'function') {
                      src.getClusterExpansionZoom(props.cluster_id, function(err, zoom) {
                        if (err) return;
                        map.easeTo({
                          center: cCoords,
                          zoom: Math.min(Math.max(zoom + 0.6, 13.8), 16.2),
                          duration: 380
                        });
                      });
                    } else if (cCoords) {
                      map.easeTo({
                        center: cCoords,
                        zoom: Math.min(map.getZoom() + 2.4, 15.5),
                        duration: 380
                      });
                    }
                    return;
                  }
                  if (
                    (lid === 'shg-res-selected-pills' || lid === 'shg-res-pills' || lid === 'shg-res-dots') &&
                    props.id &&
                    props.siteId
                  ) {
                    var rCoords = top.geometry && top.geometry.coordinates;
                    postToHost({
                      type: 'RESTAURANT_CLICK',
                      restaurantId: String(props.id),
                      siteId: String(props.siteId)
                    });
                    if (rCoords && rCoords.length >= 2) {
                      map.easeTo({
                        center: [rCoords[0], rCoords[1]],
                        zoom: Math.max(map.getZoom(), 16.2),
                        duration: 380
                      });
                    }
                    return;
                  }
                }
              }
            } catch (err) {}
          }

        });

        var wasHeld = bindPlaceHold(map, function(point) {
          if (lastRouteData) return;
          var e = { point: point, lngLat: map.unproject(point) };
          // 2. Chặn tuyệt đối thông tin các nước ngoài lãnh thổ Việt Nam khi người dùng chạm vào vùng phủ trắng "Đang phát triển"
          if (styleReady && map.getLayer('shg-outside-vn-mask-fill')) {
            try {
              var outsideHits = map.queryRenderedFeatures(e.point, { layers: ['shg-outside-vn-mask-fill'] });
              if (outsideHits && outsideHits.length > 0) {
                postToHost({
                  type: 'OUTSIDE_VN_CLICK',
                  lat: e.lngLat.lat,
                  lng: e.lngLat.lng
                });
                return;
              }
            } catch (err) {}
          }

          var placeName = '';
          var placeCategory = '';
          try {
            var feats = map.queryRenderedFeatures(e.point);
            for (var i = 0; i < feats.length; i++) {
              var fprops = feats[i].properties || {};
              var candidate = fprops['name_vi'] || fprops['name:vi'] || fprops.name || fprops['name_en'] || '';
              if (candidate) {
                placeName = String(candidate);
                placeCategory = String(fprops.category_en || fprops.subclass || fprops.class || '');
                break;
              }
            }
          } catch (err) {}

          postToHost({
            type: 'MAP_LONG_PRESS',
            lat: e.lngLat.lat,
            lng: e.lngLat.lng,
            placeName: placeName,
            placeCategory: placeCategory
          });
        });

        function handleUserGestureInterrupt() {
          stopSpringCameraFollow();
          if (isFollowingNav) {
            isFollowingNav = false;
            postToHost({ type: 'NAV_FOLLOW_CHANGED', following: false });
          }
        }
        map.on('dragstart', handleUserGestureInterrupt);
        map.on('rotatestart', handleUserGestureInterrupt);
        map.on('pitchstart', handleUserGestureInterrupt);

        window.__SHG_UPDATE__ = function(state) {
          if (!state) return;
          var hasRoute = Boolean(state.route && Array.isArray(state.route.coordinates) && state.route.coordinates.length >= 2);
          if (typeof state.followNav === 'boolean') {
            isFollowingNav = hasRoute && state.followNav;
          }
          if (typeof state.userHeading === 'number') {
            lastKnownHeading = state.userHeading;
          } else if (!hasRoute) {
            lastKnownHeading = null;
          }

          if (state.lightPreset && state.lightPreset !== currentLightPreset) {
            currentLightPreset = state.lightPreset;
            if (styleReady) {
              applyMapboxOrOsmEnhancements(map, currentTile, is3DEnabled, currentLightPreset);
            }
            syncHcmcFocusLayer(isFocusHcmcOnly, false);
          }
          if (typeof state.focusHcmcOnly === 'boolean' && state.focusHcmcOnly !== isFocusHcmcOnly) {
            syncHcmcFocusLayer(state.focusHcmcOnly, true);
          }
          if (typeof state.is3D === 'boolean' && state.is3D !== is3DEnabled) {
            is3DEnabled = state.is3D;
            if (styleReady) {
              applyMapboxOrOsmEnhancements(map, currentTile, is3DEnabled, currentLightPreset);
              map.easeTo({
                pitch: is3DEnabled ? (isFollowingNav ? 62 : 48) : 0,
                bearing: is3DEnabled ? (isFollowingNav && typeof lastKnownHeading === 'number' ? lastKnownHeading : -14) : 0,
                duration: 500
              });
            }
          }
          if (state.tileConfig) {
            setTileConfig(state.tileConfig);
          }

          var nextKey = state.route ? state.route.key : '';
          var routeJustStarted = nextKey && nextKey !== lastRouteKey;
          if (nextKey !== lastRouteKey) {
            lastRouteKey = nextKey;
            syncRouteLayer(state.route || null, !isFollowingNav);
          }

          if (Array.isArray(state.userLocation) && state.userLocation.length === 2) {
            lastKnownUser = state.userLocation;
            photos.locate(lastKnownUser);
            ensureUserMarker(state.userLocation, lastKnownHeading, hasRoute);
            syncRadiusLayer(state.radiusCenter || state.userLocation, hasRoute ? 0 : (state.searchRadiusMeters || 0));

            if (hasRoute && isFollowingNav) {
              // Góc nhìn 3D Heading-Up Chase-Cam mượt mà theo hướng điện thoại / OSRM
              if (routeJustStarted || !wasInNavMode) {
                engageNavCamera(state.userLocation, lastKnownHeading, 850, false);
              } else {
                engageNavCamera(
                  state.userLocation,
                  lastKnownHeading,
                  state.isSimulatingWalk ? 260 : 420,
                  Boolean(state.isSimulatingWalk)
                );
              }
            } else {
              if (wasInNavMode && !hasRoute) {
                map.easeTo({
                  center: [state.userLocation[1], state.userLocation[0]],
                  zoom: 15.8,
                  pitch: is3DEnabled ? 45 : 0,
                  bearing: is3DEnabled ? -12 : 0,
                  padding: { top: 0, bottom: 0, left: 0, right: 0 },
                  duration: 650
                });
              } else {
                var latDiff = Math.abs(prevUserCenter[0] - state.userLocation[0]);
                var lngDiff = Math.abs(prevUserCenter[1] - state.userLocation[1]);
                if (!hasRoute && (latDiff > 0.012 || lngDiff > 0.012)) {
                  map.flyTo({
                    center: [state.userLocation[1], state.userLocation[0]],
                    zoom: 15.6,
                    duration: 850
                  });
                }
              }
            }
            prevUserCenter = state.userLocation;
          }
          wasInNavMode = hasRoute;

          if (Array.isArray(state.sites)) {
            lastKnownSites = state.sites;
            lastRestaurants = state.restaurants || [];
            renderSites(state.sites, !!state.showRestaurants);
          }

          syncTrafficAndHazardLayers(
            Boolean(state.showTraffic),
            state.showHazards !== false,
            Array.isArray(state.hazards) ? state.hazards : []
          );
        };

        window.__SHG_CMD__ = function(cmd) {
          if (!cmd || !cmd.type) return;
          if (cmd.type === 'FIT_ALL') {
            isFollowingNav = false;
            postToHost({ type: 'NAV_FOLLOW_CHANGED', following: false });
            var pts = [[lastKnownUser[1], lastKnownUser[0]]];
            if (lastRouteData && Array.isArray(lastRouteData.coordinates) && lastRouteData.coordinates.length > 1) {
              pts.push([lastRouteData.destination[1], lastRouteData.destination[0]]);
              lastRouteData.coordinates.forEach(function(pt) { pts.push([pt[1], pt[0]]); });
            } else {
              lastKnownSites.forEach(function(s) { pts.push([s.lng, s.lat]); });
            }
            if (pts.length > 1) {
              var b = new gl.LngLatBounds(pts[0], pts[0]);
              pts.forEach(function(p) { b.extend(p); });
              map.fitBounds(b, {
                padding: { top: 72, bottom: lastRouteData ? routeBottomInset() : 110, left: 40, right: 56 },
                maxZoom: 16,
                pitch: 0,
                bearing: 0,
                duration: 650
              });
            } else {
              map.flyTo({ center: [lastKnownUser[1], lastKnownUser[0]], zoom: 15.5, duration: 600 });
            }
          } else if (cmd.type === 'RECENTER_NAV') {
            isFollowingNav = true;
            engageNavCamera(lastKnownUser, lastKnownHeading, 750, false);
          } else if (cmd.type === 'CENTER_USER') {
            if (lastRouteData) {
              isFollowingNav = true;
              engageNavCamera(lastKnownUser, lastKnownHeading, 750, false);
            } else {
              map.flyTo({
                center: [lastKnownUser[1], lastKnownUser[0]],
                zoom: 16.5,
                pitch: is3DEnabled ? 48 : 0,
                duration: 650
              });
            }
          } else if (cmd.type === 'ZOOM_IN') {
            map.zoomIn({ duration: 220, easing: easeOutQuint });
          } else if (cmd.type === 'ZOOM_OUT') {
            map.zoomOut({ duration: 220, easing: easeOutQuint });
          } else if (cmd.type === 'UPDATE_USER') {
            var hasActiveRoute = Boolean(lastRouteData && Array.isArray(lastRouteData.coordinates) && lastRouteData.coordinates.length >= 2);
            if (typeof cmd.followNav === 'boolean') {
              isFollowingNav = hasActiveRoute && cmd.followNav;
            }
            if (typeof cmd.userHeading === 'number') {
              lastKnownHeading = cmd.userHeading;
            } else if (!hasActiveRoute) {
              lastKnownHeading = null;
            }
            if (Array.isArray(cmd.userLocation) && cmd.userLocation.length === 2) {
              lastKnownUser = cmd.userLocation;
              photos.locate(lastKnownUser);
              ensureUserMarker(cmd.userLocation, lastKnownHeading, hasActiveRoute, Boolean(cmd.isSimulatingWalk));
              syncRadiusLayer(cmd.radiusCenter || cmd.userLocation, hasActiveRoute ? 0 : (cmd.searchRadiusMeters || 0), false);
              if (hasActiveRoute && isFollowingNav) {
                feedSpringCamera(
                  cmd.userLocation,
                  lastKnownHeading,
                  true,
                  Boolean(cmd.isSimulatingWalk)
                );
              } else {
                stopSpringCameraFollow();
                var latD = Math.abs(prevUserCenter[0] - cmd.userLocation[0]);
                var lngD = Math.abs(prevUserCenter[1] - cmd.userLocation[1]);
                if (!hasActiveRoute && (latD > 0.012 || lngD > 0.012)) {
                  map.flyTo({
                    center: [cmd.userLocation[1], cmd.userLocation[0]],
                    zoom: 15.6,
                    duration: 680,
                    easing: easeOutQuint
                  });
                }
              }
              prevUserCenter = cmd.userLocation;
            }
          } else if (cmd.type === 'SET_3D') {
            is3DEnabled = !!cmd.enabled;
            if (styleReady) {
              applyMapboxOrOsmEnhancements(map, currentTile, is3DEnabled, currentLightPreset);
            }
            map.easeTo({
              pitch: is3DEnabled ? 50 : 0,
              bearing: is3DEnabled ? -14 : 0,
              duration: 480,
              easing: easeOutQuint
            });
          } else if (cmd.type === 'SET_LIGHT' && cmd.preset) {
            currentLightPreset = cmd.preset;
            if (styleReady) {
              applyMapboxOrOsmEnhancements(map, currentTile, is3DEnabled, currentLightPreset);
            }
            syncHcmcFocusLayer(isFocusHcmcOnly, false);
            syncRouteLayer(lastRouteData, false);
          } else if (cmd.type === 'FIT_SCOPE') {
            isFollowingNav = false;
            stopSpringCameraFollow();
            syncHcmcFocusLayer(Boolean(cmd.focusHcmcOnly), true);
          } else if (cmd.type === 'FLY_TO' && typeof cmd.lat === 'number' && typeof cmd.lng === 'number') {
            stopSpringCameraFollow();
            if (cmd.focusSite && usePhotos(currentTile)) photos.fly(cmd, cmd.zoom || 16, true);
            else map.flyTo({ center: [cmd.lng, cmd.lat], zoom: cmd.zoom || 16, duration: 600, easing: easeOutQuint });
          } else if (cmd.type === 'RESIZE') {
            try { map.resize(); } catch (e) {}
          }
        };

        window.addEventListener('message', function(event) {
          try {
            var data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
            if (!data || data.target !== 'shg-map' || data.mapId !== MAP_ID) return;
            if (data.type === 'UPDATE_STATE') {
              window.__SHG_UPDATE__(data.payload);
            } else if (data.type === 'CMD') {
              window.__SHG_CMD__(data.command);
            }
          } catch (err) {}
        });

        // The bridge is ready now. Tile loading can take much longer than routing.
        map.on('load', function() {
          map.resize();
          notifyVisualReady();
        });
        postToHost({ type: 'MAP_READY', engine: USE_MAPBOX ? 'mapbox-gl-v3' : 'maplibre-osm-3d' });
      }

      function initLeafletFallback() {
        var css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(css);

        var sc = document.createElement('script');
        sc.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
        sc.onload = function() {
          var vnLeafletBounds = L.latLngBounds(
            [VIETNAM_MAX_BOUNDS[0][1], VIETNAM_MAX_BOUNDS[0][0]],
            [VIETNAM_MAX_BOUNDS[1][1], VIETNAM_MAX_BOUNDS[1][0]]
          );
          var hcmcLeafletBounds = L.latLngBounds(
            [HCMC_MAX_BOUNDS[0][1], HCMC_MAX_BOUNDS[0][0]],
            [HCMC_MAX_BOUNDS[1][1], HCMC_MAX_BOUNDS[1][0]]
          );
          var leafletFocusHcmc = Boolean(INITIAL_FOCUS_HCMC);
          var map = L.map('map', {
            center: INITIAL_CENTER,
            zoom: 15,
            minZoom: leafletFocusHcmc ? 9 : 5,
            maxBounds: leafletFocusHcmc ? hcmcLeafletBounds : vnLeafletBounds,
            maxBoundsViscosity: 1.0,
            zoomControl: false,
            tapHold: false
          });
          var userPanned = false;
          var following = false;
          map.on('dragstart', function() {
            userPanned = true;
            if (following) {
              following = false;
              postToHost({ type: 'NAV_FOLLOW_CHANGED', following: false });
            }
          });
          function reportCamera() {
            var center = map.getCenter();
            postToHost({ type: 'CAMERA', lat: center.lat, lng: center.lng, zoom: map.getZoom(), dragged: userPanned });
            userPanned = false;
          }
          map.on('moveend', reportCamera);
          reportCamera();
          var tileUrl = INITIAL_TILE.url;
          var tileLayer = L.tileLayer(tileUrl, {
            subdomains: INITIAL_TILE.subdomains || 'abc',
            attribution: INITIAL_TILE.attribution || '',
            maxZoom: 19
          }).addTo(map);
          var maskLayer = L.layerGroup().addTo(map);
          var sitesLayer = L.layerGroup().addTo(map);
          var routeLayer = L.layerGroup().addTo(map);
          var leafletRoute = null;
          var userLayer = L.layerGroup().addTo(map);
          var userMarker = null;
          var lastKnownUser = INITIAL_CENTER;
          var lastKnownSites = [];
          var photos = createPhotoLayer(map, null);
          var tile = INITIAL_TILE;

          function renderLeafletHcmcMask(enabled, shouldAdjustCamera) {
            maskLayer.clearLayers();
            map.setMaxBounds(enabled ? hcmcLeafletBounds : vnLeafletBounds);
            map.setMinZoom(enabled ? 8 : 5);
            var outer = [[-25, 60], [50, 60], [50, 160], [-25, 160]];
            if (enabled) {
              var hcmcHoles = HCMC_BOUNDARY_RINGS.map(function(ring) {
                return ring.map(function(pt) { return [pt[1], pt[0]]; });
              });
              L.polygon([outer].concat(hcmcHoles), {
                color: '#FFFFFF',
                weight: 3,
                opacity: 0.9,
                fillColor: '#FAF9F5',
                fillOpacity: 0.74,
                interactive: false
              }).addTo(maskLayer);
              hcmcHoles.forEach(function(hole) {
                L.polyline(hole, {
                  color: '#166E53',
                  weight: 1.8,
                  opacity: 0.8,
                  interactive: false
                }).addTo(maskLayer);
              });
            }
            var vnHoles = VIETNAM_BOUNDARY_RINGS.map(function(ring) {
              return ring.map(function(pt) { return [pt[1], pt[0]]; });
            });
            L.polygon([outer].concat(vnHoles), {
              color: '#166E53',
              weight: 1.5,
              opacity: 0.55,
              fillColor: '#FAF9F5',
              fillOpacity: 1.0,
              interactive: false
            }).addTo(maskLayer);
            OUTSIDE_VN_DEV_LABELS_GEOJSON.features.forEach(function(f) {
              var c = f.geometry.coordinates;
              L.marker([c[1], c[0]], {
                interactive: false,
                icon: L.divIcon({
                  className: 'custom-heritage-marker',
                  html: '<div style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;background:#FFFFFF;border:1px solid #E2E8E4;color:#3E564E;font-size:11px;font-weight:700;white-space:nowrap;"><span style="width:6px;height:6px;border-radius:999px;background:#166E53;"></span>Đang phát triển</div>',
                  iconSize: [124, 26],
                  iconAnchor: [62, 13]
                })
              }).addTo(maskLayer);
            });
            if (shouldAdjustCamera) {
              var target = enabled ? HCMC_FOCUS_BOUNDS : VIETNAM_FOCUS_BOUNDS;
              map.fitBounds([
                [target[0][1], target[0][0]],
                [target[1][1], target[1][0]]
              ], { padding: [36, 56] });
            }
          }

          renderLeafletHcmcMask(leafletFocusHcmc, false);

          bindPlaceHold(map, function(point) {
            if (leafletRoute) return;
            var p = map.containerPointToLatLng(point);
            postToHost({ type: 'MAP_LONG_PRESS', lat: p.lat, lng: p.lng });
          });

          window.__SHG_UPDATE__ = function(state) {
            if (!state) return;
            if (typeof state.focusHcmcOnly === 'boolean' && state.focusHcmcOnly !== leafletFocusHcmc) {
              leafletFocusHcmc = state.focusHcmcOnly;
              renderLeafletHcmcMask(leafletFocusHcmc, true);
            }
            var changedStyle = state.tileConfig && tile.id !== state.tileConfig.id;
            if (state.tileConfig) tile = state.tileConfig;
            if (state.tileConfig && state.tileConfig.url && tileUrl !== state.tileConfig.url) {
              tileUrl = state.tileConfig.url;
              map.removeLayer(tileLayer);
              tileLayer = L.tileLayer(state.tileConfig.url, {
                subdomains: state.tileConfig.subdomains || 'abc',
                maxZoom: 19
              }).addTo(map);
            }
            if (Array.isArray(state.userLocation)) {
              lastKnownUser = state.userLocation;
              if (!userMarker) {
                userMarker = L.marker(state.userLocation, {
                  draggable: false, interactive: false,
                  icon: L.divIcon({
                    className: 'custom-user-marker',
                    html: createUserMarkerElement().outerHTML,
                    iconSize: [56, 56],
                    iconAnchor: [28, 28]
                  })
                }).addTo(userLayer);
              } else {
                userMarker.setLatLng(state.userLocation);
              }
            }
            if (Array.isArray(state.sites)) {
              lastKnownSites = state.sites;
              sitesLayer.clearLayers();
              if (state.showRestaurants) {
                (state.restaurants || []).forEach(function(res) {
                  L.circleMarker([res.lat, res.lng], {
                    radius: 7, color: '#fff', weight: 2, fillColor: '#b65c12', fillOpacity: 1,
                    bubblingMouseEvents: false
                  }).addTo(sitesLayer).on('click', function() {
                    postToHost({ type: 'RESTAURANT_CLICK', siteId: res.siteId, restaurantId: res.id });
                  });
                });
              }
              photos.update(usePhotos(tile) ? state.sites : [], lastKnownUser);
              if (!usePhotos(tile)) state.sites.forEach(function(site) {
                var m = L.marker([site.lat, site.lng], {
                  icon: L.divIcon({
                    className: 'custom-heritage-marker',
                    html: createSiteMarkerElement(site).outerHTML,
                    iconSize: site.isSelected ? [188, 40] : [36, 36],
                    iconAnchor: site.isSelected ? [94, 40] : [18, 18]
                  })
                }).addTo(sitesLayer);
                m.on('click', function(ev) {
                  L.DomEvent.stopPropagation(ev);
                  postToHost({ type: 'SITE_CLICK', siteId: site.id });
                });
              });
            }
            var next = state.route;
            if (!changedStyle && (next && next.key) === (leafletRoute && leafletRoute.key)) return;
            leafletRoute = next;
            following = false;
            routeLayer.clearLayers();
            if (next && next.coordinates.length > 1) {
              L.polyline(next.coordinates, { color: '#1E3A8A', weight: 9, interactive: false }).addTo(routeLayer);
              L.polyline(next.coordinates, { color: '#2563EB', weight: 5, interactive: false }).addTo(routeLayer);
              var destinationSite = usePhotos(tile) && next.destinationSite;
              var pinPosition = destinationSite ? [destinationSite.lat, destinationSite.lng] : next.destination;
              if (pinPosition[0] !== next.destination[0] || pinPosition[1] !== next.destination[1]) {
                L.marker(next.destination, {
                  interactive: false, icon: L.divIcon({ className: 'custom-dest-marker',
                    html: createDestMarkerElement().outerHTML, iconSize: [34, 34], iconAnchor: [17, 17] })
                }).addTo(routeLayer);
              }
              L.marker(pinPosition, {
                interactive: false,
                icon: L.divIcon(destinationSite ? {
                  className: 'custom-dest-marker', html: photoPin(destinationSite, 76, 1, true),
                  iconSize: [76, 84], iconAnchor: [38, 84]
                } : {
                  className: 'custom-dest-marker', html: createDestMarkerElement().outerHTML,
                  iconSize: [34, 34], iconAnchor: [17, 17]
                })
              }).addTo(routeLayer);
              fitLeafletRoute();
            }
          };

          function fitLeafletRoute() {
            // fitBounds cancels flyTo. stop() also starts a zoom-snap animation
            // at fractional zooms, which can overwrite the new route bounds.
            var bounds = L.latLngBounds(leafletRoute.coordinates);
            bounds.extend(leafletRoute.origin);
            bounds.extend(leafletRoute.destination);
            if (usePhotos(tile) && leafletRoute.destinationSite) {
              bounds.extend([leafletRoute.destinationSite.lat, leafletRoute.destinationSite.lng]);
            }
            map.fitBounds(bounds, {
              paddingTopLeft: [44, usePhotos(tile) && leafletRoute.destinationSite ? 110 : 60],
              paddingBottomRight: [56, routeBottomInset()], maxZoom: 17, animate: false
            });
          }

          window.__SHG_CMD__ = function(cmd) {
            if (!cmd) return;
            if (cmd.type === 'RESIZE') map.invalidateSize();
            if (cmd.type === 'RECENTER_NAV') { following = true; map.flyTo(lastKnownUser, 17); }
            if (cmd.type === 'FLY_TO') {
              if (cmd.focusSite && usePhotos(tile)) photos.fly(cmd, cmd.zoom || 16, true);
              else map.flyTo([cmd.lat, cmd.lng], Math.round(cmd.zoom || 16), { duration: 0.45 });
            }
            if (cmd.type === 'UPDATE_USER' && cmd.userLocation) {
              lastKnownUser = cmd.userLocation;
              photos.locate(lastKnownUser);
              if (userMarker) userMarker.setLatLng(lastKnownUser);
              following = !!leafletRoute && cmd.followNav;
              if (following) map.panTo(lastKnownUser, { animate: false });
            }
            if (cmd.type === 'CENTER_USER') map.flyTo(lastKnownUser, 16);
            if (cmd.type === 'ZOOM_IN') map.zoomIn();
            if (cmd.type === 'ZOOM_OUT') map.zoomOut();
            if (cmd.type === 'FIT_SCOPE') {
              leafletFocusHcmc = Boolean(cmd.focusHcmcOnly);
              renderLeafletHcmcMask(leafletFocusHcmc, true);
            }
            if (cmd.type === 'FIT_ALL') {
              following = false;
              if (leafletRoute) return fitLeafletRoute();
              var pts = [lastKnownUser].concat(lastKnownSites.map(function(s) { return [s.lat, s.lng]; }));
              if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [36, 60] });
            }
          };

          window.addEventListener('message', function(event) {
            try {
              var data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
              if (!data || data.target !== 'shg-map' || data.mapId !== MAP_ID) return;
              if (data.type === 'UPDATE_STATE') window.__SHG_UPDATE__(data.payload);
              if (data.type === 'CMD') window.__SHG_CMD__(data.command);
            } catch (err) {}
          });

          setTimeout(function() {
            map.invalidateSize();
            postToHost({ type: 'MAP_READY', engine: 'leaflet-osm-fallback' });
            postToHost({ type: 'MAP_VISUAL_READY', engine: 'leaflet-osm-fallback' });
          }, 80);
        };
        document.head.appendChild(sc);
      }

      function hasWebGL() {
        try {
          var c = document.createElement('canvas');
          return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl') || c.getContext('webgl2')));
        } catch (e) {
          return false;
        }
      }

      function boot() {
        if (!hasWebGL()) {
          initLeafletFallback();
          return;
        }
        var targetGlobal = USE_MAPBOX ? window.mapboxgl : window.maplibregl;
        if (typeof targetGlobal === 'undefined') {
          if (!USE_MAPBOX) {
            var fallback = document.createElement('script');
            fallback.src = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js';
            fallback.onload = function() {
              if (typeof window.maplibregl !== 'undefined') initGlMap();
              else initLeafletFallback();
            };
            fallback.onerror = initLeafletFallback;
            document.head.appendChild(fallback);
          } else {
            initLeafletFallback();
          }
          return;
        }
        try {
          initGlMap();
        } catch (err) {
          initLeafletFallback();
        }
      }

      boot();
    })();
  </script>
</body>
</html>`;
}

function renderStepIcon(maneuverType: RouteStep['maneuverType']) {
  switch (maneuverType) {
    case 'turn-left':
      return <CornerUpLeft size={14} color={COLORS.ink} />;
    case 'turn-right':
      return <CornerUpRight size={14} color={COLORS.ink} />;
    case 'arrive':
      return <Flag size={14} color={COLORS.visited} />;
    case 'depart':
      return <Navigation size={14} color={COLORS.accentDeep} />;
    default:
      return <ArrowUp size={14} color={COLORS.ink} />;
  }
}

interface MapUiCopy {
  directions: string;
  mapScope: string;
  hcmcLabel: string;
  vietnamLabel: string;
  fitAllSites: string;
  lightingPrefix: string;
  changeToken: string;
  addToken: string;
  recenter3D: string;
  routingLoading: string;
  simulating: string;
  simulateWalk: string;
  simulateBike: string;
  simulateCar: string;
  arrivedCheckIn: string;
  stepsTitle: (count: number) => string;
  stepsShort: (count: number) => string;
  modes: Record<TravelMode, string>;
  tileLabels: Record<BaseMapStyle, string>;
  lightLabels: Record<MapboxLightPreset, string>;
}

const MAP_UI_COPY: Record<SupportedLanguage, MapUiCopy> = {
  vi: {
    directions: 'Dẫn đường',
    mapScope: 'Phạm vi bản đồ',
    hcmcLabel: 'TP.HCM',
    vietnamLabel: 'Việt Nam',
    fitAllSites: 'Xem toàn cảnh di sản',
    lightingPrefix: 'Ánh sáng',
    changeToken: 'Đổi Mapbox Token',
    addToken: 'Nhập Mapbox Token',
    recenter3D: 'Bám theo hướng đi 3D',
    routingLoading: 'Đang tính lộ trình trên bản đồ…',
    simulating: 'Đang di chuyển…',
    simulateWalk: 'Mô phỏng đi bộ',
    simulateBike: 'Mô phỏng xe máy',
    simulateCar: 'Mô phỏng ô tô',
    arrivedCheckIn: 'Đã đến · Check-in',
    stepsTitle: (n) => `Chỉ dẫn từng chặng (${n} bước)`,
    stepsShort: (n) => `${n} bước`,
    modes: { walking: 'Đi bộ', motorbike: 'Xe máy', car: 'Ô tô' },
    tileLabels: {
      mapbox_standard: 'Mapbox 3D Chuẩn',
      mapbox_streets: 'Mapbox Đường phố',
      mapbox_satellite: 'Mapbox Vệ tinh',
      mapbox_outdoors: 'Mapbox Địa hình',
      osm_3d: 'Bản đồ 3D',
      osm_bright: 'Bản đồ Sáng',
      osm_hot: 'Bản đồ Chi tiết',
      satellite: 'Vệ tinh',
    },
    lightLabels: {
      dawn: 'Bình minh',
      day: 'Ban ngày',
      dusk: 'Hoàng hôn',
      night: 'Ban đêm',
    },
  },
  en: {
    directions: 'Directions',
    mapScope: 'Map area',
    hcmcLabel: 'HCMC',
    vietnamLabel: 'Vietnam',
    fitAllSites: 'View all sites',
    lightingPrefix: 'Lighting',
    changeToken: 'Change Mapbox Token',
    addToken: 'Add Mapbox Token',
    recenter3D: 'Recenter 3D',
    routingLoading: 'Calculating route…',
    simulating: 'Moving…',
    simulateWalk: 'Preview walk',
    simulateBike: 'Preview scooter',
    simulateCar: 'Preview drive',
    arrivedCheckIn: 'Arrived · Check in',
    stepsTitle: (n) => `Turn-by-turn (${n} steps)`,
    stepsShort: (n) => `${n} steps`,
    modes: { walking: 'Walk', motorbike: 'Scooter', car: 'Car' },
    tileLabels: {
      mapbox_standard: 'Mapbox Standard 3D',
      mapbox_streets: 'Mapbox Streets',
      mapbox_satellite: 'Satellite 3D',
      mapbox_outdoors: 'Terrain',
      osm_3d: 'Standard 3D',
      osm_bright: 'Light Map',
      osm_hot: 'Street Detail',
      satellite: 'Satellite',
    },
    lightLabels: {
      dawn: 'Dawn',
      day: 'Day',
      dusk: 'Dusk',
      night: 'Night',
    },
  },
  fr: {
    directions: 'Itinéraire',
    mapScope: 'Zone de carte',
    hcmcLabel: 'HCMC',
    vietnamLabel: 'Vietnam',
    fitAllSites: 'Voir tous les sites',
    lightingPrefix: 'Éclairage',
    changeToken: 'Changer le token Mapbox',
    addToken: 'Ajouter un token Mapbox',
    recenter3D: 'Recentrer 3D',
    routingLoading: 'Calcul de l’itinéraire…',
    simulating: 'En cours…',
    simulateWalk: 'Simuler à pied',
    simulateBike: 'Simuler scooter',
    simulateCar: 'Simuler voiture',
    arrivedCheckIn: 'Arrivé · Check-in',
    stepsTitle: (n) => `Étapes (${n})`,
    stepsShort: (n) => `${n} étapes`,
    modes: { walking: 'À pied', motorbike: 'Scooter', car: 'Voiture' },
    tileLabels: {
      mapbox_standard: 'Mapbox Standard 3D',
      mapbox_streets: 'Rues',
      mapbox_satellite: 'Satellite 3D',
      mapbox_outdoors: 'Relief',
      osm_3d: 'Plan 3D',
      osm_bright: 'Plan clair',
      osm_hot: 'Détaillé',
      satellite: 'Satellite',
    },
    lightLabels: {
      dawn: 'Aube',
      day: 'Jour',
      dusk: 'Crépuscule',
      night: 'Nuit',
    },
  },
  zh: {
    directions: '导航',
    mapScope: '地图范围',
    hcmcLabel: '胡志明市',
    vietnamLabel: '越南全境',
    fitAllSites: '查看全部景点',
    lightingPrefix: '光照',
    changeToken: '更换 Mapbox 密钥',
    addToken: '输入 Mapbox 密钥',
    recenter3D: '回到 3D 导航视角',
    routingLoading: '正在规划路线…',
    simulating: '移动中…',
    simulateWalk: '模拟步行',
    simulateBike: '模拟摩托',
    simulateCar: '模拟驾车',
    arrivedCheckIn: '已到达 · 打卡',
    stepsTitle: (n) => `分段导航（${n} 步）`,
    stepsShort: (n) => `${n} 步`,
    modes: { walking: '步行', motorbike: '摩托', car: '驾车' },
    tileLabels: {
      mapbox_standard: '标准 3D 地图',
      mapbox_streets: '街道地图',
      mapbox_satellite: '3D 卫星图',
      mapbox_outdoors: '地形图',
      osm_3d: '标准 3D',
      osm_bright: '简洁浅色',
      osm_hot: '详细街区',
      satellite: '卫星影像',
    },
    lightLabels: {
      dawn: '清晨',
      day: '白天',
      dusk: '黄昏',
      night: '夜晚',
    },
  },
  ja: {
    directions: '経路案内',
    mapScope: '表示エリア',
    hcmcLabel: 'ホーチミン',
    vietnamLabel: 'ベトナム',
    fitAllSites: '全スポットを表示',
    lightingPrefix: 'ライティング',
    changeToken: 'Mapbox トークン変更',
    addToken: 'Mapbox トークン入力',
    recenter3D: '3D 視点に戻す',
    routingLoading: 'ルートを計算中…',
    simulating: '移動中…',
    simulateWalk: '徒歩プレビュー',
    simulateBike: 'バイクプレビュー',
    simulateCar: '車プレビュー',
    arrivedCheckIn: '到着 · チェックイン',
    stepsTitle: (n) => `ルート案内（${n}ステップ）`,
    stepsShort: (n) => `${n}件`,
    modes: { walking: '徒歩', motorbike: 'バイク', car: '車' },
    tileLabels: {
      mapbox_standard: '標準 3D',
      mapbox_streets: 'ストリート',
      mapbox_satellite: '衛星 3D',
      mapbox_outdoors: '地形',
      osm_3d: '標準 3D',
      osm_bright: 'ライト',
      osm_hot: '詳細マップ',
      satellite: '航空写真',
    },
    lightLabels: {
      dawn: '夜明け',
      day: '昼間',
      dusk: '夕方',
      night: '夜間',
    },
  },
};

export const MapExplorer: React.FC<MapExplorerProps> = React.memo(({
  userLocation,
  userHeading = null,
  sites,
  itineraryOrder,
  restaurants,
  focusedRestaurant: restaurantSelection,
  setFocusedRestaurant: onRestaurantSelection,
  selectedSiteId,
  visitedRecords,
  selectedLanguage,
  activeRoute,
  travelMode = 'walking',
  onChangeTravelMode,
  isRoutingLoading = false,
  activeWalkSeconds,
  isSimulatingWalk,
  searchRadiusMeters,
  focusHcmcOnly = true,
  isVisible = true,
  onToggleFocusHcmcOnly,
  onSelectSite,
  onStartRouteToSite,
  onStartRouteToRestaurant,
  onSimulateWalkAlongRoute,
  onFinishWalkAndCheckIn,
  onCancelRoute, onBack, onCameraChange, radiusCenter,
  onMoveUserLocation,
  onDetectRealGps,
  onOpenGlobalAiChat,
  externalFocusTarget = null,
  hideInternalSitePreview = false,
  onPinSelectSite,
  topLeftOverlayOffset,
  topLeftOverlayLeft,
  topRightOverlayOffset,
  bottomRightOverlayOffset,
  showRestaurantsOverride,
  onToggleRestaurantsOverride,
  weather = null,
  hazardRefreshNonce = 0,
}) => {
  const [runtimeMapboxToken, setRuntimeMapboxToken] = useState<string>('');
  const [tokenLoaded, setTokenLoaded] = useState<boolean>(false);
  const [showTokenModal, setShowTokenModal] = useState<boolean>(false);
  const [tokenDraft, setTokenDraft] = useState<string>('');
  const [tokenError, setTokenError] = useState<string | null>(null);

  const activeMapboxToken = useMemo(
    () => resolveMapboxAccessToken(runtimeMapboxToken),
    [runtimeMapboxToken]
  );
  const isMapboxActive = Boolean(activeMapboxToken);

  const availableStyles = useMemo(
    () => getAvailableMapStyles(activeMapboxToken),
    [activeMapboxToken]
  );

  const [mapStyle, setMapStyle] = useState<BaseMapStyle>(() =>
    getDefaultMapStyle()
  );
  const [is3DView, setIs3DView] = useState<boolean>(true);
  const [autoLightByTime, setAutoLightByTime] = useState<boolean>(true);
  const [lightPreset, setLightPreset] = useState<MapboxLightPreset>(() =>
    getRealtimeLightPreset()
  );
  const [clockLabel, setClockLabel] = useState<string>(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });
  const [showRestaurantsInternal, setShowRestaurantsInternal] =
    useState<boolean>(true);
  const showRestaurantsOnMap =
    typeof showRestaurantsOverride === 'boolean'
      ? showRestaurantsOverride
      : showRestaurantsInternal;
  const handleToggleRestaurants = useCallback(() => {
    const next = !showRestaurantsOnMap;
    if (onToggleRestaurantsOverride) {
      onToggleRestaurantsOverride(next);
    } else {
      setShowRestaurantsInternal(next);
    }
  }, [onToggleRestaurantsOverride, showRestaurantsOnMap]);
  const [showTrafficLayer, setShowTrafficLayer] = useState<boolean>(false);
  const [showHazardsLayer, setShowHazardsLayer] = useState<boolean>(true);
  const [previewFloodRiskZones, setPreviewFloodRiskZones] =
    useState<boolean>(false);
  const [hazards, setHazards] = useState<MapHazardItem[]>([]);
  const [focusedHazard, setFocusedHazard] = useState<MapHazardItem | null>(null);
  const [isRefreshingHazards, setIsRefreshingHazards] = useState<boolean>(false);
  const [hazardToast, setHazardToast] = useState<string | null>(null);
  const [showStyleMenu, setShowStyleMenu] = useState<boolean>(false);
  const [tappedPlace, setTappedPlace] = useState<{
    name: string;
    lat: number;
    lng: number;
  } | null>(null);
  const [focusedSite, setFocusedSite] = useState<HeritageSite | null>(null);
  const [localRestaurant, setLocalRestaurant] = useState<RestaurantSelection | null>(null);
  const focusedRestaurant = restaurantSelection === undefined ? localRestaurant : restaurantSelection;
  const setFocusedRestaurant = onRestaurantSelection ?? setLocalRestaurant;
  useEffect(() => {
    if (focusedRestaurant || selectedSiteId) {
      setTappedPlace(null);
      setFocusedHazard(null);
      if (focusedRestaurant) setFocusedSite(null);
    }
  }, [focusedRestaurant, selectedSiteId]);
  const [stepsExpanded, setStepsExpanded] = useState<boolean>(false);
  const [navHeight, setNavHeight] = useState(250);
  const [followedRoute, setFollowedRoute] = useState<WalkingRouteResult | null>(null);
  const isFollowingNav = !!activeRoute && followedRoute === activeRoute;
  const setIsFollowingNav = useCallback((follow: boolean) => {
    setFollowedRoute(follow ? activeRoute : null);
  }, [activeRoute]);
  const [isMapReady, setIsMapReady] = useState<boolean>(false);
  const [isMapVisualReady, setIsMapVisualReady] = useState<boolean>(false);
  const [showMapLoader, setShowMapLoader] = useState<boolean>(true);
  const mapLoaderOpacity = useRef(new Animated.Value(1)).current;

  // Load saved Mapbox token from AsyncStorage (if user entered it in-app)
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(MAPBOX_TOKEN_STORAGE_KEY)
      .then((saved) => {
        if (!mounted) return;
        if (saved && isValidMapboxPublicToken(saved)) {
          setRuntimeMapboxToken(saved.trim());
          setMapStyle('mapbox_standard');
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setTokenLoaded(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Unique mapId per engine mode so iframe/WebView cleanly reboots when switching between OSM & Mapbox GL JS
  const mapId = useMemo(
    () =>
      `explorer-${isMapboxActive ? 'mbx' : 'osm'}-${Math.random().toString(36).slice(2, 8)}`,
    [isMapboxActive, activeMapboxToken]
  );

  useEffect(() => {
    setIsMapReady(false);
    setIsMapVisualReady(false);
    setShowMapLoader(true);
    mapLoaderOpacity.setValue(1);
    const safetyTimer = setTimeout(() => {
      setIsMapVisualReady(true);
    }, 2800);
    return () => clearTimeout(safetyTimer);
  }, [mapId, mapLoaderOpacity]);

  useEffect(() => {
    if (!isMapVisualReady) return;
    Animated.timing(mapLoaderOpacity, {
      toValue: 0,
      duration: 240,
      useNativeDriver: Platform.OS !== 'web',
    }).start(({ finished }) => {
      if (finished) setShowMapLoader(false);
    });
  }, [isMapVisualReady, mapLoaderOpacity]);

  const webViewRef = useRef<WebView<{}> | null>(null);
  const iframeRef = useRef<{
    contentWindow?: { postMessage: (msg: string, targetOrigin: string) => void };
  } | null>(null);
  const latestPayloadRef = useRef<MapStatePayload | null>(null);

  const initialHtml = useMemo(
    () =>
      buildExplorerMapHtml(
        mapId,
        userLocation,
        getTileConfig(getDefaultMapStyle(activeMapboxToken)),
        activeMapboxToken,
        focusHcmcOnly,
        getRealtimeLightPreset(),
        `${getApiBaseUrl()}/api/v1/map/traffic-tiles/{z}/{x}/{y}.pbf`
      ),
    // Keep static HTML shell per mapId so map never reloads on minor prop updates
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapId]
  );

  useEffect(() => {
    setFollowedRoute(null);
    setStepsExpanded(false);
    if (activeRoute) {
      setFocusedSite(null);
      setFocusedHazard(null);
      setTappedPlace(null);
    }
  }, [activeRoute]);

  const sendToMap = useCallback(
    (
      message:
        | { type: 'UPDATE_STATE'; payload: MapStatePayload }
        | { type: 'CMD'; command: MapCommand }
    ) => {
      if (Platform.OS === 'web') {
        const win = iframeRef.current?.contentWindow;
        if (win) {
          win.postMessage(
            JSON.stringify({ target: 'shg-map', mapId, ...message }),
            '*'
          );
        }
        return;
      }

      if (webViewRef.current) {
        const fn =
          message.type === 'UPDATE_STATE' ? '__SHG_UPDATE__' : '__SHG_CMD__';
        const data =
          message.type === 'UPDATE_STATE' ? message.payload : message.command;
        const literal = JSON.stringify(data)
          .replace(/\u2028/g, '\\u2028')
          .replace(/\u2029/g, '\\u2029');
        webViewRef.current.injectJavaScript(
          `(function(){try{if(window.${fn}){window.${fn}(${literal});}}catch(e){}})();true;`
        );
      }
    },
    [mapId]
  );

  const currentTileConfig = useMemo(() => {
    const cfg = getTileConfig(mapStyle);
    if (cfg.requiresMapboxToken && !isMapboxActive) {
      return getTileConfig('osm_3d');
    }
    return cfg;
  }, [mapStyle, isMapboxActive]);

  // Tách riêng danh sách 97 địa điểm + 250+ quán ăn để KHÔNG phải serialize lại 60KB JSON khi chỉ đổi GPS hoặc góc la bàn!
  const serializedSites = useMemo<SerializedSiteMarker[]>(() => {
    const visitedIdSet = new Set(visitedRecords.map((r) => r.siteId));
    return sites.map((site, idx) => {
      const localName =
        (site.translations[selectedLanguage] || site.translations.vi).name;
      return {
        id: site.id,
        lat: site.lat,
        lng: site.lng,
        label: localName,
        coverImage: getOptimizedThumbUrl(site.coverImage, 240),
        photos: mapPhotoSources(site),
        stopNumber: itineraryOrder?.get(site.id),
        landmark: Boolean(site.unescoRecognized || site.nationalSpecialMonument),
        index: idx + 1,
        isVisited: visitedIdSet.has(site.id),
        isSelected:
          selectedSiteId === site.id || (!hideInternalSitePreview && focusedSite?.id === site.id),
      };
    });
  }, [sites, itineraryOrder, visitedRecords, selectedLanguage, selectedSiteId, focusedSite?.id, hideInternalSitePreview]);

  const restaurantEntries = useMemo(() => restaurants ?? sites.flatMap(parentSite =>
    parentSite.nearbyRestaurants.map(restaurant => ({ parentSite, restaurant }))
  ), [restaurants, sites]);
  const restaurantMarkers = useMemo(() => restaurantEntries.map(({ restaurant, parentSite }) => ({
    siteId: parentSite.id,
    id: restaurant.id,
    lat: restaurant.lat,
    lng: restaurant.lng,
    rating: restaurant.rating,
    source: restaurant.source,
  })), [restaurantEntries]);

  // Ref giữ trạng thái GPS/la bàn mới nhất cho full sync đầu tiên mà không ép re-build payload nặng
  const liveUserStateRef = useRef({
    userLocation,
    userHeading: userHeading ?? null,
    followNav: isFollowingNav,
    isSimulatingWalk,
    searchRadiusMeters,
  });
  liveUserStateRef.current = {
    userLocation,
    userHeading: userHeading ?? null,
    followNav: isFollowingNav,
    isSimulatingWalk,
    searchRadiusMeters,
  };

  // Tự động đồng bộ realtime (Open-Meteo · GloFAS · GDACS · TomTom · Admin) mỗi 5 phút — không cho user tự báo cáo
  const refreshMapHazards = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) setIsRefreshingHazards(true);
      try {
        const items = await fetchActiveHazards({
          weather,
          includeRiskPreview: previewFloodRiskZones,
          forceRefresh,
        });
        setHazards(items);
        if (forceRefresh) {
          setHazardToast(
            items.length > 0
              ? `Đã cập nhật realtime: ${items.length} cảnh báo đang hoạt động.`
              : 'Đã cập nhật realtime: Giao thông & thời tiết hiện thông thoáng.'
          );
        }
      } finally {
        if (forceRefresh) setIsRefreshingHazards(false);
      }
    },
    [weather, previewFloodRiskZones]
  );

  useEffect(() => {
    void refreshMapHazards(false);
  }, [refreshMapHazards, hazardRefreshNonce]);

  useEffect(() => {
    if (!isVisible) return;
    const intervalId = setInterval(() => {
      void refreshMapHazards(false);
    }, 5 * 60 * 1000);
    return () => clearInterval(intervalId);
  }, [isVisible, refreshMapHazards]);

  useEffect(() => {
    if (!hazardToast) return;
    const t = setTimeout(() => setHazardToast(null), 3200);
    return () => clearTimeout(t);
  }, [hazardToast]);

  const routeHazardHits = useMemo(() => {
    if (!activeRoute?.coordinates?.length || !hazards.length) return [];
    return findHazardsOnRoute(activeRoute.coordinates, hazards);
  }, [activeRoute, hazards]);

  const serializedHazards = useMemo<SerializedHazardPayload[]>(
    () =>
      hazards.map((h) => ({
        id: h.id,
        hazardType: h.hazardType,
        severity: h.severity,
        title: h.title,
        centerLat: h.centerLat,
        centerLng: h.centerLng,
        radiusMeters: h.radiusMeters,
        polygonCoords: h.polygonCoords,
        verified: h.verified,
        reportCount: h.reportCount,
        source: h.source,
      })),
    [hazards]
  );

  const mapStatePayload = useMemo<MapStatePayload>(() => {
    const u = liveUserStateRef.current;
    return {
      tileConfig: currentTileConfig,
      is3D: is3DView,
      lightPreset,
      selectedLanguage,
      userLocation: u.userLocation,
      userHeading: u.userHeading,
      followNav: u.followNav,
      isSimulatingWalk: u.isSimulatingWalk,
      searchRadiusMeters: u.searchRadiusMeters, radiusCenter,
      focusHcmcOnly,
      sites: activeRoute ? [] : serializedSites,
      restaurants: activeRoute ? [] : restaurantMarkers,
      showRestaurants: showRestaurantsOnMap,
      showTraffic: showTrafficLayer,
      showHazards: showHazardsLayer,
      hazards: serializedHazards,
      route:
        activeRoute && activeRoute.coordinates.length > 0
          ? {
              key: `${activeRoute.origin}:${activeRoute.destination}:${activeRoute.targetId}:${activeRoute.travelMode || travelMode}:${activeRoute.coordinates.length}:${Math.round(activeRoute.totalDistanceMeters)}`,
              origin: activeRoute.origin,
              coordinates: activeRoute.coordinates,
              destination: activeRoute.destination,
              targetName: activeRoute.targetName,
              destinationSite: activeRoute.targetType === 'heritage'
                ? serializedSites.find(site => site.id === activeRoute.targetId) : undefined,
              travelMode: activeRoute.travelMode || travelMode,
            }
          : null,
    };
  }, [
    currentTileConfig, radiusCenter,
    is3DView,
    lightPreset,
    selectedLanguage,
    focusHcmcOnly,
    serializedSites,
    restaurantMarkers,
    showRestaurantsOnMap,
    showTrafficLayer,
    showHazardsLayer,
    serializedHazards,
    activeRoute,
    travelMode,
  ]);

  const hasFlushedInitialRef = useRef<boolean>(false);

  useEffect(() => {
    latestPayloadRef.current = mapStatePayload;
    if (!isMapReady) return;
    // Cho phép flush 1 lần đầu tiên khi pre-warm ngầm, sau đó chỉ gửi khi tab Bản đồ đang hiển thị để tiết kiệm CPU
    if (!isVisible && hasFlushedInitialRef.current) return;
    hasFlushedInitialRef.current = true;
    sendToMap({ type: 'UPDATE_STATE', payload: mapStatePayload });
  }, [isMapReady, isVisible, mapStatePayload, sendToMap]);

  // Kênh siêu nhẹ (~120 bytes) chỉ cập nhật GPS/la bàn — hoàn toàn không gửi lại 97 di tích & 250 quán ăn qua bridge!
  useEffect(() => {
    if (!isMapReady || !isVisible) return;
    sendToMap({
      type: 'CMD',
      command: {
        type: 'UPDATE_USER', radiusCenter,
        userLocation,
        userHeading: userHeading ?? null,
        followNav: isFollowingNav,
        isSimulatingWalk,
        searchRadiusMeters,
      },
    });
  }, [
    isMapReady,
    isVisible,
    userLocation,
    userHeading,
    isFollowingNav,
    isSimulatingWalk,
    searchRadiusMeters, radiusCenter,
    sendToMap,
  ]);

  // Ngay khi người dùng chuyển sang tab Bản đồ -> resize tức thì + đẩy dữ liệu mới nhất (0ms reload!)
  useEffect(() => {
    if (!isVisible || !isMapReady) return;
    sendToMap({ type: 'CMD', command: { type: 'RESIZE' } });
    if (latestPayloadRef.current) {
      hasFlushedInitialRef.current = true;
      sendToMap({ type: 'UPDATE_STATE', payload: latestPayloadRef.current });
    }
  }, [isVisible, isMapReady, sendToMap]);

  // Cho phép thanh tìm kiếm nổi hoặc luồng GPS < 150m điều khiển camera FLY_TO mượt tới tọa độ chỉ định
  const lastAppliedFocusSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!externalFocusTarget || !isMapReady || activeRoute) return;
    if (externalFocusTarget.seq === lastAppliedFocusSeqRef.current) return;
    lastAppliedFocusSeqRef.current = externalFocusTarget.seq;
    setIsFollowingNav(false);
    sendToMap({
      type: 'CMD',
      command: {
        type: 'FLY_TO',
        lat: externalFocusTarget.lat,
        lng: externalFocusTarget.lng,
        zoom: externalFocusTarget.zoom ?? 16.5,
        focusSite: serializedSites.some(site => site.isSelected &&
          site.lat === externalFocusTarget.lat && site.lng === externalFocusTarget.lng),
      },
    });
  }, [externalFocusTarget, serializedSites, isMapReady, sendToMap, activeRoute, setIsFollowingNav]);

  const handleIncomingBridgeMessage = useCallback(
    (raw: unknown) => {
      let msg: MapBridgeIncomingMessage | null = null;
      try {
        msg =
          typeof raw === 'string'
            ? (JSON.parse(raw) as MapBridgeIncomingMessage)
            : (raw as MapBridgeIncomingMessage);
      } catch {
        return;
      }
      if (!msg || msg.source !== 'shg-map' || msg.mapId !== mapId) return;

      switch (msg.type) {
        case 'CAMERA':
          if ([msg.lat, msg.lng, msg.zoom].every(Number.isFinite)) onCameraChange?.(msg, msg.dragged);
          break;
        case 'MAP_READY':
          setIsMapReady(true);
          if (latestPayloadRef.current) sendToMap({ type: 'UPDATE_STATE', payload: latestPayloadRef.current });
          break;
        case 'MAP_VISUAL_READY':
          setIsMapReady(true);
          setIsMapVisualReady(true);
          break;
        case 'NAV_FOLLOW_CHANGED':
          setIsFollowingNav(Boolean(msg.following));
          break;
        case 'MAPBOX_AUTH_ERROR':
          setTokenError(
            msg.message ||
              'Mapbox Token không hợp lệ. Vui lòng kiểm tra lại token bắt đầu bằng pk.'
          );
          break;
        case 'SITE_CLICK': {
          const matched = sites.find((s) => s.id === msg.siteId);
          if (matched) {
            setShowStyleMenu(false);
            setTappedPlace(null);
            setFocusedRestaurant(null);
            setFocusedHazard(null);
            setFocusedSite(matched);
            onPinSelectSite?.(matched);
          }
          break;
        }
        case 'HAZARD_CLICK': {
          const matchedHazard = hazards.find((h) => h.id === msg.hazardId);
          if (matchedHazard) {
            setShowStyleMenu(false);
            setTappedPlace(null);
            setFocusedSite(null);
            setFocusedRestaurant(null);
            setFocusedHazard(matchedHazard);
          }
          break;
        }
        case 'RESTAURANT_CLICK': {
          const entry = restaurantEntries.find(({ parentSite, restaurant }) =>
            parentSite.id === msg.siteId && restaurant.id === msg.restaurantId
          );
          if (entry) {
            setShowStyleMenu(false);
            setTappedPlace(null);
            setFocusedSite(null);
            onPinSelectSite?.(null);
            setFocusedHazard(null);
            setFocusedRestaurant(entry);
          }
          break;
        }
        case 'MAP_LONG_PRESS':
          if (activeRoute || isRoutingLoading || !Number.isFinite(msg.lat) || !Number.isFinite(msg.lng)) break;
          setShowStyleMenu(false);
          setFocusedSite(null);
          onPinSelectSite?.(null);
          setFocusedRestaurant(null);
          setFocusedHazard(null);
          if (msg.placeName) {
            setTappedPlace({
              name: msg.placeName,
              lat: msg.lat,
              lng: msg.lng,
            });
          } else {
            setTappedPlace(null);
          }
          onMoveUserLocation(msg.lat, msg.lng);
          break;
        case 'OUTSIDE_VN_CLICK':
          setShowStyleMenu(false);
          setFocusedSite(null);
          setFocusedRestaurant(null);
          setTappedPlace({
            name: 'Khu vực ngoài Việt Nam · Đang phát triển',
            lat: msg.lat,
            lng: msg.lng,
          });
          break;
      }
    },
    [mapId, sendToMap, setIsFollowingNav, activeRoute, isRoutingLoading, onCameraChange, sites, restaurantEntries, setFocusedRestaurant, hazards, onMoveUserLocation, onPinSelectSite]
  );

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const globalWin = globalThis as unknown as {
      addEventListener?: (
        event: string,
        handler: (e: { data: unknown }) => void
      ) => void;
      removeEventListener?: (
        event: string,
        handler: (e: { data: unknown }) => void
      ) => void;
    };
    if (!globalWin.addEventListener || !globalWin.removeEventListener) return;

    const listener = (event: { data: unknown }) => {
      handleIncomingBridgeMessage(event.data);
    };
    globalWin.addEventListener('message', listener);
    return () => {
      globalWin.removeEventListener?.('message', listener);
    };
  }, [handleIncomingBridgeMessage]);

  const handleWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      handleIncomingBridgeMessage(event.nativeEvent.data);
    },
    [handleIncomingBridgeMessage]
  );

  const handleFitAllMarkers = useCallback(() => {
    setIsFollowingNav(false);
    sendToMap({ type: 'CMD', command: { type: 'FIT_ALL' } });
  }, [sendToMap, setIsFollowingNav]);

  const handleRecenterNav3D = useCallback(() => {
    setIsFollowingNav(true);
    setIs3DView(true);
    sendToMap({ type: 'CMD', command: { type: 'RECENTER_NAV' } });
  }, [sendToMap, setIsFollowingNav]);

  useEffect(() => {
    if (activeRoute && isSimulatingWalk) handleRecenterNav3D();
  }, [activeRoute, isSimulatingWalk, handleRecenterNav3D]);

  const handleCenterOnGps = useCallback(() => {
    if (activeRoute) {
      handleRecenterNav3D();
      return;
    }
    onDetectRealGps?.();
    sendToMap({ type: 'CMD', command: { type: 'CENTER_USER' } });
  }, [activeRoute, handleRecenterNav3D, onDetectRealGps, sendToMap]);

  const handleToggle3D = useCallback(() => {
    setIs3DView((prev) => {
      const next = !prev;
      sendToMap({ type: 'CMD', command: { type: 'SET_3D', enabled: next } });
      return next;
    });
  }, [sendToMap]);

  // Tự động đồng bộ ánh sáng bản đồ realtime theo giờ thực tế (mỗi 30s + khi mở lại app/tab)
  useEffect(() => {
    const syncClockAndLight = () => {
      const now = new Date();
      const nextClock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      setClockLabel((prev) => (prev === nextClock ? prev : nextClock));
      if (!autoLightByTime) return;
      const nextPreset = getRealtimeLightPreset(now);
      setLightPreset((prev) => {
        if (prev === nextPreset) return prev;
        sendToMap({ type: 'CMD', command: { type: 'SET_LIGHT', preset: nextPreset } });
        return nextPreset;
      });
    };

    syncClockAndLight();
    const timer = setInterval(syncClockAndLight, 30000);
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncClockAndLight();
    });

    let cleanupVisibility: (() => void) | undefined;
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const onVis = () => {
        if (document.visibilityState === 'visible') syncClockAndLight();
      };
      document.addEventListener('visibilitychange', onVis);
      cleanupVisibility = () => document.removeEventListener('visibilitychange', onVis);
    }

    return () => {
      clearInterval(timer);
      appStateSub.remove();
      cleanupVisibility?.();
    };
  }, [autoLightByTime, sendToMap]);

  const handleResumeRealtimeLight = useCallback(() => {
    const realtime = getRealtimeLightPreset();
    setAutoLightByTime(true);
    setLightPreset(realtime);
    sendToMap({ type: 'CMD', command: { type: 'SET_LIGHT', preset: realtime } });
  }, [sendToMap]);

  const handleCycleLightPreset = useCallback(() => {
    const order: MapboxLightPreset[] = ['dawn', 'day', 'dusk', 'night'];
    if (autoLightByTime) {
      // Đang ở chế độ tự động theo giờ -> chuyển sang xem trước khung giờ kế tiếp
      setAutoLightByTime(false);
      setLightPreset((prev) => {
        const next = order[(order.indexOf(prev) + 1) % order.length];
        sendToMap({ type: 'CMD', command: { type: 'SET_LIGHT', preset: next } });
        return next;
      });
      return;
    }
    const realtime = getRealtimeLightPreset();
    const nextIdx = (order.indexOf(lightPreset) + 1) % order.length;
    const next = order[nextIdx];
    if (next === realtime) {
      // Khi quay vòng đúng khung giờ thực tế -> bật lại chế độ tự động realtime
      setAutoLightByTime(true);
    }
    setLightPreset(next);
    sendToMap({ type: 'CMD', command: { type: 'SET_LIGHT', preset: next } });
  }, [autoLightByTime, lightPreset, sendToMap]);

  const handleOpenTokenModal = useCallback(() => {
    setShowStyleMenu(false);
    setTokenDraft(runtimeMapboxToken);
    setTokenError(null);
    setShowTokenModal(true);
  }, [runtimeMapboxToken]);

  const handleSaveMapboxToken = useCallback(async () => {
    const clean = tokenDraft.trim();
    if (!clean) {
      await AsyncStorage.removeItem(MAPBOX_TOKEN_STORAGE_KEY).catch(() => {});
      setRuntimeMapboxToken('');
      setMapStyle(getDefaultMapStyle(''));
      setTokenError(null);
      setShowTokenModal(false);
      return;
    }
    if (!isValidMapboxPublicToken(clean)) {
      setTokenError('Token Mapbox công khai phải bắt đầu bằng "pk." (Public Token).');
      return;
    }
    await AsyncStorage.setItem(MAPBOX_TOKEN_STORAGE_KEY, clean).catch(() => {});
    setRuntimeMapboxToken(clean);
    setMapStyle('mapbox_standard');
    setTokenError(null);
    setShowTokenModal(false);
  }, [tokenDraft]);

  const handleOpenExternalOsmMaps = useCallback(() => {
    if (!activeRoute) return;
    const url = buildOsmWalkingUrl(userLocation, activeRoute.destination);
    Linking.openURL(url).catch(() => {});
  }, [activeRoute, userLocation]);

  const focusedSiteMetrics = useMemo(() => {
    if (!focusedSite) return null;
    const distance = calculateDistanceMeters(
      userLocation[0],
      userLocation[1],
      focusedSite.lat,
      focusedSite.lng
    );
    const walkingSecs = estimateWalkingSeconds(distance);
    const isVisited = visitedRecords.some((r) => r.siteId === focusedSite.id);
    const localized =
      focusedSite.translations[selectedLanguage] || focusedSite.translations.vi;
    return { distance, walkingSecs, isVisited, localized };
  }, [focusedSite, userLocation, visitedRecords, selectedLanguage]);

  const focusedRestaurantDistance = useMemo(() => {
    if (!focusedRestaurant) return 0;
    return calculateDistanceMeters(
      userLocation[0],
      userLocation[1],
      focusedRestaurant.restaurant.lat,
      focusedRestaurant.restaurant.lng
    );
  }, [focusedRestaurant, userLocation]);

  const is3DCapable =
    currentTileConfig.renderMode === 'mapbox' ||
    currentTileConfig.renderMode === 'vector';
  const showLightButton = Boolean(currentTileConfig.supportsLightPreset);

  // Trên Web, dùng same-origin Blob URL thay vì `about:srcdoc` + `sandbox` để MapLibre GL Web Workers
  // (VectorTileSource & GeoJSONSource) hoạt động bình thường trên Chrome/Edge.
  const webMapBlobUrl = useMemo(() => {
    if (
      Platform.OS !== 'web' ||
      typeof Blob === 'undefined' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return null;
    }
    return URL.createObjectURL(
      new Blob([initialHtml], { type: 'text/html;charset=utf-8' })
    );
  }, [initialHtml]);

  useEffect(() => {
    if (!webMapBlobUrl || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') {
      return;
    }
    return () => {
      URL.revokeObjectURL(webMapBlobUrl);
    };
  }, [webMapBlobUrl]);

  return (
    <View style={styles.root}>
      {/* Interactive Mapbox GL JS v3 / OpenStreetMap 3D Surface */}
      <View style={styles.mapSurface}>
        {tokenLoaded ? (
          Platform.OS === 'web' ? (
            React.createElement('iframe', {
              key: mapId,
              ref: iframeRef,
              ...(webMapBlobUrl ? { src: webMapBlobUrl } : { srcDoc: initialHtml }),
              title: isMapboxActive
                ? 'DiGo Mapbox GL JS v3'
                : 'DiGo OpenStreetMap 3D',
              style: {
                width: '100%',
                height: '100%',
                border: 'none',
                display: 'block',
              },
            })
          ) : (
            <WebView<{}>
              key={mapId}
              ref={webViewRef}
              originWhitelist={['*']}
              source={{ html: initialHtml }}
              onMessage={handleWebViewMessage}
              javaScriptEnabled
              domStorageEnabled
              cacheEnabled
              androidLayerType="hardware"
              scrollEnabled={false}
              bounces={false}
              overScrollMode="never"
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              style={styles.webView}
            />
          )
        ) : (
          <View style={styles.bootCenter}>
            <ActivityIndicator size="small" color={COLORS.accent} />
          </View>
        )}

        {tokenLoaded && showMapLoader && (
          <Animated.View
            pointerEvents="none"
            style={[styles.mapLoadingOverlay, { opacity: mapLoaderOpacity }]}
          >
            <View style={styles.mapLoadingCard}>
              <ActivityIndicator size="small" color={COLORS.accent} />
              <Text style={styles.mapLoadingTitle}>
                {selectedLanguage === 'vi'
                  ? 'Đang tải bản đồ & di sản…'
                  : 'Loading map & heritage pins…'}
              </Text>
            </View>
          </Animated.View>
        )}
      </View>

      {/* Top-Left Tapped Place Indicator & Live Route Hazard Warnings */}
      {((tappedPlace && !activeRoute && !focusedSite && !focusedRestaurant && !focusedHazard) ||
        routeHazardHits.length > 0 ||
        Boolean(hazardToast)) && (
        <View
          style={[
            styles.topLeftPlaceWrap,
            typeof topLeftOverlayOffset === 'number'
              ? { top: topLeftOverlayOffset }
              : null,
            typeof topLeftOverlayLeft === 'number'
              ? { left: topLeftOverlayLeft }
              : null,
          ]}
          pointerEvents="box-none"
        >
          {tappedPlace && !activeRoute && !focusedSite && !focusedRestaurant && !focusedHazard && (
            <View style={styles.tappedPlacePill}>
              <MapPin size={13} color={COLORS.gpsBlue} />
              <Text style={styles.tappedPlaceText} numberOfLines={1}>
                {tappedPlace.name}
              </Text>
              <TouchableOpacity
                onPress={() => setTappedPlace(null)}
                hitSlop={{ top: 6, right: 6, bottom: 6, left: 6 }}
              >
                <X size={13} color={COLORS.inkMuted} />
              </TouchableOpacity>
            </View>
          )}

          {routeHazardHits.length > 0 && (
            <TouchableOpacity
              activeOpacity={0.88}
              onPress={() => {
                const first = routeHazardHits[0];
                setFocusedHazard(first);
                sendToMap({
                  type: 'CMD',
                  command: {
                    type: 'FLY_TO',
                    lat: first.centerLat,
                    lng: first.centerLng,
                    zoom: 15.2,
                  },
                });
              }}
              style={styles.routeHazardAlertPill}
            >
              <AlertTriangle size={14} color="#B91C1C" />
              <Text style={styles.routeHazardAlertText} numberOfLines={2}>
                Cảnh báo tuyến đi qua {routeHazardHits.length} vùng:{' '}
                {routeHazardHits[0].title}
              </Text>
            </TouchableOpacity>
          )}

          {hazardToast && (
            <View style={styles.hazardToastPill}>
              <Check size={13} color={COLORS.visited} />
              <Text style={styles.hazardToastText}>{hazardToast}</Text>
            </View>
          )}
        </View>
      )}

      {/* Apple Maps–Style Minimalist Top-Right Dock (Layers · 3D/2D Only) */}
      <View
        style={[
          styles.topRightControls,
          typeof topRightOverlayOffset === 'number'
            ? { top: topRightOverlayOffset }
            : null,
        ]}
        pointerEvents="box-none"
      >
        <View style={styles.controlDock}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setShowStyleMenu((prev) => !prev)}
            style={[
              styles.dockBtn,
              showStyleMenu && styles.dockBtnActive,
            ]}
            accessibilityLabel="Chọn lớp bản đồ và phạm vi hiển thị"
          >
            <Layers
              size={16}
              color={showStyleMenu ? COLORS.white : COLORS.ink}
            />
          </TouchableOpacity>

          {is3DCapable && (
            <>
              <View style={styles.dockDivider} />
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={handleToggle3D}
                style={[
                  styles.dockBtn,
                  is3DView && styles.dockBtn3DActive,
                ]}
                accessibilityLabel="Chuyển góc nhìn 2D và 3D"
              >
                <Text
                  style={[
                    styles.toggle3DText,
                    is3DView && styles.toggle3DTextActive,
                  ]}
                >
                  {is3DView ? '3D' : '2D'}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>

        {showStyleMenu && (
          <View style={styles.stylePopover}>
            <View style={styles.stylePopoverHeader}>
              <Box size={12} color={COLORS.inkMuted} />
              <Text style={styles.stylePopoverTitle}>
                {isMapboxActive ? 'Mapbox GL JS v3' : 'OpenStreetMap 3D'}
              </Text>
            </View>
            {availableStyles.map((tile) => {
              const active = currentTileConfig.id === tile.id;
              return (
                <TouchableOpacity
                  key={tile.id}
                  activeOpacity={0.8}
                  onPress={() => {
                    setMapStyle(tile.id);
                    setShowStyleMenu(false);
                  }}
                  style={[
                    styles.styleOptionRow,
                    active && styles.styleOptionRowActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.styleOptionText,
                      active && styles.styleOptionTextActive,
                    ]}
                  >
                    {(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi)
                      .tileLabels[tile.id] || tile.label}
                  </Text>
                  {active && <Check size={14} color={COLORS.accentDeep} />}
                </TouchableOpacity>
              );
            })}

            {/* Scope Switcher tucked cleanly inside Layers menu */}
            <View style={styles.popoverDivider} />
            <View style={styles.stylePopoverHeader}>
              <Globe size={12} color={COLORS.inkMuted} />
              <Text style={styles.stylePopoverTitle}>
                {(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).mapScope}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 5, paddingHorizontal: 4, paddingVertical: 4 }}>
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={() => {
                  onToggleFocusHcmcOnly?.(true);
                  sendToMap({ type: 'CMD', command: { type: 'FIT_SCOPE', focusHcmcOnly: true } });
                  setShowStyleMenu(false);
                }}
                style={[
                  styles.scopeSegBtn,
                  { flex: 1, justifyContent: 'center', backgroundColor: COLORS.surfaceMuted },
                  focusHcmcOnly && styles.scopeSegBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.scopeSegText,
                    focusHcmcOnly && styles.scopeSegTextActive,
                  ]}
                  numberOfLines={1}
                >
                  {(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).hcmcLabel}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={() => {
                  onToggleFocusHcmcOnly?.(false);
                  sendToMap({ type: 'CMD', command: { type: 'FIT_SCOPE', focusHcmcOnly: false } });
                  setShowStyleMenu(false);
                }}
                style={[
                  styles.scopeSegBtn,
                  { flex: 1, justifyContent: 'center', backgroundColor: COLORS.surfaceMuted },
                  !focusHcmcOnly && styles.scopeSegBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.scopeSegText,
                    !focusHcmcOnly && styles.scopeSegTextActive,
                  ]}
                  numberOfLines={1}
                >
                  {(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).vietnamLabel}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Fit All Heritage Sites tucked neatly inside Layers menu */}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => {
                handleFitAllMarkers();
                setShowStyleMenu(false);
              }}
              style={styles.tokenActionRow}
              accessibilityLabel={(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).fitAllSites}
            >
              <Maximize2 size={13.5} color={COLORS.ink} />
              <Text style={styles.tokenActionText}>
                {(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).fitAllSites}
              </Text>
            </TouchableOpacity>

            {/* Lighting Control tucked inside Layers menu */}
            {showLightButton && (
              <>
                <View style={styles.popoverDivider} />
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={handleCycleLightPreset}
                  onLongPress={handleResumeRealtimeLight}
                  style={styles.tokenActionRow}
                >
                  {lightPreset === 'dawn' ? (
                    <Sunrise size={14} color={COLORS.accentDeep} />
                  ) : lightPreset === 'day' ? (
                    <Sun size={14} color={COLORS.amberStar} />
                  ) : lightPreset === 'dusk' ? (
                    <Sunset size={14} color={COLORS.accentDeep} />
                  ) : (
                    <Moon size={13.5} color={COLORS.ink} />
                  )}
                  <Text style={styles.tokenActionText} numberOfLines={1}>
                    {autoLightByTime
                      ? `${(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).lightingPrefix}: ${(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).lightLabels[lightPreset] || getLightPresetLabel(lightPreset)} (${clockLabel})`
                      : `${(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).lightingPrefix}: ${(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).lightLabels[lightPreset] || getLightPresetLabel(lightPreset)}`}
                  </Text>
                </TouchableOpacity>
              </>
            )}

            <View style={styles.popoverDivider} />
            <View style={styles.stylePopoverHeader}>
              <ShieldAlert size={12} color={COLORS.inkMuted} />
              <Text style={styles.stylePopoverTitle}>
                Giao thông &amp; Ngập lụt
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setShowTrafficLayer((prev) => !prev)}
              style={[
                styles.styleOptionRow,
                showTrafficLayer && styles.styleOptionRowActive,
              ]}
            >
              <Text
                style={[
                  styles.styleOptionText,
                  showTrafficLayer && styles.styleOptionTextActive,
                ]}
              >
                Giao thông trực tiếp
              </Text>
              {showTrafficLayer && <Check size={14} color={COLORS.accent} />}
            </TouchableOpacity>
            {showTrafficLayer && (
              <View style={styles.trafficLegendRow}>
                <View style={styles.trafficLegendItem}>
                  <View style={[styles.trafficDot, { backgroundColor: '#22C55E' }]} />
                  <Text style={styles.trafficLegendText}>Thông</Text>
                </View>
                <View style={styles.trafficLegendItem}>
                  <View style={[styles.trafficDot, { backgroundColor: '#F59E0B' }]} />
                  <Text style={styles.trafficLegendText}>Đông</Text>
                </View>
                <View style={styles.trafficLegendItem}>
                  <View style={[styles.trafficDot, { backgroundColor: '#EF4444' }]} />
                  <Text style={styles.trafficLegendText}>Kẹt</Text>
                </View>
              </View>
            )}
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setShowHazardsLayer((prev) => !prev)}
              style={[
                styles.styleOptionRow,
                showHazardsLayer && styles.styleOptionRowActive,
              ]}
            >
              <Text
                style={[
                  styles.styleOptionText,
                  showHazardsLayer && styles.styleOptionTextActive,
                ]}
              >
                Ngập &amp; Cảnh báo ({hazards.length})
              </Text>
              {showHazardsLayer && <Check size={14} color={COLORS.accent} />}
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => {
                setPreviewFloodRiskZones((prev) => !prev);
                setShowHazardsLayer(true);
              }}
              style={[
                styles.styleOptionRow,
                previewFloodRiskZones && styles.styleOptionRowActive,
              ]}
            >
              <Text
                style={[
                  styles.styleOptionText,
                  previewFloodRiskZones && styles.styleOptionTextActive,
                ]}
              >
                15 điểm trũng dễ ngập
              </Text>
              {previewFloodRiskZones && (
                <Check size={14} color={COLORS.accent} />
              )}
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.8}
              disabled={isRefreshingHazards}
              onPress={() => void refreshMapHazards(true)}
              style={styles.styleOptionRow}
            >
              <Text style={styles.styleOptionText}>
                {isRefreshingHazards
                  ? 'Đang đồng bộ realtime…'
                  : 'Cập nhật realtime ngay'}
              </Text>
              {isRefreshingHazards && (
                <ActivityIndicator size="small" color={COLORS.accent} />
              )}
            </TouchableOpacity>
            <View style={styles.popoverDivider} />
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleOpenTokenModal}
              style={styles.tokenActionRow}
            >
              <KeyRound size={13} color={COLORS.gpsBlue} />
              <Text style={styles.tokenActionText}>
                {isMapboxActive
                  ? (MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).changeToken
                  : (MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).addToken}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Move both map actions together as the bottom sheet changes height. */}
      <View
        style={[
          styles.rightControls,
          activeRoute ? { bottom: navHeight + 26 } :
          (!hideInternalSitePreview && focusedSite) ||
          focusedRestaurant
            ? styles.rightControlsRaised
            : typeof bottomRightOverlayOffset === 'number'
              ? { bottom: bottomRightOverlayOffset }
              : null,
        ]}
        pointerEvents="box-none"
      >
        {onOpenGlobalAiChat && !activeRoute && !isRoutingLoading && (
          <TouchableOpacity
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Chat tổng với DiGo"
            onPress={onOpenGlobalAiChat}
            style={[styles.roundControlBtn, styles.roundControlBtnActive]}
          >
            <MessageSquareText size={21} color={COLORS.onAccent} />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={handleCenterOnGps}
          style={[
            styles.roundControlBtn,
            activeRoute && isFollowingNav && styles.roundControlBtn3DActive,
          ]}
          accessibilityLabel={
            activeRoute
              ? 'Bám theo hướng đi 3D'
              : 'Về vị trí GPS của tôi'
          }
        >
          {activeRoute ? (
            <Compass
              size={20}
              color={isFollowingNav ? COLORS.onAccent : COLORS.accentDeep}
            />
          ) : (
            <LocateFixed size={20} color={COLORS.ink} strokeWidth={2} />
          )}
        </TouchableOpacity>
      </View>

      {/* Re-center 3D Heading-Up Pill when user manually panned away during OSRM navigation */}
      {activeRoute && !isFollowingNav && !isRoutingLoading && (
        <View style={[styles.recenterNavWrap, { bottom: navHeight + 30 }]} pointerEvents="box-none">
          <TouchableOpacity
            activeOpacity={0.88}
            onPress={handleRecenterNav3D}
            style={styles.recenterNavBtn}
          >
            <Compass size={15} color={COLORS.onAccent} />
            <Text style={styles.recenterNavText}>
              {(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).recenter3D}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Routing Loading Indicator */}
      {isRoutingLoading && (
        <View style={styles.loadingWrap} pointerEvents="box-none">
          <View style={styles.loadingPill}>
            <TouchableOpacity accessibilityLabel="Quay lại" hitSlop={10} onPress={onBack ?? onCancelRoute}>
              <ArrowLeft size={20} color={COLORS.accentDeep} />
            </TouchableOpacity>
            <ActivityIndicator size="small" color={COLORS.accentDeep} />
            <Text style={styles.loadingText}>
              {(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).routingLoading}
            </Text>
          </View>
        </View>
      )}

      {/* Focused Heritage Site Quick Card */}
      {!hideInternalSitePreview &&
        focusedSite &&
        focusedSiteMetrics &&
        !activeRoute &&
        !isRoutingLoading && (
        <View style={styles.bottomCardWrap} pointerEvents="box-none">
          <View style={styles.previewCard}>
            <View style={styles.previewCardRow}>
              <Image
                source={{ uri: focusedSite.coverImage }}
                style={styles.previewThumb}
                resizeMode="cover"
              />
              <View style={styles.previewInfo}>
                <View style={styles.previewTopMeta}>
                  <View style={styles.previewTagRow}>
                    <Text style={styles.previewCity} numberOfLines={1}>
                      {focusedSite.city}
                    </Text>
                    {focusedSiteMetrics.isVisited && (
                      <View style={styles.visitedMiniBadge}>
                        <Check size={10} color={COLORS.visited} />
                        <Text style={styles.visitedMiniText}>Đã đi</Text>
                      </View>
                    )}
                  </View>
                  <TouchableOpacity
                    onPress={() => setFocusedSite(null)}
                    hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                    style={styles.closeIconBtn}
                  >
                    <X size={16} color={COLORS.inkMuted} />
                  </TouchableOpacity>
                </View>

                <Text style={styles.previewTitle} numberOfLines={1}>
                  {focusedSiteMetrics.localized.name}
                </Text>

                <View style={styles.previewMetricsRow}>
                  <Footprints size={12} color={COLORS.accentDeep} />
                  <Text style={styles.previewMetricStrong}>
                    {formatWalkingDuration(focusedSiteMetrics.walkingSecs)}
                  </Text>
                  <Text style={styles.previewMetricDot}>·</Text>
                  <Text style={styles.previewMetricMuted}>
                    {formatDistance(focusedSiteMetrics.distance)}
                  </Text>
                </View>

                <View style={styles.previewActionsRow}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => onSelectSite(focusedSite)}
                    style={styles.btnDark}
                  >
                    <Volume2 size={13} color={COLORS.accentDeep} />
                    <Text style={styles.btnDarkText}>Thuyết minh</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => onStartRouteToSite(focusedSite)}
                    style={styles.btnAccent}
                  >
                    <Navigation size={13} color={COLORS.onAccent} />
                    <Text style={styles.btnAccentText}>Dẫn đường</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        </View>
      )}

      {/* Focused Restaurant Quick Card */}
      {focusedRestaurant && !activeRoute && !isRoutingLoading && (
        <View style={styles.bottomCardWrap} pointerEvents="box-none">
          <View style={[styles.previewCard, { maxWidth: 404 }]}>
            <View style={styles.previewTopMeta}>
              <View style={{ flex: 1 }}>
                <View style={styles.previewTagRow}>
                  <Text style={styles.restaurantCuisine} numberOfLines={1}>
                    {focusedRestaurant.restaurant.cuisine}
                  </Text>
                  {focusedRestaurant.restaurant.source === 'overture' && (
                    <View style={styles.overtureBadge}>
                      <Text style={styles.overtureBadgeText}>Overture Maps</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.restaurantName} numberOfLines={1}>
                  {focusedRestaurant.restaurant.name}
                </Text>
              </View>
              <TouchableOpacity
                accessibilityLabel="Quay lại" onPress={onBack ?? (() => setFocusedRestaurant(null))}
                hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                style={styles.closeIconBtn}
              >
                <ArrowLeft size={18} color={COLORS.inkMuted} />
              </TouchableOpacity>
            </View>

            <View style={styles.restaurantMetaRow}>
              <Star
                size={13}
                color={COLORS.amberStar}
                fill={COLORS.amberStar}
              />
              <Text style={styles.previewMetricStrong}>
                {focusedRestaurant.restaurant.rating.toFixed(1)}
              </Text>
              <Text style={styles.previewMetricDot}>·</Text>
              <Text style={styles.previewMetricMuted}>
                {focusedRestaurant.restaurant.priceRange}
              </Text>
              <Text style={styles.previewMetricDot}>·</Text>
              <Text style={[styles.previewMetricMuted, { flexShrink: 1 }]}>
                <TripText place={focusedRestaurant.restaurant} interactive />
              </Text>
            </View>

            <Text style={styles.restaurantDishes} numberOfLines={2}>
              {focusedRestaurant.restaurant.address}
            </Text>
            <Text style={styles.restaurantDishes} numberOfLines={2}>
              {[focusedRestaurant.restaurant.openHours, ...focusedRestaurant.restaurant.specialtyDishes]
                .filter(Boolean).join(' · ')}
            </Text>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() =>
                onStartRouteToRestaurant?.(
                  focusedRestaurant.restaurant,
                  focusedRestaurant.parentSite
                )
              }
              style={[styles.btnAccent, { marginTop: SPACING.sm, paddingVertical: 10 }]}
            >
              <Navigation size={14} color={COLORS.onAccent} />
              <Text style={styles.btnAccentText}>
                {MAP_UI_COPY[selectedLanguage].directions}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Active Walking Navigation Bottom HUD */}
      {activeRoute && !isRoutingLoading && (
        <View style={styles.bottomCardWrap} pointerEvents="box-none">
          <View style={styles.navHudCard} onLayout={e => setNavHeight(e.nativeEvent.layout.height)}>
            <View style={styles.navHeaderRow}>
              <TouchableOpacity accessibilityLabel="Quay lại" onPress={onBack ?? onCancelRoute} style={styles.navIconBadge}>
                <ArrowLeft size={18} color={COLORS.onAccent} />
              </TouchableOpacity>

              <View style={styles.navTitleBlock}>
                <View style={styles.navStatusLine}>
                  <Text style={styles.navStatusLabel}>
                    {activeRoute.approximate ? 'Tuyến ước tính · Chưa có đường đi thực tế' : 'Đang dẫn đường'}
                  </Text>
                  <View style={styles.timerBadge}>
                    {(activeRoute.travelMode || travelMode) === 'walking' ? (
                      <Footprints size={11} color={COLORS.ink} />
                    ) : (activeRoute.travelMode || travelMode) === 'motorbike' ? (
                      <Bike size={11} color={COLORS.ink} />
                    ) : (
                      <Car size={11} color={COLORS.ink} />
                    )}
                    <Text style={styles.timerText}>
                      Đã đi: {formatTravelDuration(activeWalkSeconds, activeRoute.travelMode || travelMode)}
                    </Text>
                  </View>
                </View>

                <Text style={styles.navTargetName} numberOfLines={1}>
                  {activeRoute.targetName}
                </Text>

                <Text style={styles.navSubMetrics} accessibilityLiveRegion="polite">
                  {tripLabel(activeRoute.totalDistanceMeters, activeRoute.estimatedDurationSeconds,
                    activeRoute.travelMode || travelMode, !!activeRoute.approximate, selectedLanguage)}
                  {(activeRoute.trafficDelaySeconds || 0) >= 60
                    ? ` · +${Math.round((activeRoute.trafficDelaySeconds || 0) / 60)} phút do kẹt xe`
                    : ''}
                </Text>
              </View>

              <TouchableOpacity
                activeOpacity={0.75}
                onPress={onCancelRoute}
                style={styles.cancelNavBtn}
                accessibilityLabel="Dừng dẫn đường"
              >
                <X size={17} color={COLORS.inkSecondary} />
              </TouchableOpacity>
            </View>

            {/* Bộ chọn Phương tiện 1 chạm: Đi bộ · Xe máy · Ô tô */}
            {onChangeTravelMode && (
              <View style={styles.travelModeStrip}>
                {TRAVEL_MODE_OPTIONS.map((opt) => {
                  const active = (activeRoute.travelMode || travelMode) === opt.id;
                  const iconColor = active ? COLORS.white : COLORS.inkSecondary;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      activeOpacity={0.82}
                      onPress={() => onChangeTravelMode(opt.id)}
                      style={[
                        styles.travelModeChip,
                        active && styles.travelModeChipActive,
                      ]}
                    >
                      {opt.id === 'walking' ? (
                        <Footprints size={12} color={iconColor} />
                      ) : opt.id === 'motorbike' ? (
                        <Bike size={12} color={iconColor} />
                      ) : (
                        <Car size={12} color={iconColor} />
                      )}
                      <Text
                        style={[
                          styles.travelModeChipText,
                          active && styles.travelModeChipTextActive,
                        ]}
                      >
                        {(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).modes[opt.id] || opt.shortLabel}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <View style={styles.navActionsRow}>
              <TouchableOpacity
                activeOpacity={0.82}
                disabled={isSimulatingWalk}
                onPress={onSimulateWalkAlongRoute}
                style={[
                  styles.navSecondaryBtn,
                  isSimulatingWalk && styles.navBtnDisabled,
                ]}
              >
                <Play size={13} color={COLORS.ink} fill={COLORS.ink} />
                <Text style={styles.navSecondaryBtnText} numberOfLines={1}>
                  {isSimulatingWalk
                    ? (MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).simulating
                    : (activeRoute.travelMode || travelMode) === 'walking'
                      ? (MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).simulateWalk
                      : (activeRoute.travelMode || travelMode) === 'motorbike'
                        ? (MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).simulateBike
                        : (MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).simulateCar}
                </Text>
              </TouchableOpacity>

              {activeRoute.targetType === 'heritage' && (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={onFinishWalkAndCheckIn}
                  style={styles.navPrimaryBtn}
                >
                  <Check size={14} color={COLORS.onAccent} />
                  <Text style={styles.navPrimaryBtnText} numberOfLines={1}>
                    {(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).arrivedCheckIn}
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                activeOpacity={0.82}
                onPress={handleOpenExternalOsmMaps}
                style={styles.navExternalBtn}
                accessibilityLabel="OpenStreetMap"
              >
                <ExternalLink size={14} color={COLORS.ink} />
              </TouchableOpacity>
            </View>

            {activeRoute.steps.length > 0 && (
              <View style={styles.stepsSection}>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setStepsExpanded((prev) => !prev)}
                  style={styles.stepsToggleBar}
                >
                  <View style={styles.stepsToggleLeft}>
                    {renderStepIcon(activeRoute.steps[0].maneuverType)}
                    <Text style={styles.stepsToggleTitle} numberOfLines={1}>
                      {stepsExpanded
                        ? (MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).stepsTitle(activeRoute.steps.length)
                        : activeRoute.steps[0].instruction}
                    </Text>
                  </View>
                  <View style={styles.stepsToggleRight}>
                    <Text style={styles.stepsCountChip}>
                      {(MAP_UI_COPY[selectedLanguage] || MAP_UI_COPY.vi).stepsShort(activeRoute.steps.length)}
                    </Text>
                    {stepsExpanded ? (
                      <ChevronDown size={15} color={COLORS.inkMuted} />
                    ) : (
                      <ChevronUp size={15} color={COLORS.inkMuted} />
                    )}
                  </View>
                </TouchableOpacity>

                {stepsExpanded && (
                  <ScrollView
                    style={styles.stepsScroll}
                    contentContainerStyle={styles.stepsListContent}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator
                  >
                    {activeRoute.steps.map((step, idx) => (
                      <View key={idx} style={styles.stepItem}>
                        <View style={styles.stepIconCircle}>
                          {renderStepIcon(step.maneuverType)}
                        </View>
                        <View style={styles.stepTextWrap}>
                          <Text style={styles.stepInstruction}>
                            {idx + 1}. {step.instruction}
                          </Text>
                          <Text style={styles.stepMeta}>
                            {formatDistance(step.distanceMeters)} · ~
                            {formatWalkingDuration(step.durationSeconds)}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </ScrollView>
                )}
              </View>
            )}
          </View>
        </View>
      )}

      {/* Focused Hazard Detail Bottom Card (Flood · Traffic · Storm · Road Closure) */}
      {focusedHazard && !isRoutingLoading && (
        <View style={styles.bottomCardWrap} pointerEvents="box-none">
          <View style={styles.hazardDetailCard}>
            <View style={styles.hazardDetailHeader}>
              <View
                style={[
                  styles.hazardTypeIconBadge,
                  {
                    backgroundColor:
                      HAZARD_TYPE_META[focusedHazard.hazardType].color,
                  },
                ]}
              >
                {focusedHazard.hazardType === 'flood' ? (
                  <Waves size={16} color={COLORS.white} />
                ) : focusedHazard.hazardType === 'storm' ? (
                  <CloudRain size={16} color={COLORS.white} />
                ) : (
                  <AlertTriangle size={16} color={COLORS.white} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.hazardDetailTitle} numberOfLines={2}>
                  {focusedHazard.title}
                </Text>
                <View style={styles.hazardMetaPillRow}>
                  <View
                    style={[
                      styles.hazardSeverityBadge,
                      {
                        backgroundColor:
                          HAZARD_SEVERITY_META[focusedHazard.severity].bg,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.hazardSeverityText,
                        {
                          color:
                            HAZARD_SEVERITY_META[focusedHazard.severity].color,
                        },
                      ]}
                    >
                      {HAZARD_SEVERITY_META[focusedHazard.severity].label}
                    </Text>
                  </View>
                  <Text style={styles.hazardSourceTag}>
                    {HAZARD_SOURCE_LABELS[focusedHazard.source] ||
                      'Nguồn realtime'}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setFocusedHazard(null)}
                style={styles.closeIconBtn}
              >
                <X size={16} color={COLORS.inkMuted} />
              </TouchableOpacity>
            </View>
            {Boolean(focusedHazard.description) && (
              <Text style={styles.hazardDetailDesc}>
                {focusedHazard.description}
              </Text>
            )}
            <Text style={styles.hazardDetailFoot}>
              Bán kính ảnh hưởng: ~{focusedHazard.radiusMeters}m · Vùng:{' '}
              {focusedHazard.zonePath}
            </Text>
          </View>
        </View>
      )}

      {/* Mapbox Public Token Modal (cho phép dán pk. token và trải nghiệm Mapbox GL JS v3 ngay lập tức) */}
      <Modal
        visible={showTokenModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowTokenModal(false)}
      >
        <View style={styles.tokenBackdrop}>
          <View style={styles.tokenModalCard}>
            <View style={styles.tokenModalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.tokenModalTitle}>
                  Kích hoạt Mapbox GL JS v3
                </Text>
                <Text style={styles.tokenModalSub}>
                  Dán Public Token (bắt đầu bằng pk.) để mở Mapbox Standard 3D, ánh sáng Ngày/Hoàng hôn/Đêm và Vệ tinh 3D.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowTokenModal(false)}
                style={styles.closeIconBtn}
              >
                <X size={18} color={COLORS.inkMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              value={tokenDraft}
              onChangeText={(txt) => {
                setTokenDraft(txt);
                setTokenError(null);
              }}
              placeholder="pk.eyJ1Ijoi..."
              placeholderTextColor={COLORS.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.tokenInput}
            />

            {tokenError && (
              <Text style={styles.tokenErrorText}>{tokenError}</Text>
            )}

            <Text style={styles.tokenHintText}>
              Bạn cũng có thể đặt EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN trong mobile/.env. Để trống để dùng OpenStreetMap 3D miễn phí.
            </Text>

            <View style={styles.tokenModalActions}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() =>
                  Linking.openURL(
                    'https://account.mapbox.com/access-tokens/'
                  ).catch(() => {})
                }
                style={styles.tokenSecondaryBtn}
              >
                <ExternalLink size={13} color={COLORS.ink} />
                <Text style={styles.tokenSecondaryBtnText}>Lấy token</Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={handleSaveMapboxToken}
                style={styles.tokenPrimaryBtn}
              >
                <Check size={14} color={COLORS.white} />
                <Text style={styles.tokenPrimaryBtnText}>
                  {tokenDraft.trim() ? 'Áp dụng Mapbox' : 'Dùng OSM 3D'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
});

MapExplorer.displayName = 'MapExplorer';

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 440,
    backgroundColor: COLORS.bg,
    position: 'relative',
    overflow: 'hidden',
  },
  mapSurface: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  webView: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  bootCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapLoadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(250, 249, 245, 0.82)',
  },
  mapLoadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 1,
    borderColor: COLORS.border,
    ...SHADOWS.floating,
  },
  mapLoadingTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  topLeftPlaceWrap: {
    position: 'absolute',
    top: SPACING.md,
    left: SPACING.md,
    right: 70,
    zIndex: 14,
    alignItems: 'flex-start',
    gap: 6,
  },
  scopeSegmentedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 3.5,
    gap: 3,
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as object)
      : {}),
    ...SHADOWS.floating,
  },
  scopeSegBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: RADII.pill,
  },
  scopeSegBtnActive: {
    backgroundColor: COLORS.accent,
  },
  scopeSegText: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.1,
    color: COLORS.inkSecondary,
  },
  scopeSegTextActive: {
    color: COLORS.onAccent,
  },
  tappedPlacePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    ...SHADOWS.floating,
  },
  tappedPlaceText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
    flexShrink: 1,
  },
  mapboxPromptPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    paddingHorizontal: 12,
    paddingVertical: 7,
    ...SHADOWS.card,
  },
  mapboxPromptText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  topRightControls: {
    position: 'absolute',
    top: SPACING.md,
    right: SPACING.md,
    zIndex: 15,
    alignItems: 'flex-end',
    gap: SPACING.sm,
  },
  controlDock: {
    width: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as object)
      : {}),
    ...SHADOWS.floating,
  },
  dockBtn: {
    width: 40,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  realtimeLightDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.accent,
    borderWidth: 1,
    borderColor: COLORS.surface,
  },
  topLeftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  realtimeClockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: COLORS.border,
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' } as object)
      : {}),
    ...SHADOWS.floating,
  },
  realtimeClockPillNight: {
    backgroundColor: 'rgba(18, 23, 34, 0.88)',
    borderColor: 'rgba(32, 164, 120, 0.35)',
  },
  realtimeClockDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.accent,
  },
  realtimeClockText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.ink,
    letterSpacing: -0.1,
  },
  realtimeClockTextNight: {
    color: COLORS.onDark,
  },
  dockBtnActive: {
    backgroundColor: COLORS.accent,
  },
  dockBtn3DActive: {
    backgroundColor: COLORS.accent,
  },
  dockDivider: {
    height: 1,
    backgroundColor: COLORS.hairline,
    marginHorizontal: 9,
  },
  roundControlBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as object)
      : {}),
    ...SHADOWS.floating,
  },
  roundControlBtnActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  roundControlBtn3DActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  toggle3DText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
    letterSpacing: 0.3,
  },
  toggle3DTextActive: {
    color: COLORS.onAccent,
  },
  stylePopover: {
    width: 186,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.xs + 2,
    gap: 2,
    ...SHADOWS.floating,
  },
  stylePopoverHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 5,
  },
  stylePopoverTitle: {
    fontSize: 10.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    color: COLORS.inkMuted,
  },
  styleOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 8,
    borderRadius: RADII.md,
  },
  styleOptionRowActive: {
    backgroundColor: COLORS.accentSoft,
  },
  styleOptionText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  styleOptionTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  popoverDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 4,
    marginHorizontal: SPACING.xs,
  },
  tokenActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 8,
    borderRadius: RADII.md,
  },
  tokenActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.ink,
  },
  rightControls: {
    position: 'absolute',
    right: SPACING.md,
    bottom: SPACING.lg,
    zIndex: 10,
    gap: 10,
    alignItems: 'flex-end',
  },
  rightControlsRaised: {
    bottom: 220,
  },
  recenterNavWrap: {
    position: 'absolute',
    left: SPACING.md,
    bottom: 228,
    zIndex: 18,
  },
  recenterNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.accent,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    paddingHorizontal: 14,
    paddingVertical: 9,
    ...SHADOWS.floating,
  },
  recenterNavText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  zoomGroup: {
    width: 42,
    borderRadius: 21,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHADOWS.floating,
  },
  zoomBtn: {
    width: 40,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginHorizontal: 8,
  },
  loadingWrap: {
    position: 'absolute',
    left: SPACING.md,
    right: SPACING.md,
    bottom: SPACING.lg,
    alignItems: 'center',
    zIndex: 20,
  },
  loadingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    ...SHADOWS.floating,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  bottomCardWrap: {
    position: 'absolute',
    left: SPACING.md,
    right: SPACING.md,
    bottom: SPACING.md,
    zIndex: 20,
  },
  previewCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.97)',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md + 2,
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)' } as object)
      : {}),
    ...SHADOWS.floating,
  },
  previewCardRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  previewThumb: {
    width: 84,
    height: 90,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  previewInfo: {
    flex: 1,
    minWidth: 0,
  },
  previewTopMeta: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.xs,
  },
  previewTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  previewCity: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: COLORS.inkMuted,
    flexShrink: 1,
  },
  visitedMiniBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: COLORS.visitedBg,
    borderColor: COLORS.visitedBorder,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  visitedMiniText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: COLORS.visited,
  },
  closeIconBtn: {
    padding: 2,
  },
  previewTitle: {
    fontFamily: SERIF_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
    marginTop: 2,
  },
  previewMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
  },
  previewMetricStrong: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  previewMetricDot: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  previewMetricMuted: {
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  previewActionsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  btnDark: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: RADII.pill,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  btnDarkText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  btnAccent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.accent,
    borderRadius: RADII.pill,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  btnAccentText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  restaurantCuisine: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    color: COLORS.accentDeep,
  },
  overtureBadge: {
    backgroundColor: COLORS.amberBg,
    borderColor: COLORS.amberBorder,
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  overtureBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: COLORS.amber,
  },
  restaurantName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
    marginTop: 2,
  },
  restaurantMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5,
  },
  restaurantDishes: {
    fontSize: 12,
    color: COLORS.inkSecondary,
    marginTop: 4,
  },
  navHudCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.98)',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    ...(Platform.OS === 'web'
      ? ({ backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)' } as object)
      : {}),
    ...SHADOWS.floating,
  },
  navHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  navIconBadge: {
    width: 34,
    height: 34,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  navTitleBlock: {
    flex: 1,
    minWidth: 0,
  },
  navStatusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  navStatusLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  timerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  timerText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  navTargetName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
    marginTop: 2,
  },
  navSubMetrics: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  cancelNavBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  navSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
  navBtnDisabled: {
    opacity: 0.5,
  },
  navSecondaryBtnText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  navPrimaryBtn: {
    flex: 1.15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.accent,
    borderRadius: RADII.md,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
  navPrimaryBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  navExternalBtn: {
    width: 38,
    height: 36,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepsSection: {
    marginTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
  },
  stepsToggleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  stepsToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  stepsToggleTitle: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.ink,
    flex: 1,
  },
  stepsToggleRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stepsCountChip: {
    fontSize: 10.5,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  stepsScroll: {
    maxHeight: 168,
    marginTop: SPACING.xs + 2,
  },
  stepsListContent: {
    gap: 6,
    paddingBottom: 2,
  },
  stepItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: COLORS.bg,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  stepIconCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  stepInstruction: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
    lineHeight: 17,
  },
  stepMeta: {
    fontSize: 11,
    color: COLORS.inkMuted,
    marginTop: 1,
  },
  tokenBackdrop: {
    flex: 1,
    backgroundColor: COLORS.overlayScrim,
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  tokenModalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.lg,
    gap: SPACING.md,
    ...SHADOWS.floating,
  },
  tokenModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  tokenModalTitle: {
    fontFamily: SERIF_FONT,
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.ink,
  },
  tokenModalSub: {
    fontSize: 12.5,
    color: COLORS.inkSecondary,
    lineHeight: 18,
    marginTop: 4,
  },
  tokenInput: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: COLORS.ink,
  },
  tokenErrorText: {
    fontSize: 12,
    color: COLORS.danger,
    fontWeight: '600',
  },
  tokenHintText: {
    fontSize: 11.5,
    color: COLORS.inkMuted,
    lineHeight: 16,
  },
  tokenModalActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  tokenSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    paddingVertical: 10,
  },
  tokenSecondaryBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  tokenPrimaryBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.accent,
    borderRadius: RADII.md,
    paddingVertical: 10,
  },
  tokenPrimaryBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  travelModeStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  travelModeChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 30,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  travelModeChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  travelModeChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  travelModeChipTextActive: {
    color: COLORS.onAccent,
    fontWeight: '700',
  },
  routeHazardAlertPill: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 280,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: RADII.lg,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...SHADOWS.floating,
  },
  routeHazardAlertText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  hazardToastPill: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
    ...SHADOWS.floating,
  },
  hazardToastText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  trafficLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 6,
  },
  trafficLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  trafficDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  trafficLegendText: {
    fontSize: 10,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  hazardDetailCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 8,
    ...SHADOWS.floating,
  },
  hazardDetailHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  hazardTypeIconBadge: {
    width: 34,
    height: 34,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hazardDetailTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  hazardMetaPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  hazardSeverityBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
  hazardSeverityText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  hazardSourceTag: {
    fontSize: 11,
    color: COLORS.inkSecondary,
    fontWeight: '500',
  },
  hazardDetailDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.inkSecondary,
  },
  hazardDetailFoot: {
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  hazardChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  hazardReportChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hazardSevChipActive: {
    backgroundColor: COLORS.ink,
    borderColor: COLORS.ink,
  },
  hazardReportChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  hazardReportChipTextActive: {
    color: COLORS.white,
    fontWeight: '700',
  },
});

export default MapExplorer;
