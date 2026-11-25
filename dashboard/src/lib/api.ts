// Every call this app makes to Supabase lives in this file.
//
// Public pages read ONLY the four public views (public_companies,
// funding_rounds, public_detections, public_sources). Admin pages read the tables, which the
// database lets through only for the admin account.
//
// Approving, rejecting and the approval suggestions are NOT computed here:
// they are database functions (supabase/schema.sql, section 5) called with
// supabase.rpc(). This file only passes the admin's choices along.
import { supabase } from './supabase.ts';
import type {
  ApplyField, Company, Detection, DetectionWithSources, FundingRound, PublicCompany, PublicDetection, Source, Suggestion,
} from './types.ts';
import { STATUSES } from './types.ts';

/** Stops on a database error, keeping the database's own readable message. */
function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

/** Supabase returns at most 1000 rows per call: read page after page until done. */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const size = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const chunk = check(await page(from, from + size - 1)) ?? [];
    rows.push(...chunk);
    if (chunk.length < size) return rows;
  }
}

const bySourceDate = (a: Source, b: Source) => (b.published_at || '').localeCompare(a.published_at || '');

// ---------------------------------------------------------------------------
// Public (visitors): views only
// ---------------------------------------------------------------------------

export const fetchPublicCompanies = () =>
  fetchAll<PublicCompany>((f, t) => supabase.from('public_companies').select('*').order('name').order('id').range(f, t));

export async function fetchPublicCompany(id: string): Promise<PublicCompany | null> {
  return check(await supabase.from('public_companies').select('*').eq('id', id).maybeSingle());
}

export const fetchFundingRounds = () =>
  fetchAll<FundingRound>((f, t) =>
    supabase.from('funding_rounds').select('*').order('announced_on', { ascending: false, nullsFirst: false }).order('id').range(f, t));

export async function fetchCompanyRounds(companyId: string): Promise<FundingRound[]> {
  return check(await supabase.from('funding_rounds').select('*').eq('company_id', companyId)
    .order('announced_on', { ascending: false, nullsFirst: false }));
}

export interface RoundFilters {
  search: string;
  check: 'all' | 'verified' | 'unverified';
  round: string; // 'all' or a round type
}

/** One page of the public "latest rounds" list, newest detection first, with the total matching the filters. */
export async function fetchPublicDetections(filters: RoundFilters, from: number, to: number) {
  let q = supabase.from('public_detections').select('*', { count: 'exact' });
  const term = filters.search.trim().replace(/[%_,()]/g, ' ').trim();
  if (term) q = q.ilike('company', `%${term}%`);
  if (filters.check !== 'all') q = q.eq('verified', filters.check === 'verified');
  if (filters.round !== 'all') q = q.eq('round_type', filters.round);
  const { data, count, error } = await q.order('detected_at', { ascending: false }).order('id').range(from, to);
  if (error) throw new Error(error.message);
  return { rows: (data ?? []) as PublicDetection[], total: count ?? 0 };
}

/** Articles of the given rounds, grouped by round id. */
export async function fetchPublicSources(detectionIds: string[]): Promise<Record<string, Source[]>> {
  const out: Record<string, Source[]> = {};
  const ids = [...new Set(detectionIds)];
  for (let i = 0; i < ids.length; i += 100) {   // keeps each request URL short
    const rows = check(await supabase.from('public_sources').select('*').in('detection_id', ids.slice(i, i + 100))) as Source[];
    for (const s of rows) (out[s.detection_id] ??= []).push(s);
  }
  Object.values(out).forEach((list) => list.sort(bySourceDate));
  return out;
}

// ---------------------------------------------------------------------------
// Admin: review queue and rejected list
// ---------------------------------------------------------------------------

const DETECTION_WITH_SOURCES = '*, detection_sources(*), companies(id, name, hq_country)';

const sortSources = (rows: DetectionWithSources[]) => {
  rows.forEach((d) => d.detection_sources?.sort(bySourceDate));
  return rows;
};

