// Sorting companies into groups for display. Changes no data.
import { STAGES, type PublicCompany } from './types.ts';
import { toUSD } from './format.ts';
import { countryCode, countryName, flagOf, regionName, REGIONS, regionOf } from './geo.ts';
import { STRINGS, type Lang } from './strings.ts';

export const GROUP_BY = ['sector', 'stage', 'country', 'region'] as const;
export type GroupBy = (typeof GROUP_BY)[number];

const SAVED = 'numdeal-group';
/** The grouping chosen last on this browser. */
export function savedGroupBy(): GroupBy {
  try {
    const v = localStorage.getItem(SAVED) as GroupBy | null;
    if (v && GROUP_BY.includes(v)) return v;
  } catch { /* ignore */ }
  return 'sector';
}
export function saveGroupBy(v: GroupBy) {
  try { localStorage.setItem(SAVED, v); } catch { /* ignore */ }
}

/** A group's id in page addresses: "sector:fintech", "country:none". */
export const groupId = (by: GroupBy, key: string) => `${by}:${key || 'none'}`;
export function parseGroupId(id: string | null | undefined): { by: GroupBy; key: string } | null {
  const [by, key] = (id ?? '').split(':');
  return key && GROUP_BY.includes(by as GroupBy) ? { by: by as GroupBy, key: key === 'none' ? '' : key } : null;
}

/**
 * companies.secteur is free text ("Puce photonique IA", "Voice AI"): almost
 * every company has its own. These broad families are read from that text,
 * first match wins, so the order matters: "Legal AI" is Legal before AI.
 */
const SECTORS: { key: string; en: string; fr: string; re: RegExp }[] = [
  { key: 'defence', en: 'Defence & aerospace', fr: 'Défense & aérospatial', re: /defen[cs]e|défense|drone|aerospace|aérospa|satellit|\bspace/ },
  { key: 'legal', en: 'Legal', fr: 'Juridique', re: /\blegal|juridi|\blaw\b/ },
  { key: 'health', en: 'Health & biotech', fr: 'Santé & biotech', re: /health|santé|dental|medic|médic|biolog|biotech|pharma|clinic|therap/ },
  { key: 'market', en: 'Market data', fr: 'Données de marché', re: /market intelligence|startup intelligence|ecosystems? analytics|pe\/vc/ },
  { key: 'fintech', en: 'Fintech & finance', fr: 'Fintech & finance', re: /fintech|banque|\bbank|crypto|payment|paiement|financ|finops|invest|compta|accounting|recouvrement|insur|assurance|private-equity|marchés prédictifs/ },
  { key: 'hr', en: 'HR & payroll', fr: 'RH & paie', re: /\bhr\b|\brh\b|payroll|\bpaie\b|workforce|recruit/ },
  { key: 'hardware', en: 'Quantum & chips', fr: 'Quantique & puces', re: /quant(um|ique)|\bchips?\b|puce|photoni|semiconductor|hardware/ },
  { key: 'robotics', en: 'Robotics', fr: 'Robotique', re: /robot/ },
  { key: 'energy', en: 'Energy & climate', fr: 'Énergie & climat', re: /énergie|energ|fusion|nuclear|nucléaire|climat|waste|solar|battery|batterie|carbon/ },
  { key: 'cyber', en: 'Cybersecurity', fr: 'Cybersécurité', re: /cyber|security|sécurité/ },
  { key: 'software', en: 'Business software', fr: "Logiciels d'entreprise", re: /\bsaas\b|\bcrm\b|\bgtm\b|planning|product management|productivity|automation|field services|contrats|custom products|cro\b|data infrastructure/ },
  { key: 'ai', en: 'AI', fr: 'IA', re: /\b(ai|ia|llm|ml|agentic)\b/ },
];

export interface Group<T> { key: string; title: string; flag: string; companies: T[] }

export function groupKey(c: PublicCompany, by: GroupBy): string {
  if (by === 'stage') return c.stade ?? '';
  const code = countryCode(c.hq_country);
  if (by === 'country') return code ?? '';
  if (by === 'region') return regionOf(code) ?? '';
  const s = (c.secteur ?? '').toLowerCase();
  return SECTORS.find((x) => x.re.test(s))?.key ?? '';
}

export function groupTitle(by: GroupBy, k: string, lang: Lang): string {
  const L = STRINGS[lang];
  if (!k) return by === 'stage' ? L.noStage : by === 'sector' ? L.unclassified : L.countryUnknown;
  if (by === 'stage') return k;
  if (by === 'country') return countryName(k, lang);
  if (by === 'region') return REGIONS.includes(k as (typeof REGIONS)[number]) ? regionName(k as (typeof REGIONS)[number], lang) : k;
  return SECTORS.find((x) => x.key === k)?.[lang] ?? k;
}

/** Highest known valuation first (fixed exchange rates); companies without one follow, by name. */
export function byValuation(a: PublicCompany, b: PublicCompany): number {
  const usd = (c: PublicCompany) => toUSD(Number(c.valuation_max ?? c.valuation_min ?? -1), c.valuation_currency);
  return usd(b) - usd(a) || a.name.localeCompare(b.name);
}

/** Groups in reading order; companies that fit nowhere come last. Order inside a group is kept. */
export function groupCompanies<T extends PublicCompany>(companies: T[], by: GroupBy, lang: Lang): Group<T>[] {
  const map = new Map<string, T[]>();
  for (const c of companies) {
    const k = groupKey(c, by);
    map.set(k, [...(map.get(k) ?? []), c]);
  }
  const order: readonly string[] = by === 'stage' ? STAGES : by === 'region' ? REGIONS : [];
  return [...map.entries()]
    .map(([key, list]) => ({ key, title: groupTitle(by, key, lang), flag: by === 'country' && key ? flagOf(key) : '', companies: list }))
    .sort((a, b) =>
      Number(!a.key) - Number(!b.key)
      || (order.length ? order.indexOf(a.key) - order.indexOf(b.key) : b.companies.length - a.companies.length)
      || a.title.localeCompare(b.title));
}
