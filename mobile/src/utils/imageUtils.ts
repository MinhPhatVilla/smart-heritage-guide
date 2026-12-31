/**
 * Lightweight thumbnail URL downscaler for Wikimedia Commons & Unsplash.
 * Converts heavy `1280px` cover URLs into crisp `320px` thumbnails for map pins,
 * list rows, and preview cards — cutting mobile image bandwidth by ~80-90%.
 */
export function getOptimizedThumbUrl(
  url: string | undefined | null,
  width = 320
): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  // Wikimedia Commons thumb URL: .../thumb/a/ab/Name.jpg/1280px-Name.jpg
  if (trimmed.includes('wikimedia.org/') && trimmed.includes('/thumb/')) {
    return trimmed.replace(/\/(\d+)px-([^/?#]+)(\?.*)?$/, (_m, _oldW, file, qs) => {
      return `/${width}px-${file}${qs || ''}`;
    });
  }

  // Unsplash CDN: replace w=1200 / w=800 with smaller target width
  if (trimmed.includes('images.unsplash.com/')) {
    if (/[?&]w=\d+/.test(trimmed)) {
      return trimmed.replace(/([?&])w=\d+/, `$1w=${width}`);
    }
    return `${trimmed}${trimmed.includes('?') ? '&' : '?'}w=${width}&q=75`;
  }

  return trimmed;
}

