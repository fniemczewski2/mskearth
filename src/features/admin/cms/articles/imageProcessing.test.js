import { describe, expect, it } from 'vitest';

import { baseName, clampArea, coverArea, fitWithin } from './imageProcessing.js';

describe('imageProcessing', () => {
  it('zmniejsza do 2000 px na dluzszym boku i nie powieksza', () => {
    expect(fitWithin(6000, 4000)).toEqual({ width: 2000, height: 1333 });
    expect(fitWithin(1000, 3000)).toEqual({ width: 667, height: 2000 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('przycina obszar kadru do granic obrazu', () => {
    expect(clampArea({ x: -3.2, y: 10.6, width: 5000, height: 99.4 }, 1000, 500)).toEqual({
      x: 0,
      y: 11,
      width: 1000,
      height: 99,
    });
    expect(clampArea(null, 10, 20)).toEqual({ x: 0, y: 0, width: 10, height: 20 });
  });

  it('tworzy bezpieczna nazwe pliku', () => {
    expect(baseName('Zdjęcie z marszu (1).JPG')).toBe('Zdjęcie-z-marszu-1');
    expect(baseName('.png')).toBe('obraz');
  });

  it('przycina od srodka do proporcji okladki 1200x630', () => {
    expect(coverArea(2000, 1125, 1200, 630)).toEqual({ x: 0, y: 38, width: 2000, height: 1050 });
    expect(coverArea(1000, 1000, 1200, 630)).toEqual({ x: 0, y: 238, width: 1000, height: 525 });
    expect(coverArea(4000, 1000, 1200, 630)).toEqual({ x: 1048, y: 0, width: 1905, height: 1000 });
  });
});
