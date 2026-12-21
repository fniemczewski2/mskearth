// Alt i podpis obrazu artykulu w jezyku strony. Brak wersji EN = tekst polski oznaczony lang="pl".

export function imageText(img, lang) {
  if (!img) return { alt: '', altLang: undefined, caption: '', captionLang: undefined };
  const en = lang === 'en';
  const alt = img.decorative ? '' : (en && img.alten) || img.alt || '';
  const caption = (en && img.captionen) || img.caption || '';
  return {
    width: img.width,
    height: img.height,
    alt,
    altLang: en && alt && !img.alten ? 'pl' : undefined,
    caption,
    captionLang: en && caption && !img.captionen ? 'pl' : undefined,
  };
}