/** Preserve query strings (including signed URLs). Commons uses preset thumbnail widths. */
export function mapPhotoSources(site: Pick<import('../types/heritage').HeritageSite, 'coverImage' | 'mediaGallery'>): string[] {
  const sources = new Set<string>();
  const addPhoto = (url?: string) => {
    if (!url) return;
    const clean = url.trim().replace(/^https:\/\/thumb\.wikimedia\.org\//, 'https://upload.wikimedia.org/');
    if (!/^(https?:\/\/|data:image\/|blob:|\/)/i.test(clean)) return;
    const commons = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\//.test(clean);
    sources.add(getOptimizedThumbUrl(clean, commons ? 250 : 240));
    if (commons) sources.add(getOptimizedThumbUrl(clean, 500));
  };
  addPhoto(site.coverImage);
  for (const media of site.mediaGallery || []) {
    if (media.type !== 'image') continue;
    addPhoto(media.thumbnailUrl || media.url);
    if (sources.size >= 4) break;
  }
  return [...sources].slice(0, 4);
}

// Shared by the WebView and iframe documents, including their Leaflet fallback.
export const PHOTO_PIN_CSS = `
  .digo-pin {
    position: relative; display: block; padding: 0; border: 0; background: none;
    width: var(--diameter); height: calc(var(--diameter) + 8px);
    cursor: pointer; user-select: none; font: 700 12px/1.25 system-ui, sans-serif;
    contain: layout style;
    transition: opacity .18s;
  }
  .digo-pin.mapboxgl-marker, .digo-pin.maplibregl-marker { position: absolute; }
  .digo-pin:disabled { cursor: default; opacity: 1; }
  .digo-pin::before {
    content: ''; position: absolute; bottom: 0; left: 50%; margin-left: -8px;
    border: 8px solid transparent; border-top: 12px solid #12634c; border-bottom: 0;
  }
  .digo-pin::after {
    content: ''; position: absolute; left: 50%; bottom: 0; transform: translate(-50%,50%);
    width: 6px; height: 6px; border-radius: 50%; background: #12634c;
    border: 1px solid white; pointer-events: none;
  }
  .digo-face {
    display: grid; place-items: center; position: absolute; inset: 0 0 8px; border-radius: 50%;
    background: #e3f2ea; color: #11684d; border: 3px solid white;
    box-shadow: 0 0 0 1.5px #12634c, 0 4px 10px rgba(10,39,30,.28);
    overflow: hidden; transition: box-shadow .18s;
  }
  .digo-pin .digo-face img {
    position: absolute; inset: 0; width: 100% !important; height: 100% !important; object-fit: cover;
  }
  .digo-pin.near .digo-face { box-shadow: 0 0 0 2px #12836b, 0 0 0 6px #19ad8644, 0 4px 12px #183a3340; }
  .digo-pin.chosen .digo-face, .digo-pin:focus-visible .digo-face {
    box-shadow: 0 0 0 3px #087652, 0 0 0 8px #10926736, 0 6px 16px #113b3066;
  }
  .digo-pin.muted { opacity: .72; }
  .digo-pin:hover { opacity: 1; }
  .digo-pin .tag {
    position: absolute; top: -4px; right: -5px; padding: 0 4px;
    min-width: 21px; height: 21px; line-height: 17px; box-sizing: border-box;
    background: #125b48; color: white; border: 2px solid white; border-radius: 14px;
    font-size: 11px; text-align: center; box-shadow: 0 2px 4px #163b3038;
  }
  .digo-pin .visited { top: auto; bottom: 6px; background: #087653; }
  .digo-pin .count {
    background: #123f36; font-size: 12px; min-width: 24px; height: 24px; line-height: 20px;
  }
  .digo-pin .caption {
    position: absolute; left: 50%; top: calc(100% + 3px); transform: translateX(-50%);
    color: #10332a; background: #fff; box-shadow: 0 1px 6px #103c3833;
    padding: 4px 8px; border-radius: 12px; white-space: normal; overflow: hidden;
    width: max-content; max-width: 144px; box-sizing: border-box; text-wrap: balance;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; text-align: center;
  }
  .digo-pin.chosen .caption {
    background: #0f674e; color: white; max-width: min(208px, 66vw);
  }
  @media (prefers-reduced-motion: no-preference) {
    @keyframes digo-focus { from { transform: scale(.84); } to { transform: scale(1); } }
    .digo-pin.chosen .digo-face { animation: digo-focus .18s ease-out; }
  }
  @media (prefers-reduced-motion: reduce) {
    .digo-pin, .digo-face { transition: none; }
  }
`;

export const PHOTO_PIN_SCRIPT = `
      // Use img elements so even hosts without canvas CORS headers can display a cover.
      var photoQueue = [];
      var activePhotos = 0;
      var photoHits = new Map();
      var photoLoadPaused = false;
      function setPhotoLoadPaused(paused) {
        photoLoadPaused = !!paused;
        if (!photoLoadPaused) loadNextPhoto();
      }
      function loadNextPhoto() {
        if (photoLoadPaused) return;
        while (activePhotos < 4 && photoQueue.length) {
          var job = photoQueue.shift();
          if (!job.face.isConnected) continue;
          activePhotos++;
          loadCover(job);
        }
      }
      function loadCover(job) {
        var key = job.urls[0];
        var cached = photoHits.get(key);
        var candidates = cached ? [cached].concat(job.urls.filter(function(u) { return u !== cached; })) : job.urls.slice();
        function finish() {
          activePhotos--;
          loadNextPhoto();
        }
        function attempt() {
          if (!job.face.isConnected || !candidates.length) return finish();
          var image = new Image();
          image.alt = '';
          image.decoding = 'async';
          image.draggable = false;
          image.referrerPolicy = 'no-referrer';
          var url = candidates.shift();
          var timer = setTimeout(function() {
            image.onerror = image.onload = null;
            image.removeAttribute('src');
            attempt();
          }, 5500);
          image.onload = function() {
            clearTimeout(timer);
            photoHits.set(key, url);
            if (job.face.isConnected) job.face.replaceChildren(image);
            finish();
          };
          image.onerror = function() { clearTimeout(timer); attempt(); };
          image.src = url;
        }
        attempt();
      }

      function photoPin(site, diameter, count, withLabel, nearby, muted, previousFace) {
        var pin = document.createElement('button');
        pin.type = 'button';
        pin.className = 'digo-pin' + (site.isSelected ? ' chosen' : '') +
          (nearby ? ' near' : '') + (muted ? ' muted' : '');
        pin.style.setProperty('--diameter', diameter + 'px');
        pin.title = count > 1 ? count + ' địa điểm · ' + site.label : site.label;
        pin.setAttribute('aria-label', pin.title);
        var face = previousFace || document.createElement('span');
        face.className = 'digo-face';
        if (!previousFace) face.innerHTML = '<svg width="62%" height="62%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="M2 9L12 3L22 9Z M5 12V18 M10 12V18 M14 12V18 M19 12V18 M2 21H22"/></svg>';
        pin.appendChild(face);
        if (!previousFace && site.photos && site.photos.length) {
          var job = { face: face, urls: site.photos };
          if (site.isSelected) photoQueue.unshift(job);
          else photoQueue.push(job);
          // Map engines attach marker elements synchronously after construction.
          Promise.resolve().then(loadNextPhoto);
        }
        function badge(className, value) {
          var el = document.createElement('span');
          el.className = className;
          el.textContent = value;
          pin.appendChild(el);
        }
        if (count > 1) badge('tag count', count);
        else {
          if (site.stopNumber) badge('tag', site.stopNumber);
          if (site.isVisited) badge('tag visited', '✓');
          if (withLabel) badge('caption', site.isSelected ? site.label : site.label.split(' (')[0]);
        }
        return pin;
      }
`;
