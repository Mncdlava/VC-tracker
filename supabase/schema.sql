-- =====================================================================
-- VC tracker - Supabase database structure (version 1)
-- =====================================================================
--
-- WHAT THIS FILE IS
-- A list of instructions that creates the empty database structure in
-- Supabase: the three tables, the rules that keep the data clean, who is
-- allowed to see what, and the "Approve" / "Reject" actions used by the
-- dashboard. It does NOT contain any data - importing the Notion data is
-- a separate, later step.
--
-- HOW TO RUN IT
-- See supabase/README.md. In short: paste the whole file into the SQL
-- Editor of an EMPTY Supabase project and click "Run". Everything runs as
-- one block: if any line fails, nothing at all is created.
--
-- THE IDEA IN ONE PICTURE
--   article (detection_sources)  = evidence
--     -> funding_detections      = a funding event found by the scraper,
--                                  reviewed by you (À valider -> Promu / Rejeté)
--     -> companies               = your curated company database
--   A "Promu" (approved) detection IS a funding round in the company's
--   history - it is not copied anywhere else.
-- =====================================================================

begin;


-- =====================================================================
-- 1. SMALL HELPER FUNCTIONS
-- Reusable building blocks used by the tables and actions further down.
-- =====================================================================

-- Turns "  Mistral   AI " into "mistral ai" so names can be compared
-- reliably. Same rule as the scraper uses today (lowercase + collapse
-- spaces). Used for company names, aliases and investor names.
create or replace function public.normalize_name(p_name text)
returns text
language sql
immutable
as $$
  select nullif(lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g')), '')
$$;

-- True only for YOU: a logged-in user whose account has been marked as
-- admin (see README, step "Make yourself the admin"). Other people who might
-- somehow log in get no special rights.
create or replace function public.is_admin()
returns boolean
language sql
stable
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
$$;

-- Gives each stage a position so "is this a later stage?" can be answered.
-- 'Acquired' deliberately has no position: an acquired company's stage is
-- never changed automatically.
create or replace function public.stage_rank(p_stage text)
returns integer
language sql
immutable
as $$
  select case p_stage
    when 'Pre-seed' then 1  when 'Seed'     then 2  when 'Series A' then 3
    when 'Series B' then 4  when 'Series C' then 5  when 'Series D' then 6
    when 'Series E' then 7  when 'Series F' then 8  when 'Series G' then 9
    when 'Pre-IPO'  then 10 when 'Public'   then 11
  end
$$;

-- Readable money text for the approval panel, e.g. "20000000 EUR (2026-07-01)".
create or replace function public.format_money(p_amount numeric, p_currency text, p_date date)
returns text
language sql
immutable
as $$
  select case when p_amount is null then null
              else trim_scale(p_amount)::text
                   || coalesce(' ' || p_currency, '')
                   || coalesce(' (' || p_date::text || ')', '')
         end
$$;

-- Keeps "updated_at" correct automatically whenever a row is edited.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;


-- =====================================================================
-- 2. TABLE: companies
-- One row = one company in your curated database.
-- Nothing ever creates a company automatically: only you, from the
-- dashboard (directly, or with "create company" while approving).
-- =====================================================================

create table public.companies (
  id                     uuid primary key default gen_random_uuid(),

  name                   text not null check (btrim(name) <> ''),
  -- Filled in automatically from "name". Being UNIQUE, it stops the same
  -- company being created twice ("Mistral AI" vs "mistral  ai").
  name_normalized        text generated always as (public.normalize_name(name)) stored unique,
  -- Other names the news uses for this company ("Mistral" for "Mistral AI").
  -- Grows automatically when you link a detection written differently.
  aliases                text[] not null default '{}',

  stade                  text check (stade in (
                           'Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C',
                           'Series D', 'Series E', 'Series F', 'Series G',
                           'Pre-IPO', 'Public', 'Acquired')),
  secteur                text,
  -- NOTE: 'Fintech' and 'Deep tech' are sectors rather than revenue models.
  -- Kept for now so the Notion import works; to be cleaned up later.
  modele_de_revenue      text check (modele_de_revenue in (
                           'SaaS', 'Usage-based', 'Marketplace', 'Fintech',
                           'Deep tech', 'Open source')),
  marche_cible           text check (marche_cible in ('B2B', 'B2C', 'B2B2C', 'Gov')),
  hq_city                text,
  hq_country             text,
  website                text,

  -- Each key figure = a real number + its currency + the date it was true.
  -- Empty means "not disclosed / unknown".
  valuation_amount       numeric check (valuation_amount >= 0),
  valuation_currency     text check (valuation_currency in ('EUR', 'USD', 'GBP', 'Autre')),
  valuation_date         date,
  funding_total_amount   numeric check (funding_total_amount >= 0),
  funding_total_currency text check (funding_total_currency in ('EUR', 'USD', 'GBP', 'Autre')),
  funding_total_date     date,
  arr_amount             numeric check (arr_amount >= 0),
  arr_currency           text check (arr_currency in ('EUR', 'USD', 'GBP', 'Autre')),
  arr_date               date,
  figures_note           text,   -- nuances: "range $8-15B", "market cap", "estimate"
  figures_source_url     text,   -- evidence for the figures above

  investors              text[] not null default '{}',
  employees_approx       integer check (employees_approx >= 0),
  concurrents            text,

  -- PRIVATE columns: never visible to the public (see section 6).
  note                   text,
  a_creuser              boolean not null default false,
  etat                   text[] not null default '{}'
                           check (etat <@ array['Hot (new)', 'Hot', 'Mild']),
  date_derniere_verif    date,

  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create trigger companies_set_updated_at
  before update on public.companies
  for each row execute function public.set_updated_at();


-- =====================================================================
-- 3. TABLE: funding_detections
-- One row = one funding event, from the moment the scraper detects it
-- until you approve ("Promu") or reject ("Rejeté") it.
-- Approved rows ARE the company's funding history (see the
-- "funding_rounds" view in section 7).
-- =====================================================================

create table public.funding_detections (
  id                 uuid primary key default gen_random_uuid(),

  -- Which company this round belongs to. Empty while the company is not in
  -- your database yet. If you delete a company, its pending detections just
  -- lose the link - but a company that has APPROVED rounds cannot be deleted
  -- (that would leave approved rounds attached to nothing, see the rule below).
  company_id         uuid references public.companies (id) on delete set null,
  company_name       text,          -- the name as written in the article

  round_type         text check (round_type in (
                       'Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C',
                       'Series D', 'Series E', 'Series F', 'Series G', 'Bridge',
                       'Extension', 'Debt', 'Grant', 'Secondary', 'IPO')),
  amount             numeric check (amount >= 0),
  currency           text check (currency in ('EUR', 'USD', 'GBP', 'Autre')),
  valuation_amount   numeric check (valuation_amount >= 0),
  valuation_currency text check (valuation_currency in ('EUR', 'USD', 'GBP', 'Autre')),
  investors          text[] not null default '{}',
  sector_detected    text,
  summary            text,
  announced_on       date,          -- when the round was announced

  status             text not null default 'À valider'
                       check (status in ('À valider', 'Promu', 'Rejeté')),
  origin             text not null default 'scraper'
                       check (origin in ('scraper', 'manual', 'notion_import')),

  -- Claude's original answer, exactly as received. Your edits go into the
  -- normal columns above; this snapshot is locked (see trigger below), so
  -- you can always see what the AI said versus what you approved.
  ai_extraction      jsonb,
  review_note        text,          -- why you rejected or corrected it
  reviewed_at        timestamptz,

  created_at         timestamptz not null default now(),   -- when it was detected
  updated_at         timestamptz not null default now(),

  -- An approved round must always belong to a company.
  constraint approved_round_needs_company
    check (status <> 'Promu' or company_id is not null)
);

create index funding_detections_status_idx     on public.funding_detections (status);
create index funding_detections_company_idx    on public.funding_detections (company_id);
create index funding_detections_created_at_idx on public.funding_detections (created_at desc);

create trigger funding_detections_set_updated_at
  before update on public.funding_detections
  for each row execute function public.set_updated_at();

-- Locks the AI snapshot once it has been written.
create or replace function public.protect_ai_extraction()
returns trigger
language plpgsql
as $$
begin
  if old.ai_extraction is not null
     and new.ai_extraction is distinct from old.ai_extraction then
    raise exception 'The original AI extraction cannot be changed - edit the normal fields instead';
  end if;
  return new;
end;
$$;

create trigger funding_detections_protect_ai_extraction
  before update on public.funding_detections
  for each row execute function public.protect_ai_extraction();


-- =====================================================================
-- 4. TABLE: detection_sources
-- One row = one news article supporting a funding detection (evidence).
-- =====================================================================

create table public.detection_sources (
  id            bigint generated always as identity primary key,
  -- Deleting a detection also deletes its article links.
  detection_id  uuid not null references public.funding_detections (id) on delete cascade,
  -- UNIQUE: the same article can never be stored twice.
  url           text not null unique check (btrim(url) <> ''),
  title         text,
  outlet        text,             -- "Sifted", "Tech.eu", ...
  published_at  timestamptz,
  added_at      timestamptz not null default now()
);

create index detection_sources_detection_idx on public.detection_sources (detection_id);


-- =====================================================================
-- 5. REVIEW ACTIONS (used by your dashboard)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 5a. approval_suggestions(detection, company)
-- Read-only. Lists the company updates the approval panel should offer,
-- with the current value, the suggested value and whether the checkbox is
-- ticked by default. Changes nothing.
--   field = 'investor' (one row per new investor), 'stade', 'valuation',
--           'funding_total' or 'secteur'.
-- Pass a company id to preview against a company you chose by hand;
-- otherwise the detection's own company is used.
-- ---------------------------------------------------------------------
create or replace function public.approval_suggestions(
  p_detection_id uuid,
  p_company_id   uuid default null
)
returns table (
  field             text,
  current_value     text,
  suggested_value   text,
  ticked_by_default boolean,
  reason            text
)
language plpgsql
stable
as $$
declare
  d               public.funding_detections;
  c               public.companies;
  v_round_date    date;
  v_stage         text;
  v_investor      text;
begin
  select * into d from public.funding_detections where id = p_detection_id;
  if not found then
    raise exception 'Detection % not found', p_detection_id;
  end if;

  select * into c from public.companies where id = coalesce(p_company_id, d.company_id);
  if not found then
    return;   -- no company chosen yet: nothing to compare against
  end if;

  v_round_date := coalesce(d.announced_on, d.created_at::date);

  -- Investors: only ADDED, never removed. One suggestion per new name.
  for v_investor in
    select distinct on (public.normalize_name(x)) btrim(x)
    from unnest(d.investors) as x
    where public.normalize_name(x) is not null
  loop
    if not exists (
      select 1 from unnest(c.investors) as existing
      where public.normalize_name(existing) = public.normalize_name(v_investor)
    ) then
      field := 'investor';  current_value := null;  suggested_value := v_investor;
      ticked_by_default := true;
      reason := 'New investor named in this round';
      return next;
    end if;
  end loop;

  -- Stage: only moves FORWARD. Debt, Grant, Bridge, Extension and Secondary
  -- never change the stage. IPO means the company is now Public.
  v_stage := case
    when d.round_type in ('Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C',
                          'Series D', 'Series E', 'Series F', 'Series G') then d.round_type
    when d.round_type = 'IPO' then 'Public'
  end;
  if v_stage is not null
     and c.stade is distinct from 'Acquired'
     and (c.stade is null or public.stage_rank(v_stage) > public.stage_rank(c.stade)) then
    field := 'stade';  current_value := c.stade;  suggested_value := v_stage;
    ticked_by_default := true;
    reason := case when c.stade is null then 'The company has no stage yet'
                   else 'This round is a later stage than the current one' end;
    return next;
  end if;

  -- Valuation: offered whenever the round states one (and it differs).
  -- Ticked only if the company has no valuation, or this one is newer.
  if d.valuation_amount is not null
     and (c.valuation_amount is distinct from d.valuation_amount
          or c.valuation_currency is distinct from d.valuation_currency) then
    field := 'valuation';
    current_value := public.format_money(c.valuation_amount, c.valuation_currency, c.valuation_date);
    suggested_value := public.format_money(d.valuation_amount, d.valuation_currency, v_round_date);
    ticked_by_default := c.valuation_amount is null
                         or (c.valuation_date is not null and v_round_date > c.valuation_date);
    reason := case
      when c.valuation_amount is null then 'The company has no valuation yet'
      when ticked_by_default then 'Newer than the current valuation'
      when c.valuation_date is null then 'The current valuation has no date - check which is newer'
      else 'Not newer than the current valuation'
    end;
    return next;
  end if;

  -- Funding total: "old total + this round", only when currencies match.
  -- Never ticked by default: news totals often already include this round.
  if d.amount is not null and d.currency is not null
     and (c.funding_total_currency is null or c.funding_total_currency = d.currency) then
    field := 'funding_total';
    current_value := public.format_money(c.funding_total_amount, c.funding_total_currency, c.funding_total_date);
    suggested_value := public.format_money(coalesce(c.funding_total_amount, 0) + d.amount, d.currency, v_round_date);
    ticked_by_default := false;
    reason := 'Current total + this round. Not ticked: the current total may already include it';
    return next;
  end if;

  -- Sector: only filled in when the company has none.
  if nullif(btrim(coalesce(c.secteur, '')), '') is null
     and nullif(btrim(coalesce(d.sector_detected, '')), '') is not null then
    field := 'secteur';  current_value := null;  suggested_value := btrim(d.sector_detected);
    ticked_by_default := true;
    reason := 'The company has no sector yet';
    return next;
  end if;
end;
$$;


-- ---------------------------------------------------------------------
-- 5b. approve_detection(...)
-- The "Approve" button. Does everything below as ONE all-or-nothing step.
--
--   p_detection_id     the detection being approved (must be "À valider")
--   Company - give at most one of these two:
--   p_company_id       link to this existing company, or
--   p_new_company      create this company first, e.g.
--                      {"name": "Company X", "secteur": "Fintech", "stade": "Series A"}
--                      (if neither is given, the detection's own company is used)
--   p_apply            which ticked suggestions to apply, any of:
--                      'stade', 'valuation', 'funding_total', 'secteur'
--   p_investors_to_add the ticked investor names to add to the company
--   p_review_note      optional note
--
-- Steps:
--   1. create or pick the company
--   2. apply ONLY the ticked updates (nothing else on the company changes)
--   3. remember the article's spelling of the name as an alias
--   4. mark the detection "Promu", linked to the company
--   5. link other pending detections with the same name to the company
--      (they stay pending - this only saves you linking them by hand)
-- Returns the company id.
-- ---------------------------------------------------------------------
create or replace function public.approve_detection(
  p_detection_id     uuid,
  p_company_id       uuid    default null,
  p_new_company      jsonb   default null,
  p_apply            text[]  default '{}',
  p_investors_to_add text[]  default '{}',
  p_review_note      text    default null
)
returns uuid
language plpgsql
as $$
declare
  d             public.funding_detections;
  s             record;
  v_company_id  uuid;
  v_round_date  date;
  v_source_url  text;
begin
  if not public.is_admin() then
    raise exception 'Only the admin can approve detections';
  end if;

  if not (coalesce(p_apply, '{}') <@ array['stade', 'valuation', 'funding_total', 'secteur']) then
    raise exception 'Unknown update in p_apply: %', p_apply;
  end if;

  -- Lock the detection so two clicks cannot approve it twice.
  select * into d from public.funding_detections where id = p_detection_id for update;
  if not found then
    raise exception 'Detection % not found', p_detection_id;
  end if;
  if d.status <> 'À valider' then
    raise exception 'This detection has already been reviewed (status: %)', d.status;
  end if;

  -- 1. Which company?
  if p_company_id is not null and p_new_company is not null then
    raise exception 'Choose an existing company OR create a new one, not both';
  end if;

  if p_new_company is not null then
    begin
      insert into public.companies (
        name, aliases, stade, secteur, modele_de_revenue, marche_cible,
        hq_city, hq_country, website,
        valuation_amount, valuation_currency, valuation_date,
        funding_total_amount, funding_total_currency, funding_total_date,
        arr_amount, arr_currency, arr_date,
        figures_note, figures_source_url, investors, employees_approx,
        concurrents, note, a_creuser, etat, date_derniere_verif
      )
      select
        r.name, coalesce(r.aliases, '{}'), r.stade, r.secteur, r.modele_de_revenue, r.marche_cible,
        r.hq_city, r.hq_country, r.website,
        r.valuation_amount, r.valuation_currency, r.valuation_date,
        r.funding_total_amount, r.funding_total_currency, r.funding_total_date,
        r.arr_amount, r.arr_currency, r.arr_date,
        r.figures_note, r.figures_source_url, coalesce(r.investors, '{}'), r.employees_approx,
        r.concurrents, r.note, coalesce(r.a_creuser, false), coalesce(r.etat, '{}'), r.date_derniere_verif
      from jsonb_populate_record(null::public.companies, p_new_company) as r
      returning id into v_company_id;
    exception when unique_violation then
      raise exception 'A company called "%" already exists - link the detection to it instead',
        p_new_company ->> 'name';
    end;
  else
    v_company_id := coalesce(p_company_id, d.company_id);
    if v_company_id is null then
      raise exception 'This detection has no company yet: choose an existing company or create a new one';
    end if;
    perform 1 from public.companies where id = v_company_id for update;
    if not found then
      raise exception 'Company % not found', v_company_id;
    end if;
  end if;

  -- 2. Apply only the ticked updates, using the same suggestions the
  --    dashboard displayed.
  v_round_date := coalesce(d.announced_on, d.created_at::date);
  select url into v_source_url
  from public.detection_sources
  where detection_id = d.id
  order by coalesce(published_at, added_at)
  limit 1;

  for s in select * from public.approval_suggestions(d.id, v_company_id) loop
    if s.field = 'investor' then
      if exists (select 1 from unnest(coalesce(p_investors_to_add, '{}')) as x
                 where public.normalize_name(x) = public.normalize_name(s.suggested_value)) then
        update public.companies
           set investors = investors || s.suggested_value
         where id = v_company_id;
      end if;

    elsif s.field = 'stade' and 'stade' = any(p_apply) then
      update public.companies set stade = s.suggested_value where id = v_company_id;

    elsif s.field = 'valuation' and 'valuation' = any(p_apply) then
      update public.companies
         set valuation_amount   = d.valuation_amount,
             valuation_currency = d.valuation_currency,
             valuation_date     = v_round_date,
             figures_source_url = coalesce(v_source_url, figures_source_url)
       where id = v_company_id;

    elsif s.field = 'funding_total' and 'funding_total' = any(p_apply) then
      update public.companies
         set funding_total_amount   = coalesce(funding_total_amount, 0) + d.amount,
             funding_total_currency = d.currency,
             funding_total_date     = v_round_date,
             figures_source_url     = coalesce(v_source_url, figures_source_url)
       where id = v_company_id;

    elsif s.field = 'secteur' and 'secteur' = any(p_apply) then
      update public.companies set secteur = s.suggested_value where id = v_company_id;
    end if;
  end loop;

  -- 3. Remember the article's spelling of the name, if it differs.
  update public.companies c
     set aliases = c.aliases || btrim(d.company_name)
   where c.id = v_company_id
     and public.normalize_name(d.company_name) is not null
     and public.normalize_name(d.company_name) <> c.name_normalized
     and not exists (select 1 from unnest(c.aliases) as a
                     where public.normalize_name(a) = public.normalize_name(d.company_name));

  -- 4. The detection is now an approved funding round of this company.
  update public.funding_detections
     set status      = 'Promu',
         company_id  = v_company_id,
         reviewed_at = now(),
         review_note = coalesce(p_review_note, review_note)
   where id = d.id;

  -- 5. Link other pending detections that use one of this company's names.
  update public.funding_detections fd
     set company_id = v_company_id
   where fd.status = 'À valider'
     and fd.company_id is null
     and public.normalize_name(fd.company_name) in (
           select c.name_normalized from public.companies c where c.id = v_company_id
           union
           select public.normalize_name(a)
           from public.companies c, unnest(c.aliases) as a
           where c.id = v_company_id);

  return v_company_id;
end;
$$;


-- ---------------------------------------------------------------------
-- 5c. reject_detection(detection, note)
-- The "Reject" button. The row is kept (status "Rejeté") so that if
-- another outlet covers the same story later, the scraper attaches the
-- article to it instead of putting the story back in your queue.
-- ---------------------------------------------------------------------
create or replace function public.reject_detection(
  p_detection_id uuid,
  p_review_note  text default null
)
returns void
language plpgsql
as $$
declare
  v_status text;
begin
  if not public.is_admin() then
    raise exception 'Only the admin can reject detections';
  end if;

  select status into v_status from public.funding_detections where id = p_detection_id for update;
  if not found then
    raise exception 'Detection % not found', p_detection_id;
  end if;
  if v_status <> 'À valider' then
    raise exception 'This detection has already been reviewed (status: %)', v_status;
  end if;

  update public.funding_detections
     set status      = 'Rejeté',
         reviewed_at = now(),
         review_note = coalesce(p_review_note, review_note)
   where id = p_detection_id;
end;
$$;


-- =====================================================================
-- 6. WHO CAN SEE AND DO WHAT
--
--   Visitors of the public site ("anon")  : read curated data only -
--       companies without the private columns, APPROVED rounds, and the
--       articles behind approved rounds.
--   You, logged in as admin               : see and edit everything,
--                                           approve and reject.
--   The scraper (secret "service_role" key, stored in GitHub Secrets):
--       full access - Supabase gives that key every right. Keep it secret.
--   Anyone else who logs in               : nothing.
-- =====================================================================

alter table public.companies          enable row level security;
alter table public.funding_detections enable row level security;
alter table public.detection_sources  enable row level security;

-- Start from "no rights", then grant exactly what is needed.
revoke all on public.companies, public.funding_detections, public.detection_sources
  from anon, authenticated;

-- You (admin): everything.
grant select, insert, update, delete
  on public.companies, public.funding_detections, public.detection_sources
  to authenticated;

create policy "admin has full access" on public.companies
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin has full access" on public.funding_detections
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin has full access" on public.detection_sources
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Public visitors: only the public columns...
grant select (
  id, name, stade, secteur, modele_de_revenue, marche_cible,
  hq_city, hq_country, website,
  valuation_amount, valuation_currency, valuation_date,
  funding_total_amount, funding_total_currency, funding_total_date,
  arr_amount, arr_currency, arr_date,
  figures_note, figures_source_url, investors, employees_approx, concurrents,
  created_at, updated_at
) on public.companies to anon;

grant select (
  id, company_id, company_name, round_type, amount, currency,
  valuation_amount, valuation_currency, investors, sector_detected,
  summary, announced_on, status
) on public.funding_detections to anon;

grant select (
  id, detection_id, url, title, outlet, published_at
) on public.detection_sources to anon;

-- ...and only the curated rows.
create policy "public can read companies" on public.companies
  for select to anon using (true);
create policy "public can read approved rounds" on public.funding_detections
  for select to anon using (status = 'Promu');
create policy "public can read articles of approved rounds" on public.detection_sources
  for select to anon using (
    exists (select 1 from public.funding_detections fd
            where fd.id = detection_id and fd.status = 'Promu'));

-- The review actions: only for logged-in users (and they check is_admin).
revoke execute on function public.approval_suggestions(uuid, uuid) from public, anon;
revoke execute on function public.approve_detection(uuid, uuid, jsonb, text[], text[], text) from public, anon;
revoke execute on function public.reject_detection(uuid, text) from public, anon;
grant execute on function public.approval_suggestions(uuid, uuid) to authenticated;
grant execute on function public.approve_detection(uuid, uuid, jsonb, text[], text[], text) to authenticated;
grant execute on function public.reject_detection(uuid, text) to authenticated;


-- =====================================================================
-- 7. READY-MADE VIEWS FOR THE FRONTEND
-- A view is a saved filter: it looks like a table but stores nothing, so
-- it can never get out of date. "security_invoker" means the view applies
-- the visitor's own rights from section 6 - it cannot leak anything.
-- =====================================================================

-- Companies, public columns only.
create view public.public_companies with (security_invoker = true) as
select
  id, name, stade, secteur, modele_de_revenue, marche_cible,
  hq_city, hq_country, website,
  valuation_amount, valuation_currency, valuation_date,
  funding_total_amount, funding_total_currency, funding_total_date,
  arr_amount, arr_currency, arr_date,
  figures_note, figures_source_url, investors, employees_approx, concurrents,
  created_at, updated_at
from public.companies;

-- The funding history: approved detections only, with the company name.
create view public.funding_rounds with (security_invoker = true) as
select
  fd.id, fd.company_id, c.name as company, fd.round_type,
  fd.amount, fd.currency, fd.valuation_amount, fd.valuation_currency,
  fd.investors, fd.sector_detected, fd.summary, fd.announced_on
from public.funding_detections fd
join public.companies c on c.id = fd.company_id
where fd.status = 'Promu';

-- The articles behind approved rounds.
create view public.public_sources with (security_invoker = true) as
select s.id, s.detection_id, s.url, s.title, s.outlet, s.published_at
from public.detection_sources s
join public.funding_detections fd on fd.id = s.detection_id
where fd.status = 'Promu';

revoke all on public.public_companies, public.funding_rounds, public.public_sources
  from anon, authenticated;
grant select on public.public_companies, public.funding_rounds, public.public_sources
  to anon, authenticated;

commit;
