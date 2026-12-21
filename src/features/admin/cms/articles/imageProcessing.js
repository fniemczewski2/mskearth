// Kadrowanie i zmniejszanie zdjec w przegladarce przed wyslaniem do Storage.

export const MAX_SIDE = 2000;
export const WEBP_QUALITY = 0.85;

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

/** Pobiera zapisany obraz jako Blob (do ponownego kadrowania). */
export async function fetchImageBlob(url) {
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) throw new Error(`Nie udało się pobrać obrazu (${res.status}).`);
  return res.blob();
}
