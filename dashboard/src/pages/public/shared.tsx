import { useQuery } from '@tanstack/react-query';
import { fetchFundingRounds, fetchPublicCompanies, fetchPublicSources } from '../../lib/api.ts';
import type { FundingRound, PublicCompany } from '../../lib/types.ts';
import { money } from '../../lib/format.ts';
import type { Lang } from '../../lib/strings.ts';

export const usePublicCompanies = () => useQuery({ queryKey: ['pub', 'companies'], queryFn: fetchPublicCompanies });
export const useFundingRounds = () => useQuery({ queryKey: ['pub', 'rounds'], queryFn: fetchFundingRounds });

/** Articles for the given approved rounds (from public_sources). */
export function usePublicSources(rounds: FundingRound[] | undefined) {
  const ids = (rounds ?? []).map((r) => r.id).sort();
  return useQuery({
    queryKey: ['pub', 'sources', ids.join(',')],
    queryFn: () => fetchPublicSources(ids),
    enabled: ids.length > 0,
  });
}

export const hqOf = (c: Pick<PublicCompany, 'hq_city' | 'hq_country'>) => [c.hq_city, c.hq_country].filter(Boolean).join(', ') || '—';

export const roundAmount = (r: Pick<FundingRound, 'amount' | 'currency'>, lang: Lang, nd: string) => money(r.amount, r.currency, lang) || nd;
