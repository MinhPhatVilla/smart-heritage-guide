import { Text, TextInput } from './Typography';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Platform,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  Check,
  LocateFixed,
  MapPin,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react-native';
import {
  getDefaultMapStyle,
  getTileConfig,
  resolveMapboxAccessToken,
} from '../services/mapTiles';
import {
  GeocodedAddressResult,
  geocodeAddressVietnam,
  reverseGeocodeVietnam,
} from '../services/adminService';
import {
  HCMC_BOUNDARY_RINGS,
  VIETNAM_MAX_BOUNDS,
  VIETNAM_MIN_ZOOM,
} from '../data/vietnamMapBounds';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS, SPACING } from '../theme';

export interface ExistingMapPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface MapPickedLocation {
  lat: number;
  lng: number;
  suggestedPlaceName?: string;
  suggestedCity?: string;
}

export interface AdminMapPickerModalProps {
  visible: boolean;
  title?: string;
  initialLat: number;
  initialLng: number;
  userLocation: [number, number];
  existingPoints?: ExistingMapPoint[];
  onConfirm: (picked: MapPickedLocation) => void;
  onClose: () => void;
}

type PickerBridgeMsg =
  | { source: 'shg-picker'; mapId: string; type: 'READY' }
  | {
      source: 'shg-picker';
      mapId: string;
      type: 'PICK';
      lat: number;
      lng: number;
      placeName?: string;
    };

