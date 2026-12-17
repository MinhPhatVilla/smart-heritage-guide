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
