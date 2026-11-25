// Shapes of the Supabase tables and views (see supabase/schema.sql).
// The allowed values below are copied from the database's CHECK rules:
// sending anything else is refused by the database.

export const STAGES = ['Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C', 'Series D', 'Series E', 'Series F', 'Series G', 'Pre-IPO', 'Public', 'Acquired'] as const;
export const ROUNDS = ['Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C', 'Series D', 'Series E', 'Series F', 'Series G', 'Bridge', 'Extension', 'Debt', 'Grant', 'Secondary', 'IPO'] as const;
export const MODELS = ['SaaS', 'Usage-based', 'Marketplace', 'Fintech', 'Deep tech', 'Open source'] as const;
export const MARKETS = ['B2B', 'B2C', 'B2B2C', 'Gov'] as const;
export const CURRENCIES = ['EUR', 'USD', 'GBP', 'Autre'] as const;
export const ETATS = ['Hot (new)', 'Hot', 'Mild'] as const;
export const STATUSES = { pending: 'À valider', approved: 'Promu', rejected: 'Rejeté' } as const;

export type Stage = (typeof STAGES)[number];
export type RoundType = (typeof ROUNDS)[number];
export type Currency = (typeof CURRENCIES)[number];
export type Status = (typeof STATUSES)[keyof typeof STATUSES];

/** The figure groups that follow the lowest / highest / estimate pattern. */
export type FigurePrefix = 'valuation' | 'funding_total' | 'arr' | 'employees';

export interface PublicCompany {
  id: string;
  name: string;
  stade: string | null;
  secteur: string | null;
  modele_de_revenue: string | null;
  marche_cible: string | null;
  hq_city: string | null;
  hq_country: string | null;
  website: string | null;
  valuation_min: number | null;
  valuation_max: number | null;
  valuation_is_estimate: boolean;
  valuation_currency: string | null;
  valuation_as_of: string | null;
  funding_total_min: number | null;
  funding_total_max: number | null;
  funding_total_is_estimate: boolean;
  funding_total_currency: string | null;
  funding_total_as_of: string | null;
  arr_min: number | null;
  arr_max: number | null;
  arr_is_estimate: boolean;
  arr_currency: string | null;
  arr_as_of: string | null;
  employees_min: number | null;
  employees_max: number | null;
  employees_is_estimate: boolean;
  figures_note: string | null;
  figures_source_url: string | null;
  investors: string[];
  concurrents: string | null;
  created_at: string;
  updated_at: string;
}

/** Full company row: public columns + aliases + the private columns (admin only). */
export interface Company extends PublicCompany {
  aliases: string[];
  note: string | null;
  a_creuser: boolean;
  etat: string[];
  date_derniere_verif: string | null;
}

export interface Source {
  id: number;
  detection_id: string;
  url: string;
  title: string | null;
  outlet: string | null;
  published_at: string | null;
  added_at?: string;
}

export interface Detection {
  id: string;
  company_id: string | null;
  company_name: string | null;
  round_type: string | null;
  amount: number | null;
  currency: string | null;
  valuation_amount: number | null;
  valuation_currency: string | null;
  investors: string[];
  sector_detected: string | null;
  /** Missing until supabase/changes/002 has been run. */
  country_detected?: string | null;
  summary: string | null;
  announced_on: string | null;
  status: Status;
  origin: string;
  ai_extraction: unknown;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

/** A detection as loaded by the admin pages: with its articles and linked company name. */
export interface DetectionWithSources extends Detection {
  detection_sources: Source[];
  companies: { id: string; name: string; hq_country: string | null } | null;
}

/** Row of the public view funding_rounds (approved detections only). */
export interface FundingRound {
  id: string;
  company_id: string;
  company: string;
  round_type: string | null;
  amount: number | null;
  currency: string | null;
  valuation_amount: number | null;
  valuation_currency: string | null;
  investors: string[];
  sector_detected: string | null;
  summary: string | null;
  announced_on: string | null;
}

/** Row of the public view public_detections: every detected round that was not rejected. */
export interface PublicDetection {
  id: string;
  company_id: string | null;
  company: string;
  country: string | null;
  round_type: string | null;
  amount: number | null;
  currency: string | null;
  valuation_amount: number | null;
  valuation_currency: string | null;
  investors: string[];
  sector_detected: string | null;
  summary: string | null;
  announced_on: string | null;
  detected_at: string;
  /** Approved by the admin. */
  verified: boolean;
}

/** One row returned by rpc('approval_suggestions'). */
export interface Suggestion {
  field: 'investor' | 'stade' | 'valuation' | 'funding_total' | 'secteur';
  current_value: string | null;
  suggested_value: string;
  ticked_by_default: boolean;
  reason: string;
}

/** The fields approve_detection() can apply, besides investors. */
export type ApplyField = 'stade' | 'valuation' | 'funding_total' | 'secteur';
