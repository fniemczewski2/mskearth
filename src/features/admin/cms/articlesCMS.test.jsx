import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  fetchArticles: vi.fn(),
  createArticle: vi.fn(),
  updateArticle: vi.fn(),
  deleteArticle: vi.fn(),
  removeArticleFiles: vi.fn(),
  toggleAccept: vi.fn(),
  togglePinned: vi.fn(),
}));
vi.mock('../../news/db/article.js', () => db);

const storage = vi.hoisted(() => ({ uploadFile: vi.fn(), assertAllowedFile: vi.fn() }));
vi.mock('../../../services/storage/useUploadFiles.js', () => storage);

const processing = vi.hoisted(() => ({
  prepareUpload: vi.fn(),
  makeOgImage: vi.fn(),
  processImage: vi.fn(),
  fetchImageBlob: vi.fn(),
}));
vi.mock('./articles/imageProcessing.js', () => processing);

vi.mock('../useAdminUser.js', () => ({ default: () => ({ email: 'redakcja@msk.earth' }) }));

import ArticlesCMS from './articlesCMS.jsx';

const existing = {
  id: 'a1',
  title: 'Marsz',
  subtitle: '',
  content: '<p>Tekst artykułu</p>',
  titleen: '',
  subtitleen: '',
  contenten: '',
  author: 'redakcja@msk.earth',
  sourcelink: '',
  sourcetext: '',
  accepted: true,
  pinned: false,
  published: '2026-01-01T10:00:00.000Z',
  updated: '2026-12-01T10:00:00.123456+00:00',
  imgPaths: ['articles/a.webp', 'articles/b.webp'],
  imgurl: ['https://x.supabase.co/a.webp', 'https://x.supabase.co/b.webp'],
  imgmeta: [
    { alt: 'Pierwszy', width: 1600, height: 900 },
    { alt: 'Drugi', width: 800, height: 600 },
  ],
  imgalt: 'Pierwszy',
};

const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'foto.jpg', { type: 'image/jpeg' });

