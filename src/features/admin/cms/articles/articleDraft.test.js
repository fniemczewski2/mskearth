import { afterEach, describe, expect, it } from 'vitest';

import {
  clearDraft,
  fromLocalInput,
  loadDraft,
  pruneDrafts,
  saveDraft,
  toLocalInput,
} from './articleDraft.js';

describe('articleDraft', () => {
  afterEach(() => localStorage.clear());

  it('zapisuje, wczytuje i usuwa szkic danego artykulu', () => {
    expect(saveDraft('a1', { form: { title: 'X' } })).toBe(true);
    expect(loadDraft('a1').data).toEqual({ form: { title: 'X' } });
    expect(loadDraft(null)).toBeNull();
    clearDraft('a1');
    expect(loadDraft('a1')).toBeNull();
  });

  it('ignoruje uszkodzone wpisy i usuwa stare szkice', () => {
    localStorage.setItem('msk-article-draft:new', '{zly json');
    expect(loadDraft(null)).toBeNull();
    localStorage.setItem(
      'msk-article-draft:old',
      JSON.stringify({ v: 1, savedAt: '2020-01-01T00:00:00Z', data: {} })
    );
    saveDraft('fresh', { form: {} });
    localStorage.setItem('inny-klucz', '1');
    pruneDrafts();
    expect(localStorage.getItem('msk-article-draft:old')).toBeNull();
    expect(localStorage.getItem('msk-article-draft:new')).toBeNull();
    expect(loadDraft('fresh')).not.toBeNull();
    expect(localStorage.getItem('inny-klucz')).toBe('1');
  });

  it('przelicza czas lokalny pola datetime-local', () => {
    const iso = fromLocalInput('2026-12-24T18:30');
    expect(toLocalInput(iso)).toBe('2026-12-24T18:30');
    expect(toLocalInput(null)).toBe('');
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('zle')).toBeNull();
  });
});
