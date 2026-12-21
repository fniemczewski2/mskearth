import { describe, expect, it } from 'vitest';

import { imageText } from './imageText.js';

describe('imageText', () => {
  const img = { alt: 'Marsz', alten: '', caption: 'Fot.', captionen: 'Photo', decorative: false };

  it('wybiera wersje jezykowa i oznacza polski tekst na stronie EN', () => {
    expect(imageText(img, 'pl')).toMatchObject({ alt: 'Marsz', altLang: undefined, caption: 'Fot.' });
    expect(imageText(img, 'en')).toMatchObject({ alt: 'Marsz', altLang: 'pl', caption: 'Photo' });
  });

  it('obraz dekoracyjny ma pusty alt', () => {
    expect(imageText({ ...img, decorative: true }, 'en')).toMatchObject({ alt: '', altLang: undefined });
    expect(imageText(undefined, 'pl').alt).toBe('');
  });
});