describe('ArticlesCMS', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.values({ ...db, ...storage, ...processing }).forEach((f) => f.mockReset());
    db.fetchArticles.mockResolvedValue([existing]);
    db.createArticle.mockResolvedValue({ id: 'n1', updated: 'x' });
    db.updateArticle.mockResolvedValue({ id: 'a1', updated: 'y' });
    db.removeArticleFiles.mockResolvedValue({ removed: 1, error: null });
    storage.assertAllowedFile.mockResolvedValue('jpg');
    storage.uploadFile.mockImplementation(async (file) =>
      file.type === 'image/jpeg' && file.name.startsWith('okladka') ? 'articles/og.jpg' : 'articles/nowy.webp'
    );
    processing.prepareUpload.mockImplementation(async (file) => ({ file, width: 2000, height: 1125 }));
    processing.makeOgImage.mockImplementation(async () => ({
      file: new File(['og'], 'okladka-og.jpg', { type: 'image/jpeg' }),
      width: 1200,
      height: 630,
    }));
    processing.fetchImageBlob.mockResolvedValue(new Blob(['x'], { type: 'image/webp' }));
    URL.createObjectURL = vi.fn(() => `blob:${Math.random()}`);
    URL.revokeObjectURL = vi.fn();
    globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);
    // jsdom nie liczy ukladu strony, a ProseMirror pyta o polozenie zaznaczenia.
    const rects = () => Object.assign([], { item: () => null });
    const box = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 });
    Range.prototype.getClientRects ??= rects;
    Range.prototype.getBoundingClientRect ??= box;
    Text.prototype.getClientRects ??= rects;
    document.elementFromPoint ??= () => null;
  });

  afterEach(() => vi.useRealTimers());

  it('wymaga altu kazdego obrazu i wysyla pliki dopiero przy zapisie', async () => {
    const user = userEvent.setup();
    render(<ArticlesCMS />);
    await screen.findByText('Marsz');

    await user.type(screen.getByLabelText('Tytuł *'), 'Nowy wpis');
    await user.upload(screen.getByLabelText(/Dodaj obrazy/), jpeg());
    expect(await screen.findByText(/· okładka/)).toBeInTheDocument();
    expect(storage.uploadFile).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Dodaj artykuł' }));
    expect(await screen.findByText(/Obraz 1: dodaj tekst alternatywny/)).toBeInTheDocument();
    const alt = screen.getByLabelText('Tekst alternatywny (PL) *');
    expect(alt).toHaveAttribute('aria-invalid', 'true');
    expect(db.createArticle).not.toHaveBeenCalled();

    await user.type(alt, 'Uczestnicy marszu z transparentami');
    await user.type(screen.getByLabelText('Słowa kluczowe'), 'klimat, Poznań, klimat, #strajk');
    await user.type(screen.getByLabelText('Podpis pod zdjęciem (PL, opcjonalnie)'), 'Fot. MSK');
    await user.click(screen.getByRole('button', { name: 'Dodaj artykuł' }));

    await waitFor(() => expect(db.createArticle).toHaveBeenCalledTimes(1));
    expect(storage.uploadFile).toHaveBeenCalledWith(expect.any(File), { prefix: 'articles' });
    const payload = db.createArticle.mock.calls[0][0];
    expect(payload).toMatchObject({
      title: 'Nowy wpis',
      author: 'redakcja@msk.earth',
      imgurl: ['articles/nowy.webp'],
      imgalt: 'Uczestnicy marszu z transparentami',
    });
    expect(payload.imgmeta[0]).toMatchObject({ caption: 'Fot. MSK', width: 2000, height: 1125 });
    expect(payload).not.toHaveProperty('titleua');
    expect(payload.keywords).toEqual(['klimat', 'Poznań', 'strajk']);
    expect(payload.keywordsen).toEqual([]);
    expect(payload.ogimage).toBe('articles/og.jpg');
    expect(processing.makeOgImage).toHaveBeenCalledTimes(1);
  });

  it('zmienia kolejnosc, usuwa obraz i kasuje jego plik po zapisie z kontrola konfliktu', async () => {
    const user = userEvent.setup();
    render(<ArticlesCMS />);
    await user.click(await screen.findByRole('button', { name: 'Edytuj: Marsz' }));

    await user.click(screen.getByRole('button', { name: 'Przesuń obraz 2 wyżej' }));
    const items = screen.getAllByRole('listitem');
    expect(within(items[0]).getByDisplayValue('Drugi')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Usuń obraz 2' }));
    await user.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));

    await waitFor(() => expect(db.updateArticle).toHaveBeenCalledTimes(1));
    const [id, payload, expected] = db.updateArticle.mock.calls[0];
    expect(id).toBe('a1');
    expect(expected).toBe(existing.updated);
    expect(payload.imgurl).toEqual(['articles/b.webp']);
    expect(payload.imgmeta).toEqual([
      { alt: 'Drugi', alten: '', caption: '', captionen: '', decorative: false, width: 800, height: 600 },
    ]);
    // Okladka sie zmienila, wiec powstaje nowy plik do podgladow linkow (z zapisanego obrazu).
    expect(processing.fetchImageBlob).toHaveBeenCalledWith('https://x.supabase.co/b.webp');
    expect(payload.ogimage).toBe('articles/og.jpg');
    expect(db.removeArticleFiles).toHaveBeenCalledWith(['articles/a.webp']);
  });

  it('nie tworzy okladki ponownie, gdy pierwszy obraz sie nie zmienil', async () => {
    db.fetchArticles.mockResolvedValue([{ ...existing, ogimagePath: 'articles/og-stary.jpg' }]);
    const user = userEvent.setup();
    render(<ArticlesCMS />);
    await user.click(await screen.findByRole('button', { name: 'Edytuj: Marsz' }));
    await user.click(screen.getByRole('button', { name: 'Usuń obraz 2' }));
    await user.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));

    await waitFor(() => expect(db.updateArticle).toHaveBeenCalled());
    expect(db.updateArticle.mock.calls[0][1].ogimage).toBe('articles/og-stary.jpg');
    expect(processing.makeOgImage).not.toHaveBeenCalled();
    expect(db.removeArticleFiles).toHaveBeenCalledWith(['articles/b.webp']);
  });

  it('usuwa okladke do udostepniania razem z ostatnim obrazem', async () => {
    db.fetchArticles.mockResolvedValue([{ ...existing, ogimagePath: 'articles/og-stary.jpg' }]);
    const user = userEvent.setup();
    render(<ArticlesCMS />);
    await user.click(await screen.findByRole('button', { name: 'Edytuj: Marsz' }));
    await user.click(screen.getByRole('button', { name: 'Usuń obraz 2' }));
    await user.click(screen.getByRole('button', { name: 'Usuń obraz 1' }));
    await user.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));

    await waitFor(() => expect(db.updateArticle).toHaveBeenCalled());
    expect(db.updateArticle.mock.calls[0][1]).toMatchObject({ imgurl: [], ogimage: null });
    expect(db.removeArticleFiles).toHaveBeenCalledWith([
      'articles/a.webp',
      'articles/b.webp',
      'articles/og-stary.jpg',
    ]);
  });

  it('blokuje zapis przy zbyt wielu slowach kluczowych', async () => {
    const user = userEvent.setup();
    render(<ArticlesCMS />);
    await user.click(await screen.findByRole('button', { name: 'Edytuj: Marsz' }));
    await user.type(screen.getByLabelText('Słowa kluczowe'), 'a,b,c,d,e,f,g,h,i,j,k');
    await user.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('maksymalnie 10');
    expect(db.updateArticle).not.toHaveBeenCalled();
  });

  it('pokazuje konflikt zapisu i nie kasuje plikow artykulu', async () => {
    db.updateArticle.mockRejectedValue(new Error('Ktoś zmienił ten artykuł'));
    const user = userEvent.setup();
    render(<ArticlesCMS />);
    await user.click(await screen.findByRole('button', { name: 'Edytuj: Marsz' }));
    await user.click(screen.getByRole('button', { name: 'Usuń obraz 1' }));
    await user.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ktoś zmienił ten artykuł');
    // Kasowana jest tylko nowa okladka wyslana przed nieudanym zapisem; pliki artykulu zostaja.
    expect(db.removeArticleFiles).toHaveBeenCalledTimes(1);
    expect(db.removeArticleFiles).toHaveBeenCalledWith(['articles/og.jpg']);
  });

  it('formatuje tresc naglowkiem H3 z paska narzedzi', async () => {
    const user = userEvent.setup();
    render(<ArticlesCMS />);
    await user.click(await screen.findByRole('button', { name: 'Edytuj: Marsz' }));

    const toolbar = await screen.findByRole('toolbar', { name: 'Formatowanie: Treść' });
    await user.click(within(toolbar).getByRole('button', { name: 'Nagłówek 3' }));
    expect(within(toolbar).getByRole('button', { name: 'Nagłówek 3' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await user.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));

    await waitFor(() => expect(db.updateArticle).toHaveBeenCalled());
    expect(db.updateArticle.mock.calls[0][1].content).toBe('<h3>Tekst artykułu</h3>');
  });

  it('zapisuje szkic w przegladarce i proponuje jego przywrocenie', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ArticlesCMS />);
    await screen.findByText('Marsz');
    await user.type(screen.getByLabelText('Tytuł *'), 'Szkic');
    await waitFor(() => expect(localStorage.getItem('msk-article-draft:new')).toContain('Szkic'), {
      timeout: 3000,
    });
    unmount();

    render(<ArticlesCMS />);
    await user.click(await screen.findByRole('button', { name: 'Przywróć szkic' }));
    expect(screen.getByLabelText('Tytuł *')).toHaveValue('Szkic');
  });

  it('ustawia przyszla date publikacji', async () => {
    render(<ArticlesCMS />);
    await screen.findByText('Marsz');
    const input = screen.getByLabelText('Data i godzina publikacji');
    fireEvent.change(input, { target: { value: '2099-05-01T12:00' } });
    expect(input).toHaveValue('2099-05-01T12:00');
    expect(screen.getByText(/Zaplanowany: artykuł pojawi się/)).toBeInTheDocument();
  });
});