function buildPickerHtml(
  mapId: string,
  initialLat: number,
  initialLng: number,
  existingPoints: ExistingMapPoint[],
  mapboxToken: string
): string {
  const useMapbox = Boolean(mapboxToken);
  const tileCfg = getTileConfig(getDefaultMapStyle(mapboxToken));
  const glCss = useMapbox
    ? 'https://api.mapbox.com/mapbox-gl-js/v3.7.0/mapbox-gl.css'
    : 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css';
  const glJs = useMapbox
    ? 'https://api.mapbox.com/mapbox-gl-js/v3.7.0/mapbox-gl.js'
    : 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js';

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="${glCss}" />
  <style>
    * { box-sizing: border-box; font-family: "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    html, body, #picker-map {
      margin: 0; padding: 0; width: 100%; height: 100%;
      background: #FAF9F5; overflow: hidden;
    }
    .shg-picker-pin {
      display: flex; flex-direction: column; align-items: center;
      cursor: grab; user-select: none;
    }
    .shg-picker-pin-head {
      width: 34px; height: 34px; border-radius: 999px;
      background: #166E53; border: 2.5px solid #FFFFFF;
      box-shadow: 0 8px 20px rgba(20,46,38,0.24), 0 0 0 4px rgba(22,110,83,0.22);
      display: flex; align-items: center; justify-content: center;
      color: #FFFFFF; font-size: 16px; font-weight: 700;
    }
    .shg-picker-pin-tail {
      width: 0; height: 0;
      border-left: 6px solid transparent;
      border-right: 6px solid transparent;
      border-top: 9px solid #166E53;
      margin-top: -1px;
    }
    .shg-existing-dot {
      width: 10px; height: 10px; border-radius: 999px;
      background: #166E53; border: 2px solid #FFFFFF;
      box-shadow: 0 1px 4px rgba(20,46,38,0.24);
      opacity: 0.82;
    }
  </style>
</head>
<body>
  <div id="picker-map"></div>
  <script src="${glJs}"></script>
  <script>
    (function() {
      var MAP_ID = ${JSON.stringify(mapId)};
      var INIT_LAT = ${JSON.stringify(initialLat)};
      var INIT_LNG = ${JSON.stringify(initialLng)};
      var EXISTING = ${JSON.stringify(existingPoints)};
      var MAPBOX_TOKEN = ${JSON.stringify(mapboxToken)};
      var USE_MAPBOX = Boolean(MAPBOX_TOKEN);
      var TILE_CFG = ${JSON.stringify(tileCfg)};
      var VN_BOUNDS = ${JSON.stringify(VIETNAM_MAX_BOUNDS)};
      var VN_MIN_ZOOM = ${JSON.stringify(VIETNAM_MIN_ZOOM)};
      var HCMC_RINGS = ${JSON.stringify(HCMC_BOUNDARY_RINGS)};

      function postToHost(payload) {
        try {
          var msg = JSON.stringify(Object.assign({ source: 'shg-picker', mapId: MAP_ID }, payload));
          if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
            window.ReactNativeWebView.postMessage(msg);
          } else if (window.parent && window.parent !== window) {
            window.parent.postMessage(msg, '*');
          }
        } catch (e) {}
      }

      function createPinEl() {
        var el = document.createElement('div');
        el.className = 'shg-picker-pin';
        el.innerHTML = '<div class="shg-picker-pin-head">+</div><div class="shg-picker-pin-tail"></div>';
        return el;
      }

      function buildRasterStyle(cfg) {
        var url = cfg.url || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
        var tiles = url.indexOf('{s}') !== -1
          ? ['a','b','c'].map(function(s) { return url.replace('{s}', s); })
          : [url];
        return {
          version: 8,
          sources: {
            osm: { type: 'raster', tiles: tiles, tileSize: 256, maxzoom: 19 }
          },
          layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
        };
      }

      function resolveStyle() {
        if (USE_MAPBOX && TILE_CFG.renderMode === 'mapbox' && TILE_CFG.mapboxStyleUrl) {
          return TILE_CFG.mapboxStyleUrl;
        }
        if (TILE_CFG.renderMode === 'vector' && TILE_CFG.vectorStyleUrl) {
          return TILE_CFG.vectorStyleUrl;
        }
        return buildRasterStyle(TILE_CFG);
      }

      var mapInstance = null;
      var markerInstance = null;

      function initGl() {
        var gl = USE_MAPBOX ? window.mapboxgl : window.maplibregl;
        if (USE_MAPBOX) gl.accessToken = MAPBOX_TOKEN;

        var map = new gl.Map({
          container: 'picker-map',
          style: resolveStyle(),
          center: [INIT_LNG, INIT_LAT],
          zoom: 15.2,
          minZoom: VN_MIN_ZOOM,
          maxBounds: VN_BOUNDS,
          renderWorldCopies: false,
          pitch: 0,
          bearing: 0
        });
        mapInstance = map;

        map.on('style.load', function() {
          try {
            if (!map.getSource('hcmc-outline')) {
              map.addSource('hcmc-outline', {
                type: 'geojson',
                data: {
                  type: 'FeatureCollection',
                  features: HCMC_RINGS.map(function(ring) {
                    return {
                      type: 'Feature',
                      geometry: { type: 'LineString', coordinates: ring },
                      properties: {}
                    };
                  })
                }
              });
              map.addLayer({
                id: 'hcmc-outline-line',
                type: 'line',
                source: 'hcmc-outline',
                paint: { 'line-color': '#166E53', 'line-width': 1.6, 'line-opacity': 0.65, 'line-dasharray': [4, 2] }
              });
            }
          } catch (e) {}
        });

        EXISTING.forEach(function(pt) {
          var d = document.createElement('div');
          d.className = 'shg-existing-dot';
          d.title = pt.name || '';
          new gl.Marker({ element: d, anchor: 'center' })
            .setLngLat([pt.lng, pt.lat])
            .addTo(map);
        });

        var pin = new gl.Marker({ element: createPinEl(), draggable: true, anchor: 'bottom' })
          .setLngLat([INIT_LNG, INIT_LAT])
          .addTo(map);
        markerInstance = pin;

        function emitPick(lat, lng, placeName) {
          postToHost({
            type: 'PICK',
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            placeName: placeName || ''
          });
        }

        pin.on('dragend', function() {
          var ll = pin.getLngLat();
          emitPick(ll.lat, ll.lng, '');
        });

        map.on('click', function(e) {
          var placeName = '';
          try {
            var feats = map.queryRenderedFeatures(e.point);
            for (var i = 0; i < feats.length; i++) {
              var p = feats[i].properties || {};
              var cand = p['name_vi'] || p['name:vi'] || p.name || p['name_en'] || '';
              if (cand) { placeName = String(cand); break; }
            }
          } catch (err) {}
          pin.setLngLat([e.lngLat.lng, e.lngLat.lat]);
          emitPick(e.lngLat.lat, e.lngLat.lng, placeName);
        });

        window.__SHG_PICKER_CMD__ = function(cmd) {
          if (!cmd || !mapInstance) return;
          if (cmd.type === 'ZOOM_IN') mapInstance.zoomIn({ duration: 220 });
          if (cmd.type === 'ZOOM_OUT') mapInstance.zoomOut({ duration: 220 });
          if (cmd.type === 'SET_POS' && typeof cmd.lat === 'number' && typeof cmd.lng === 'number') {
            if (markerInstance) markerInstance.setLngLat([cmd.lng, cmd.lat]);
            mapInstance.flyTo({ center: [cmd.lng, cmd.lat], zoom: Math.max(mapInstance.getZoom(), 15.5), duration: 550 });
          }
        };

        window.addEventListener('message', function(ev) {
          try {
            var data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
            if (!data || data.target !== 'shg-picker' || data.mapId !== MAP_ID) return;
            window.__SHG_PICKER_CMD__(data.command);
          } catch (e) {}
        });

        map.on('load', function() {
          map.resize();
          postToHost({ type: 'READY' });
        });
      }

      try {
        initGl();
      } catch (e) {
        postToHost({ type: 'READY' });
      }
    })();
  </script>
