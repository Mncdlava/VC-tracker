-- =====================================================================
-- Change 003 - show every detected round on the public site.
--
-- Until now visitors could only read rounds you APPROVED. After this they
-- can also read the ones still waiting in your review queue, so the public
-- "latest rounds" list is complete. The site marks them "not yet verified".
--
-- Still private, as before: rejected detections, your review notes, what
-- the AI answered, and the private columns of companies. Visitors still
-- cannot change anything.
--
-- Run once in the Supabase SQL Editor. All-or-nothing, deletes no data,
-- and running it again is harmless. Also in schema.sql for fresh installs.
-- =====================================================================

begin;

-- 1. Two more columns visitors may read (country and detection date).
grant select (country_detected, created_at) on public.funding_detections to anon;

-- 2. Which rows visitors may read: approved or waiting, never rejected.
drop policy if exists "public can read approved rounds" on public.funding_detections;
drop policy if exists "public can read detected rounds" on public.funding_detections;
create policy "public can read detected rounds" on public.funding_detections
  for select to anon using (status in ('Promu', 'À valider'));

drop policy if exists "public can read articles of approved rounds" on public.detection_sources;
drop policy if exists "public can read articles of detected rounds" on public.detection_sources;
create policy "public can read articles of detected rounds" on public.detection_sources
  for select to anon using (
    exists (select 1 from public.funding_detections fd
            where fd.id = detection_id and fd.status in ('Promu', 'À valider')));

-- 3. The list the public site reads.
-- Every detected round that was not rejected, for the public "latest rounds"
-- list. "verified" = approved by you. Detections without a usable company
-- name are left out.
create or replace view public.public_detections with (security_invoker = true) as
select
  fd.id, fd.company_id,
  coalesce(c.name, btrim(fd.company_name)) as company,
  coalesce(nullif(btrim(c.hq_country), ''), fd.country_detected) as country,
  fd.round_type, fd.amount, fd.currency, fd.valuation_amount, fd.valuation_currency,
  fd.investors, fd.sector_detected, fd.summary, fd.announced_on,
  fd.created_at as detected_at,
  fd.status = 'Promu' as verified
from public.funding_detections fd
left join public.companies c on c.id = fd.company_id
where fd.status in ('Promu', 'À valider')
  and coalesce(c.name, btrim(fd.company_name), '') <> ''
  and coalesce(c.name, fd.company_name) !~* '^\s*(https?:|empty string\s*$|unnamed\s*$)';

-- 4. The articles behind those rounds.
create or replace view public.public_sources with (security_invoker = true) as
select s.id, s.detection_id, s.url, s.title, s.outlet, s.published_at
from public.detection_sources s
join public.funding_detections fd on fd.id = s.detection_id
where fd.status in ('Promu', 'À valider');

revoke all on public.public_detections, public.public_sources from anon, authenticated;
grant select on public.public_detections, public.public_sources to anon, authenticated;

commit;

-- What you should see: 1 row. "shown" is a little under "approved + waiting"
-- (the difference is detections without a usable company name).
select
  (select count(*) from public.public_detections) as shown,
  (select count(*) from public.public_detections where verified) as verified,
  (select count(*) from public.funding_detections where status = 'Promu') as approved,
  (select count(*) from public.funding_detections where status = 'À valider') as waiting;