export async function fetchWaitingCount(): Promise<number> {
  const { count, error } = await supabase.from('funding_detections')
    .select('id', { count: 'exact', head: true }).eq('status', STATUSES.pending);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export interface QueueFilters {
  search: string;
  link: 'all' | 'new' | 'linked';
  round: string; // 'all' or a round type
}

/** One page of the "À valider" queue, newest first, with the total matching the filters. */
export async function fetchQueuePage(filters: QueueFilters, from: number, to: number) {
  let q = supabase.from('funding_detections').select(DETECTION_WITH_SOURCES, { count: 'exact' })
    .eq('status', STATUSES.pending);
  const term = filters.search.trim().replace(/[%_,()]/g, ' ').trim();
  if (term) q = q.ilike('company_name', `%${term}%`);
  if (filters.link === 'new') q = q.is('company_id', null);
  if (filters.link === 'linked') q = q.not('company_id', 'is', null);
  if (filters.round !== 'all') q = q.eq('round_type', filters.round);
  const { data, count, error } = await q.order('created_at', { ascending: false }).order('id').range(from, to);
  if (error) throw new Error(error.message);
  return { rows: sortSources((data ?? []) as DetectionWithSources[]), total: count ?? 0 };
}

export async function fetchRejectedPage(from: number, to: number) {
  const { data, count, error } = await supabase.from('funding_detections').select(DETECTION_WITH_SOURCES, { count: 'exact' })
    .eq('status', STATUSES.rejected)
    .order('reviewed_at', { ascending: false, nullsFirst: false }).order('id').range(from, to);
  if (error) throw new Error(error.message);
  return { rows: sortSources((data ?? []) as DetectionWithSources[]), total: count ?? 0 };
}

export async function fetchDetection(id: string): Promise<DetectionWithSources | null> {
  const row = check(await supabase.from('funding_detections').select(DETECTION_WITH_SOURCES).eq('id', id).maybeSingle()) as DetectionWithSources | null;
  return row ? sortSources([row])[0] : null;
}

/** Fields the admin may correct before approving. Never status or ai_extraction. */
export type DetectionPatch = Pick<Detection,
  'company_name' | 'round_type' | 'amount' | 'currency' | 'valuation_amount' | 'valuation_currency' | 'investors' | 'sector_detected' | 'country_detected' | 'summary' | 'announced_on'>;

export async function updateDetection(id: string, patch: DetectionPatch): Promise<void> {
  check(await supabase.from('funding_detections').update(patch).eq('id', id).select('id').single());
}

// ---------------------------------------------------------------------------
// Admin: the three review actions (database functions)
// ---------------------------------------------------------------------------

/** rpc('approval_suggestions'): the company updates to offer. Changes nothing. */
export async function fetchSuggestions(detectionId: string, companyId: string): Promise<Suggestion[]> {
  return (check(await supabase.rpc('approval_suggestions', { p_detection_id: detectionId, p_company_id: companyId })) ?? []) as Suggestion[];
}

export interface ApproveArgs {
  p_detection_id: string;
  /** an existing company, OR null when creating one */
  p_company_id: string | null;
  /** the new company's fields, OR null when linking to an existing one */
  p_new_company: Record<string, string | null> | null;
  p_apply: ApplyField[];
  p_investors_to_add: string[];
  p_review_note: string | null;
}

/** rpc('approve_detection'): does the whole approval in the database, all or nothing. Returns the company id. */
export async function approveDetection(args: ApproveArgs): Promise<string> {
  return check(await supabase.rpc('approve_detection', args)) as string;
}

/** rpc('reject_detection'): marks the detection "Rejeté", keeping the optional note. */
export async function rejectDetection(detectionId: string, note: string | null): Promise<void> {
  check(await supabase.rpc('reject_detection', { p_detection_id: detectionId, p_review_note: note }));
}

// ---------------------------------------------------------------------------
// Admin: companies
// ---------------------------------------------------------------------------

export const fetchCompanies = () =>
  fetchAll<Company>((f, t) => supabase.from('companies').select('*').order('name').order('id').range(f, t));

export async function fetchCompany(id: string): Promise<Company | null> {
  return check(await supabase.from('companies').select('*').eq('id', id).maybeSingle());
}

export async function fetchApprovedRoundsOf(companyId: string): Promise<DetectionWithSources[]> {
  const rows = check(await supabase.from('funding_detections').select(DETECTION_WITH_SOURCES)
    .eq('company_id', companyId).eq('status', STATUSES.approved)
    .order('announced_on', { ascending: false, nullsFirst: false })) as DetectionWithSources[];
  return sortSources(rows);
}

/** The editable company columns (everything except id, name_normalized and timestamps). */
export type CompanyPatch = Omit<Company, 'id' | 'created_at' | 'updated_at'>;

export async function updateCompany(id: string, patch: CompanyPatch): Promise<void> {
  check(await supabase.from('companies').update(patch).eq('id', id).select('id').single());
}

export async function insertCompany(row: CompanyPatch): Promise<string> {
  return (check(await supabase.from('companies').insert(row).select('id').single()) as { id: string }).id;
}