</body>
</html>`;
}

export const AdminMapPickerModal: React.FC<AdminMapPickerModalProps> = ({
  visible,
  title = 'Chọn vị trí trên bản đồ',
  initialLat,
  initialLng,
  userLocation,
  existingPoints = [],
  onConfirm,
  onClose,
}) => {
  const [pickedLat, setPickedLat] = useState<number>(initialLat);
  const [pickedLng, setPickedLng] = useState<number>(initialLng);
  const [suggestedPlace, setSuggestedPlace] = useState<string>('');
  const [suggestedCity, setSuggestedCity] = useState<string>('');
  const [isReady, setIsReady] = useState<boolean>(false);
  const [addressQuery, setAddressQuery] = useState<string>('');
  const [pinnedAddress, setPinnedAddress] = useState<string>('');
  const [isSearchingAddress, setIsSearchingAddress] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<GeocodedAddressResult[]>(
    []
  );
  const [searchError, setSearchError] = useState<string | null>(null);

  const webViewRef = useRef<WebView<{}> | null>(null);
  const iframeRef = useRef<{
    contentWindow?: { postMessage: (msg: string, targetOrigin: string) => void };
  } | null>(null);

  const mapboxToken = useMemo(() => resolveMapboxAccessToken(''), []);

  const mapId = useMemo(
    () => `picker-${Math.random().toString(36).slice(2, 8)}`,
    [visible]
  );

  const latestUserLocRef = useRef<[number, number]>(userLocation);
  latestUserLocRef.current = userLocation;
  const mapInitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!visible) {
      mapInitKeyRef.current = null;
      return;
    }
    const key = `${initialLat}:${initialLng}`;
    if (mapInitKeyRef.current === key) return;
    mapInitKeyRef.current = key;

    const loc = latestUserLocRef.current;
    const safeLat =
      Number.isFinite(initialLat) && Math.abs(initialLat) > 1
        ? initialLat
        : loc[0];
    const safeLng =
      Number.isFinite(initialLng) && Math.abs(initialLng) > 1
        ? initialLng
        : loc[1];
    setPickedLat(Number(safeLat.toFixed(6)));
    setPickedLng(Number(safeLng.toFixed(6)));
    setSuggestedPlace('');
    setSuggestedCity('');
    setAddressQuery('');
    setPinnedAddress('');
    setSearchResults([]);
    setSearchError(null);
    setIsReady(false);
  }, [visible, initialLat, initialLng]);

  const htmlContent = useMemo(
    () =>
      buildPickerHtml(
        mapId,
        Number.isFinite(initialLat) && Math.abs(initialLat) > 1
          ? initialLat
          : userLocation[0],
        Number.isFinite(initialLng) && Math.abs(initialLng) > 1
          ? initialLng
          : userLocation[1],
        existingPoints,
        mapboxToken
      ),
    // Rebuild cleanly only when modal opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapId]
  );

  const sendCmd = useCallback(
    (command: { type: 'ZOOM_IN' | 'ZOOM_OUT' | 'SET_POS'; lat?: number; lng?: number }) => {
      if (Platform.OS === 'web') {
        iframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({ target: 'shg-picker', mapId, command }),
          '*'
        );
        return;
      }
      if (webViewRef.current) {
        const lit = JSON.stringify(command);
        webViewRef.current.injectJavaScript(
          `(function(){try{if(window.__SHG_PICKER_CMD__){window.__SHG_PICKER_CMD__(${lit});}}catch(e){}})();true;`
        );
      }
    },
    [mapId]
  );

  const reverseSeqRef = useRef<number>(0);

  const triggerReverseForCoord = useCallback((lat: number, lng: number) => {
    const seq = ++reverseSeqRef.current;
    void reverseGeocodeVietnam(lat, lng).then((rev) => {
      if (seq !== reverseSeqRef.current || !rev) return;
      setSuggestedPlace(rev.shortAddress);
      if (rev.districtCity) {
        setSuggestedCity(rev.districtCity);
      }
    });
  }, []);

  const handleBridgeMsg = useCallback(
    (raw: unknown) => {
      let msg: PickerBridgeMsg | null = null;
      try {
        msg =
          typeof raw === 'string'
            ? (JSON.parse(raw) as PickerBridgeMsg)
            : (raw as PickerBridgeMsg);
      } catch {
        return;
      }
      if (!msg || msg.source !== 'shg-picker' || msg.mapId !== mapId) return;
      if (msg.type === 'READY') {
        setIsReady(true);
      } else if (msg.type === 'PICK') {
        setPickedLat(msg.lat);
        setPickedLng(msg.lng);
        if (msg.placeName) {
          setSuggestedPlace(msg.placeName);
        }
        // Tự tra ngược tọa độ vừa thả ghim để hiển thị đúng số nhà / tên đường
        triggerReverseForCoord(msg.lat, msg.lng);
      }
    },
    [mapId, triggerReverseForCoord]
  );

  useEffect(() => {
    if (!visible || Platform.OS !== 'web') return;
    const globalWin = globalThis as unknown as {
      addEventListener?: (
        ev: string,
        fn: (e: { data: unknown }) => void
      ) => void;
      removeEventListener?: (
        ev: string,
        fn: (e: { data: unknown }) => void
      ) => void;
    };
    if (!globalWin.addEventListener || !globalWin.removeEventListener) return;
    const listener = (e: { data: unknown }) => handleBridgeMsg(e.data);
    globalWin.addEventListener('message', listener);
    return () => globalWin.removeEventListener?.('message', listener);
  }, [visible, handleBridgeMsg]);

  const handleWebViewMsg = useCallback(
    (event: WebViewMessageEvent) => {
      handleBridgeMsg(event.nativeEvent.data);
    },
    [handleBridgeMsg]
  );

  const handleJumpToGps = () => {
    const lat = Number(userLocation[0].toFixed(6));
    const lng = Number(userLocation[1].toFixed(6));
    setPickedLat(lat);
    setPickedLng(lng);
    sendCmd({ type: 'SET_POS', lat, lng });
  };

  const mapSearchAbortRef = useRef<AbortController | null>(null);

  // Gợi ý địa chỉ tức thì khi gõ (debounce 350ms, tự hủy request cũ) — CHỈ ghim khi người dùng chọn!
  useEffect(() => {
    if (!visible) return;
    const q = addressQuery.trim();
    if (q.length < 3 || (pinnedAddress && q === pinnedAddress)) {
      mapSearchAbortRef.current?.abort();
      setIsSearchingAddress(false);
      if (q.length < 3) {
        setSearchResults([]);
        setSearchError(null);
      }
      return;
    }

    const controller = new AbortController();
    mapSearchAbortRef.current?.abort();
    mapSearchAbortRef.current = controller;

    const timer = setTimeout(async () => {
      setIsSearchingAddress(true);
      setSearchError(null);
      const results = await geocodeAddressVietnam(
        q,
        controller.signal,
        latestUserLocRef.current
      );
      if (controller.signal.aborted) return;
      setIsSearchingAddress(false);
      if (results.length === 0) {
        setSearchResults([]);
        setSearchError(
          'Chưa thấy gợi ý khớp. Hãy nhập rõ số nhà, tên đường và quận.'
        );
      } else {
        setSearchResults(results.slice(0, 5));
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addressQuery, pinnedAddress, visible]);

  const handleApplyGeocoded = (item: GeocodedAddressResult) => {
    Keyboard.dismiss();
    setPickedLat(item.lat);
    setPickedLng(item.lng);
    setSuggestedPlace(item.shortAddress);
    setSuggestedCity(item.districtCity || '');
    setPinnedAddress(item.shortAddress);
    setAddressQuery(item.shortAddress);
    setSearchResults([]);
    setSearchError(null);
    sendCmd({ type: 'SET_POS', lat: item.lat, lng: item.lng });
  };

  // Nhấn Enter hoặc nút Tìm chỉ làm mới danh sách gợi ý để người dùng chọn (không tự ghim nhầm)
  const handleSearchAddress = async () => {
    const q = addressQuery.trim();
    if (q.length < 2) return;
    Keyboard.dismiss();
    mapSearchAbortRef.current?.abort();
    const controller = new AbortController();
    mapSearchAbortRef.current = controller;
    setIsSearchingAddress(true);
    setSearchError(null);
    const results = await geocodeAddressVietnam(
      q,
      controller.signal,
      latestUserLocRef.current
    );
    if (controller.signal.aborted) return;
    setIsSearchingAddress(false);

    if (results.length === 0) {
      setSearchResults([]);
      setSearchError(
        'Chưa tìm thấy địa chỉ này. Thử nhập rõ số nhà, tên đường và quận.'
      );
      return;
    }
    setSearchResults(results.slice(0, 5));
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>
              Nhập địa chỉ để ghim tự động hoặc chạm trực tiếp trên bản đồ
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <X size={20} color={COLORS.ink} />
          </TouchableOpacity>
        </View>

        {/* Address Search Bar (Press Enter to auto-pin) */}
        <View style={styles.searchBarWrap}>
          <View style={styles.searchInputRow}>
            <Search size={15} color={COLORS.inkMuted} />
            <TextInput
              value={addressQuery}
              onChangeText={(txt) => {
                setAddressQuery(txt);
                if (searchError) setSearchError(null);
              }}
              onSubmitEditing={handleSearchAddress}
              returnKeyType="search"
              placeholder="Nhập số nhà, tên đường hoặc dán link Google Maps…"
              placeholderTextColor={COLORS.inkMuted}
              style={styles.searchInput}
            />
            {isSearchingAddress && (
              <ActivityIndicator size="small" color={COLORS.accent} />
            )}
            {addressQuery.length > 0 && !isSearchingAddress && (
              <TouchableOpacity
                onPress={() => {
                  setAddressQuery('');
                  setPinnedAddress('');
                  setSearchResults([]);
                  setSearchError(null);
                }}
                hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
              >
                <X size={14} color={COLORS.inkMuted} />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={handleSearchAddress}
              disabled={isSearchingAddress}
              style={styles.searchSubmitBtn}
              activeOpacity={0.85}
            >
              <Text style={styles.searchSubmitText}>Tìm</Text>
            </TouchableOpacity>
          </View>

          {pinnedAddress && addressQuery.trim() === pinnedAddress ? (
            <View style={styles.pinnedPill}>
              <Check size={13} color={COLORS.accentDeep} strokeWidth={2.4} />
              <Text style={styles.pinnedPillText} numberOfLines={1}>
                Đã ghim vị trí: {pinnedAddress}
              </Text>
            </View>
          ) : addressQuery.trim().length >= 3 &&
            searchResults.length > 0 ? (
            <Text style={styles.pickHintText}>
              Chọn 1 địa chỉ bên dưới để ghim chính xác trên bản đồ:
            </Text>
          ) : null}

          {searchError ? (
            <Text style={styles.searchErrorText}>{searchError}</Text>
          ) : null}

          {searchResults.length > 0 && (
            <View style={styles.resultsBox}>
              {searchResults.map((item, idx) => (
                <TouchableOpacity
                  key={`${item.lat}-${item.lng}-${idx}`}
                  onPress={() => handleApplyGeocoded(item)}
                  style={[
                    styles.resultRow,
                    idx > 0 && styles.resultRowBorder,
                  ]}
                  activeOpacity={0.8}
                >
                  <MapPin size={13} color={COLORS.accentDeep} />
                  <Text style={styles.resultText} numberOfLines={2}>
                    {item.shortAddress}
                  </Text>
                  {item.matchQuality === 'exact' ? (
                    <View style={styles.qualityPillExact}>
                      <Text style={styles.qualityTextExact}>Chính xác</Text>
                    </View>
                  ) : item.matchQuality === 'street' ? (
                    <View style={styles.qualityPillStreet}>
                      <Text style={styles.qualityTextStreet}>Theo đường</Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        <View style={styles.mapWrap}>
          {visible &&
            (Platform.OS === 'web' ? (
              React.createElement('iframe', {
                key: mapId,
                ref: iframeRef,
                srcDoc: htmlContent,
                onLoad: () => setIsReady(true),
                title: 'Admin Map Location Picker',
                sandbox: 'allow-scripts allow-same-origin',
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
                source={{ html: htmlContent }}
                onMessage={handleWebViewMsg}
                javaScriptEnabled
                domStorageEnabled
                style={styles.flex}
              />
            ))}

          {!isReady && (
            <View style={styles.loadingOverlay} pointerEvents="none">
              <ActivityIndicator size="small" color={COLORS.accent} />
            </View>
          )}

          {/* Floating Map Controls */}
          <View style={styles.floatingControls}>
            <TouchableOpacity
              onPress={() => sendCmd({ type: 'ZOOM_IN' })}
              style={styles.ctrlBtn}
              accessibilityLabel="Phóng to"
            >
              <Plus size={17} color={COLORS.ink} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => sendCmd({ type: 'ZOOM_OUT' })}
              style={styles.ctrlBtn}
              accessibilityLabel="Thu nhỏ"
            >
              <Minus size={17} color={COLORS.ink} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleJumpToGps}
              style={styles.ctrlBtn}
              accessibilityLabel="Về vị trí hiện tại"
            >
              <LocateFixed size={17} color={COLORS.gpsBlue} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Bottom Coordinate Bar & Confirm Action */}
        <View style={styles.footer}>
          <View style={styles.coordInfo}>
            <View style={styles.coordRow}>
              <MapPin size={15} color={COLORS.accentDeep} />
              <Text style={styles.coordText}>
                {pickedLat.toFixed(5)}, {pickedLng.toFixed(5)}
              </Text>
            </View>
            {suggestedPlace ? (
              <Text style={styles.placeHint} numberOfLines={1}>
                Gần: {suggestedPlace}
              </Text>
            ) : (
              <Text style={styles.placeHint}>
                Chấm xanh ngọc là {existingPoints.length} địa điểm hiện có trên bản đồ
              </Text>
            )}
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() =>
              onConfirm({
                lat: pickedLat,
                lng: pickedLng,
                suggestedPlaceName: suggestedPlace || undefined,
                suggestedCity: suggestedCity || undefined,
              })
            }
            style={styles.confirmBtn}
          >
            <Check size={16} color={COLORS.onAccent} />
            <Text style={styles.confirmBtnText}>Chọn vị trí này</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: SPACING.sm,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.ink,
  },
  subtitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  searchBarWrap: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.lg,
    paddingBottom: 10,
    paddingTop: 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 6,
  },
  searchInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    paddingLeft: 12,
    paddingRight: 5,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  searchInput: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    color: COLORS.ink,
    paddingVertical: 0,
  },
  searchSubmitBtn: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchSubmitText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
  searchErrorText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.amber,
  },
  pinnedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.accentSoft,
    borderRadius: RADII.md,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  pinnedPillText: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  pickHintText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  resultsBox: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  resultRowBorder: {
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  resultText: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    color: COLORS.ink,
    lineHeight: 17,
  },
  qualityPillExact: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  qualityTextExact: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  qualityPillStreet: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.amberBg,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
  },
  qualityTextStreet: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.amber,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapWrap: {
    flex: 1,
    position: 'relative',
    backgroundColor: COLORS.bg,
  },
  loadingOverlay: {
    position: 'absolute',
    top: SPACING.md,
    left: SPACING.md,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.card,
  },
  floatingControls: {
    position: 'absolute',
    right: SPACING.md,
    bottom: SPACING.lg,
    gap: SPACING.sm,
  },
  ctrlBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.floating,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  coordInfo: {
    flex: 1,
    gap: 2,
  },
  coordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  coordText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
    fontVariant: ['tabular-nums'],
  },
  placeHint: {
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: RADII.md,
    ...SHADOWS.card,
  },
  confirmBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
});

export default AdminMapPickerModal;
