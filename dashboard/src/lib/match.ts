// Comparing company names written differently. Same rule as the scraper's
// compact_company_name() and the database's compact_name().

/** "Black Forest Labs", "BlackForestLabs" and "black-forest labs" -> "blackforestlabs" */
export const compactName = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The one company whose name or alias is the same once spaces and punctuation are ignored, else null. */
export function sameNameCompany<T extends { id: string; name: string; aliases?: string[] | null }>(name: string | null | undefined, companies: T[]): T | null {
  const key = compactName(name);
  if (!key) return null;
  const hits = companies.filter((c) => [c.name, ...(c.aliases ?? [])].some((n) => compactName(n) === key));
  return hits.length === 1 ? hits[0] : null;
}
