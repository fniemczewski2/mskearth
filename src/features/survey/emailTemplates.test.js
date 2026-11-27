import { describe, expect, it } from 'vitest';

import { normalizeEmailSettings, renderTemplate, unknownPlaceholders } from './emailTemplates.js';

describe('emailTemplates', () => {
  it('uzupelnia brakujace ustawienia wartosciami domyslnymi', () => {
    const settings = normalizeEmailSettings(null);
    expect(settings.confirmation.enabled).toBe(true);
    expect(settings.reminders).toHaveLength(1);
    expect(settings.reminders[0].daysBefore).toBe(1);
  });

  it('ogranicza liczbe dni i zachowuje wylaczenie', () => {
    const settings = normalizeEmailSettings({
      confirmation: { enabled: false, subject: 'A', body: 'B' },
      reminders: [{ key: 'x', daysBefore: 500, enabled: true, subject: 'S', body: 'T' }],
    });
    expect(settings.confirmation.enabled).toBe(false);
    expect(settings.reminders[0].daysBefore).toBe(60);
    expect(normalizeEmailSettings({ reminders: [] }).reminders).toEqual([]);
  });

  it('wstawia znane znaczniki i zostawia nieznane', () => {
    expect(renderTemplate('Cześć {imie}, {inne}', { imie: 'Ola' })).toBe('Cześć Ola, {inne}');
    expect(unknownPlaceholders('{imie} {data} {imię} {foo}')).toEqual(['imię', 'foo']);
  });
});
