import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchFundingRounds, fetchPublicCompanies, fetchPublicSources } from '../../lib/api.ts';
import type { FundingRound, PublicCompany, PublicDetection, Source } from '../../lib/types.ts';
import { countryCode, countryFromText } from '../../lib/geo.ts';
import { money } from '../../lib/format.ts';
import type { Lang } from '../../lib/strings.ts';

export const usePublicCompanies = () => useQuery({ queryKey: ['pub', 'companies'], queryFn: fetchPublicCompanies });
export const useFundingRounds = () => useQuery({ queryKey: ['pub', 'rounds'], queryFn: fetchFundingRounds });

/** Articles for the given rounds (from public_sources). */
export function usePublicSources(rounds: { id: string }[] | undefined) {
  const ids = (rounds ?? []).map((r) => r.id).sort();
  return useQuery({
    queryKey: ['pub', 'sources', ids.join(',')],
    queryFn: () => fetchPublicSources(ids),
    enabled: ids.length > 0,
    placeholderData: keepPreviousData, // keeps what is shown while "Load more" fetches the rest
  });
}

export const hqOf = (c: Pick<PublicCompany, 'hq_city' | 'hq_country'>) => [c.hq_city, c.hq_country].filter(Boolean).join(', ') || '—';

/** The company's country when known, otherwise the one the article text states. */
export const roundCountry = (d: PublicDetection, sources: Source[] | undefined) =>
  countryCode(d.country) ?? countryFromText(d.company, d.summary, (sources ?? []).map((s) => s.title));

export const roundAmount = (r: Pick<FundingRound, 'amount' | 'currency'>, lang: Lang, nd: string) => money(r.amount, r.currency, lang) || nd;
