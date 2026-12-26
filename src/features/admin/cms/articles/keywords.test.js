import { describe, expect, it } from 'vitest';

import { formatKeywords, keywordsError, parseKeywords } from './keywords.js';

describe('keywords', () => {
  it('dzieli po przecinku, srednikach i nowych liniach, usuwa duplikaty i #', () => {
    expect(parseKeywords(' klimat,Poznań;  strajk \n KLIMAT, #MSK,, ')).toEqual([
      'klimat',
      'Poznań',
      'strajk',
      'MSK',
    ]);
    expect(formatKeywords(['a', 'b'])).toBe('a, b');
    expect(formatKeywords(null)).toBe('');
  });

  it('pilnuje limitu liczby i dlugosci', () => {
    expect(keywordsError(parseKeywords('a,b'))).toBe('');
    expect(keywordsError('abcdefghijk'.split(''))).toContain('maksymalnie 10');
    expect(keywordsError(['x'.repeat(41)])).toContain('ponad 40');
  });
});
