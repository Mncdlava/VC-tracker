-- =====================================================================
-- Change 002 - countries for flags, and names written without spaces.
--
-- Run once in the Supabase SQL Editor. All-or-nothing: if any step fails,
-- nothing is changed. Nothing is deleted, and nothing that is already
-- filled in is overwritten. Running it again is harmless. The same changes
-- are also in schema.sql for fresh installs (except steps 4 and 5, which
-- only concern the rows already in your database).
-- =====================================================================

begin;

-- 1. Comparing names without spaces and punctuation.
-- Only the letters and digits of a name, so "Black Forest Labs" and
-- "BlackForestLabs" can be recognised as the same company. Same rule as the
-- scraper's compact_company_name().
create or replace function public.compact_name(p_name text)
returns text
language sql
immutable
as $$
  select nullif(regexp_replace(lower(coalesce(p_name, '')), '[^[:alnum:]]', '', 'g'), '')
$$;

-- 2. Where the article says the company is based (filled by the scraper,
--    correctable in the dashboard). Private, like the rest of a detection
--    that is still waiting.
alter table public.funding_detections add column if not exists country_detected text;

-- 3. The scraper's save action, now keeping that country.
--    (Replaced in place, so who may call it stays the same.)
create or replace function public.record_detection(p_detection jsonb, p_source jsonb)
returns jsonb
language plpgsql
as $$
declare
  v_id uuid;
begin
  if nullif(btrim(coalesce(p_source ->> 'url', '')), '') is null then
    raise exception 'record_detection needs an article url';
  end if;

  select detection_id into v_id from public.detection_sources where url = p_source ->> 'url';
  if found then
    return jsonb_build_object('id', v_id, 'created', false);
  end if;

  insert into public.funding_detections (
    company_id, company_name, round_type, amount, currency,
    valuation_amount, valuation_currency, investors, sector_detected,
    country_detected, summary, announced_on, ai_extraction
  )
  select
    r.company_id, r.company_name, r.round_type, r.amount, r.currency,
    r.valuation_amount, r.valuation_currency, coalesce(r.investors, '{}'), r.sector_detected,
    nullif(btrim(r.country_detected), ''), r.summary, r.announced_on, r.ai_extraction
  from jsonb_populate_record(null::public.funding_detections, p_detection) as r
  returning id into v_id;

  insert into public.detection_sources (detection_id, url, title, outlet, published_at)
  values (v_id, p_source ->> 'url', p_source ->> 'title', p_source ->> 'outlet',
          (p_source ->> 'published_at')::timestamptz);

  return jsonb_build_object('id', v_id, 'created', true);
end;
$$;

-- 4. Waiting detections marked "new company" that are in fact a company you
--    follow, written differently. Skipped when several companies could match.
with names as (
  select c.id, public.compact_name(n) as key
  from public.companies c, unnest(array[c.name] || c.aliases) as n
), unambiguous as (
  select key, (array_agg(distinct id))[1] as company_id
  from names
  where key is not null
  group by key
  having count(distinct id) = 1
)
update public.funding_detections fd
   set company_id = u.company_id
  from unambiguous u
 where fd.status = 'À valider'
   and fd.company_id is null
   and public.compact_name(fd.company_name) = u.key;

-- 5. Missing countries of companies you follow. Only fills empty ones.
update public.companies c
   set hq_country = v.country
  from (values
  ('BlackForestLabs', 'Germany'),
  ('Mistral AI', 'France'),
  ('Gradium', 'France'),
  ('Filigran', 'France'),
  ('Skello', 'France'),
  ('Bending Spoons', 'Italy'),
  ('Fonio.ai', 'Austria'),
  ('Dealroom', 'Netherlands'),
  ('Greyparrot', 'United Kingdom'),
  ('Revolut', 'United Kingdom'),
  ('IQM Quantum Computers', 'Finland'),
  ('Strise', 'Norway'),
  ('Cloudfare', 'United States'),
  ('Databricks', 'United States'),
  ('Deel', 'United States'),
  ('Hubspot', 'United States'),
  ('Linear', 'United States'),
  ('Notion', 'United States'),
  ('Ramp', 'United States'),
  ('Salesforce', 'United States')
  ) as v (name, country)
 where c.name_normalized = public.normalize_name(v.name)
   and nullif(btrim(coalesce(c.hq_country, '')), '') is null;

commit;

-- What you should see: 1 row, with 94 companies, "Arrakis, Poolside AI" still
-- without a country, and Black Forest Labs linked to BlackForestLabs.
select
  (select count(*) from public.companies) as companies,
  (select string_agg(name, ', ' order by name) from public.companies
    where nullif(btrim(coalesce(hq_country, '')), '') is null) as still_without_country,
  (select string_agg(fd.company_name || ' -> ' || c.name, ', ')
     from public.funding_detections fd join public.companies c on c.id = fd.company_id
    where fd.status = 'À valider'
      and public.normalize_name(fd.company_name) <> c.name_normalized) as linked_despite_spelling;
