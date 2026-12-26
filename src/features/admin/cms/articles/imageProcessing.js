import { ARTICLE_EDITOR } from '../../../../shared/config/site.js';
// Kadrowanie i zmniejszanie zdjec w przegladarce przed wyslaniem do Storage.

const MAX_SIDE = ARTICLE_EDITOR.maxImageSide;
const WEBP_QUALITY = ARTICLE_EDITOR.imageQuality;

/** Wymiary po zmniejszeniu tak, by dluzszy bok nie przekraczal `maxSide` (bez powiekszania). */
export function fitWithin(width, height, maxSide = MAX_SIDE) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Obszar kadru przyciety do granic obrazu (react-easy-crop moze zwrocic wartosci ulamkowe). */
export function clampArea(area, width, height) {
  if (!area) return { x: 0, y: 0, width, height };
  const x = Math.min(Math.max(0, Math.round(area.x)), width - 1);
  const y = Math.min(Math.max(0, Math.round(area.y)), height - 1);
  return {
    x,
    y,
    width: Math.max(1, Math.min(Math.round(area.width), width - x)),
    height: Math.max(1, Math.min(Math.round(area.height), height - y)),
  };
}

export function baseName(name = 'obraz') {
  const base = String(name)
    .replace(/\.[^.]+$/, '')
    .replace(/[^\p{L}\d_-]+/gu, '-');
  return base.replace(/^-+|-+$/g, '').slice(0, 60) || 'obraz';
}

async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      // Uwzglednia orientacje EXIF (zdjecia z telefonow).
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      // Starsze przegladarki: ponizej zwykly element <img>.
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const sizeOf = (src) => ({
  width: src.naturalWidth || src.width,
  height: src.naturalHeight || src.height,
});

function toBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Kadruje (opcjonalnie) i zmniejsza obraz do `maxSide`, kodujac go raz do WebP
 * (JPEG, gdy przegladarka nie koduje WebP). Zwraca { file, width, height }.
 */
export async function processImage(source, { crop = null, maxSide = MAX_SIDE, name } = {}) {
  const bitmap = await decode(source);
  try {
    const { width: srcW, height: srcH } = sizeOf(bitmap);
    const area = clampArea(crop, srcW, srcH);
    const out = fitWithin(area.width, area.height, maxSide);

    const canvas = document.createElement('canvas');
    canvas.width = out.width;
    canvas.height = out.height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, area.x, area.y, area.width, area.height, 0, 0, out.width, out.height);

    let blob = await toBlob(canvas, 'image/webp', WEBP_QUALITY);
    if (!blob || blob.type !== 'image/webp') {
      // JPEG nie ma przezroczystosci: tlo biale zamiast czarnego.
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
      blob = await toBlob(canvas, 'image/jpeg', WEBP_QUALITY);
    }
    if (!blob) throw new Error('Nie udało się przetworzyć obrazu.');

    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
    const file = new File([blob], `${baseName(name ?? source.name)}.${ext}`, { type: blob.type });
    return { file, width: out.width, height: out.height };
  } finally {
    bitmap.close?.();
  }
}

/**
 * Plik gotowy do wyslania i jego wymiary. WebP bez kadru w limicie wymiarow idzie bez zmian,
 * pozostale pliki sa kadrowane/zmniejszane i kodowane ponownie.
 */
export async function prepareUpload(source, crop = null) {
  if (!crop && source.type === 'image/webp') {
    const bitmap = await decode(source);
    try {
      const { width, height } = sizeOf(bitmap);
      if (Math.max(width, height) <= MAX_SIDE) return { file: source, width, height };
    } finally {
      bitmap.close?.();
    }
  }
  return processImage(source, { crop, name: source.name });
}

export const OG_SIZE = ARTICLE_EDITOR.ogImage;

/** Obszar zrodla wypelniajacy docelowe proporcje (przyciecie od srodka, jak object-fit: cover). */
export function coverArea(srcW, srcH, outW, outH) {
  const scale = Math.max(outW / srcW, outH / srcH);
  const width = Math.min(srcW, Math.round(outW / scale));
  const height = Math.min(srcH, Math.round(outH / scale));
  return { x: Math.round((srcW - width) / 2), y: Math.round((srcH - height) / 2), width, height };
}

/**
 * Okladka do podgladow linkow (Facebook, LinkedIn, X, komunikatory): JPEG 1200x630.
 * JPEG, bo czesc serwisow nie pokazuje podgladow w formacie WebP.
 */
export async function makeOgImage(source) {
  const bitmap = await decode(source);
  try {
    const { width: srcW, height: srcH } = sizeOf(bitmap);
    const area = coverArea(srcW, srcH, OG_SIZE.width, OG_SIZE.height);
    const canvas = document.createElement('canvas');
    canvas.width = OG_SIZE.width;
    canvas.height = OG_SIZE.height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OG_SIZE.width, OG_SIZE.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, area.x, area.y, area.width, area.height, 0, 0, OG_SIZE.width, OG_SIZE.height);
    const blob = await toBlob(canvas, 'image/jpeg', 0.85);
    if (!blob) throw new Error('Nie udało się przygotować okładki do udostępniania.');
    return { file: new File([blob], 'okladka-og.jpg', { type: 'image/jpeg' }), ...OG_SIZE };
  } finally {
    bitmap.close?.();
  }
}

/** Pobiera zapisany obraz jako Blob (do ponownego kadrowania). */
export async function fetchImageBlob(url) {
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) throw new Error(`Nie udało się pobrać obrazu (${res.status}).`);
  return res.blob();
}
