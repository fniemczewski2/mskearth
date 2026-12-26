import { describe, expect, it } from 'vitest';

import { googleCredentials } from '../_lib/gmail.js';

const shared = { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', GOOGLE_REFRESH_TOKEN: 'c' };
const survey = {
  GOOGLE_SURVEY_CLIENT_ID: 'sa',
  GOOGLE_SURVEY_CLIENT_SECRET: 'sb',
  GOOGLE_SURVEY_REFRESH_TOKEN: 'sc',
};

describe('googleCredentials', () => {
  it('ankiety uzywaja wlasnego klienta, formularz kontaktowy wspolnego', () => {
    const env = { ...shared, ...survey };
    expect(googleCredentials('survey', env)).toMatchObject({ clientId: 'sa', refreshToken: 'sc' });
    expect(googleCredentials('default', env)).toMatchObject({ clientId: 'a', refreshToken: 'c' });
  });

  it('bez GOOGLE_SURVEY_* ankiety uzywaja GOOGLE_*', () => {
    expect(googleCredentials('survey', shared)).toMatchObject({ clientId: 'a', source: 'GOOGLE_*' });
  });

  it('odrzuca niepelny komplet GOOGLE_SURVEY_* i brak danych', () => {
    expect(() => googleCredentials('survey', { ...shared, GOOGLE_SURVEY_CLIENT_ID: 'sa' })).toThrow(
      /GOOGLE_SURVEY_REFRESH_TOKEN/
    );
    expect(() => googleCredentials('default', {})).toThrow(/GOOGLE_CLIENT_ID/);
  });
});
