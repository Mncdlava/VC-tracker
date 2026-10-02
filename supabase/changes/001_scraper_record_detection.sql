-- =====================================================================
-- Change 001 - the action the scraper uses to save what it finds.
--
-- Run once in the Supabase SQL Editor (safe on a database with data: it
-- only ADDS a function, nothing is deleted or modified). Running it again
-- is harmless. The same function is also in schema.sql for fresh installs.
-- =====================================================================

begin;

-- record_detection(detection, article)
-- Saves a new detection AND its first article in one all-or-nothing step,
-- so a detection can never exist without the article that revealed it.
--   * If the article link is already stored, nothing is created.
--   * Whatever the scraper sends, a new detection always starts as
--     "À valider" with origin "scraper": only you can approve or reject.
-- Returns {"id": <detection id>, "created": true|false} so the scraper can
-- report honestly whether something new entered your queue.
-- (Dropped first so this file can be re-run safely.)
drop function if exists public.record_detection(jsonb, jsonb);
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
    summary, announced_on, ai_extraction
  )
  select
    r.company_id, r.company_name, r.round_type, r.amount, r.currency,
    r.valuation_amount, r.valuation_currency, coalesce(r.investors, '{}'), r.sector_detected,
    r.summary, r.announced_on, r.ai_extraction
  from jsonb_populate_record(null::public.funding_detections, p_detection) as r
  returning id into v_id;

  insert into public.detection_sources (detection_id, url, title, outlet, published_at)
  values (v_id, p_source ->> 'url', p_source ->> 'title', p_source ->> 'outlet',
          (p_source ->> 'published_at')::timestamptz);

  return jsonb_build_object('id', v_id, 'created', true);
end;
$$;

-- Only the scraper's secret key may call it - not visitors, not logged-in users.
revoke execute on function public.record_detection(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.record_detection(jsonb, jsonb) to service_role;

commit;
