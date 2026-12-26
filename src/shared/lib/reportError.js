/**
 * Jedno miejsce raportowania bledow przegladarki. W trybie deweloperskim wypisuje blad w konsoli;
 * w produkcji nie zasmieca konsoli odwiedzajacych. Tu mozna podpiac zewnetrzne raportowanie.
 */
export function reportError(scope, error, extra) {
  if (import.meta.env.DEV) console.error(`[${scope}]`, error, ...(extra === undefined ? [] : [extra]));
}
