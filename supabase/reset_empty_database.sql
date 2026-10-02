-- =====================================================================
-- Removes the VC tracker tables, views and actions, so that schema.sql
-- can be run again after a change to the database design.
--
-- SAFETY: it refuses to do anything if any of the three tables contains
-- data. It is only meant for an EMPTY database (before the Notion import).
-- Your login and admin setting are not touched.
-- =====================================================================

begin;

do $$
declare
  t text;
  has_rows boolean;
begin
  foreach t in array array['companies', 'funding_detections', 'detection_sources'] loop
    if to_regclass('public.' || t) is not null then
      execute format('select exists (select 1 from public.%I)', t) into has_rows;
      if has_rows then
        raise exception 'Table % contains data - nothing was removed.', t;
      end if;
    end if;
  end loop;
end $$;

drop view  if exists public.public_sources, public.funding_rounds, public.public_companies;
drop table if exists public.detection_sources, public.funding_detections, public.companies;

drop function if exists public.approve_detection(uuid, uuid, jsonb, text[], text[], text);
drop function if exists public.reject_detection(uuid, text);
drop function if exists public.record_detection(jsonb, jsonb);
drop function if exists public.approval_suggestions(uuid, uuid);
drop function if exists public.protect_ai_extraction();
drop function if exists public.set_updated_at();
drop function if exists public.format_money(numeric, text, date);
drop function if exists public.format_figure(numeric, numeric, boolean, text, date);
drop function if exists public.stage_rank(text);
drop function if exists public.is_admin();
drop function if exists public.normalize_name(text);

commit;
