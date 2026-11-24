import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLang } from '../../lib/i18n.tsx';
import { blankToNull, dateL, fig, money, splitList, stageColor, toNumberOrNull } from '../../lib/format.ts';
import { CURRENCIES, ETATS, MARKETS, MODELS, STAGES, type Company, type FigurePrefix } from '../../lib/types.ts';
import { fetchApprovedRoundsOf, fetchCompany, insertCompany, updateCompany, type CompanyPatch } from '../../lib/api.ts';
import { Check, ErrorBox, Field, Skeletons, Sources } from '../../components/bits.tsx';
import { useToast } from '../../components/Toast.tsx';
import { Options } from './Approve.tsx';

/** /admin/companies/:id edits a company; /admin/companies/new creates one. */
export default function CompanyEditor() {
  const { id = 'new' } = useParams();
  const { L } = useLang();
  const isNew = id === 'new';
  const company = useQuery({ queryKey: ['admin', 'company', id], queryFn: () => fetchCompany(id), enabled: !isNew });

  return (
    <main className="page">
      <div className="wrap w-1180 stack" style={{ paddingTop: 36, paddingBottom: 80, gap: 24 }}>
        <Link to="/admin/companies" className="btn-ghost back">← {L.acTitle}</Link>
        <ErrorBox error={company.error} />
        {!isNew && company.isLoading && <Skeletons n={3} height={140} />}
        {!isNew && company.data === null && <div className="empty-box">{L.notFound}</div>}
        {isNew && <Editor key="new" company={null} />}
        {!isNew && company.data && <Editor key={company.data.id + company.data.updated_at} company={company.data} />}
      </div>
    </main>
  );
}

const FIGS: { p: FigurePrefix; money: boolean }[] = [
  { p: 'valuation', money: true }, { p: 'funding_total', money: true }, { p: 'arr', money: true }, { p: 'employees', money: false },
];

type Draft = Record<string, string | boolean | string[]>;

function toDraft(c: Company | null): Draft {
  const s = (v: unknown) => (v == null ? '' : String(v));
  const D: Draft = {
    name: s(c?.name), aliases: (c?.aliases ?? []).join(', '), stade: s(c?.stade), secteur: s(c?.secteur),
    modele_de_revenue: s(c?.modele_de_revenue), marche_cible: s(c?.marche_cible), hq_city: s(c?.hq_city), hq_country: s(c?.hq_country),
    website: s(c?.website), figures_note: s(c?.figures_note), figures_source_url: s(c?.figures_source_url),
    investors: (c?.investors ?? []).join(', '), concurrents: s(c?.concurrents), note: s(c?.note),
    a_creuser: !!c?.a_creuser, etat: [...(c?.etat ?? [])], date_derniere_verif: s(c?.date_derniere_verif),
  };
  const row = (c ?? {}) as Record<string, unknown>;
  for (const { p, money: m } of FIGS) {
    D[p + '_min'] = s(row[p + '_min']);
    D[p + '_max'] = s(row[p + '_max']);
    D[p + '_is_estimate'] = !!row[p + '_is_estimate'];
    if (m) {
      D[p + '_currency'] = s(row[p + '_currency']);
      D[p + '_as_of'] = row[p + '_as_of'] ? String(row[p + '_as_of']).slice(0, 7) : '';
    }
  }
  return D;
}

function Editor({ company }: { company: Company | null }) {
  const { L, lang } = useLang();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [D, setD] = useState<Draft>(() => toDraft(company));
  const str = (k: string) => D[k] as string;
  const set = (k: string, v: string | boolean | string[]) => setD((d) => ({ ...d, [k]: v }));
  const input = (k: string) => ({ value: str(k), onChange: (e: { target: { value: string } }) => set(k, e.target.value) });

  const rounds = useQuery({
    queryKey: ['admin', 'companyRounds', company?.id],
    queryFn: () => fetchApprovedRoundsOf(company!.id),
    enabled: !!company,
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!str('name').trim()) throw new Error(L.nameRequired);
      const patch: Record<string, unknown> = {
        name: str('name').trim(), aliases: splitList(str('aliases')), stade: blankToNull(str('stade')), secteur: blankToNull(str('secteur')),
        modele_de_revenue: blankToNull(str('modele_de_revenue')), marche_cible: blankToNull(str('marche_cible')),
        hq_city: blankToNull(str('hq_city')), hq_country: blankToNull(str('hq_country')), website: blankToNull(str('website')),
        figures_note: blankToNull(str('figures_note')), figures_source_url: blankToNull(str('figures_source_url')),
        investors: splitList(str('investors')), concurrents: blankToNull(str('concurrents')), note: blankToNull(str('note')),
        a_creuser: !!D.a_creuser, etat: D.etat, date_derniere_verif: blankToNull(str('date_derniere_verif')),
      };
      for (const { p, money: m } of FIGS) {
        for (const k of [p + '_min', p + '_max']) {
          const n = toNumberOrNull(str(k));
          if (n != null && (Number.isNaN(n) || n < 0)) throw new Error(L.figuresNumbers);
          if (n != null && !m && !Number.isInteger(n)) throw new Error(L.employeesWhole);
          patch[k] = n;
        }
        patch[p + '_is_estimate'] = !!D[p + '_is_estimate'];
        if (m) {
          patch[p + '_currency'] = blankToNull(str(p + '_currency'));
          patch[p + '_as_of'] = str(p + '_as_of') ? str(p + '_as_of') + '-01' : null; // the database stores the 1st of the month
        }
      }
      if (company) { await updateCompany(company.id, patch as CompanyPatch); return company.id; }
      return insertCompany(patch as CompanyPatch);
    },
    onSuccess: async (id) => {
      toast(company ? L.saved : L.created);
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin'] }), qc.invalidateQueries({ queryKey: ['pub'] }), qc.invalidateQueries({ queryKey: ['queue'] })]);
      if (!company) navigate(`/admin/companies/${id}`, { replace: true });
    },
  });

  return (
    <>
      <div className="row-c" style={{ gap: 14 }}>
        <h1 style={{ font: '600 36px var(--sans)', letterSpacing: '-.025em' }}>{str('name') || company?.name || L.newCompanyTitle}</h1>
        <div style={{ flex: 1 }} />
        <Link to="/admin/companies" className="btn btn-outline" style={{ color: 'var(--muted)', padding: '10px 16px' }}>{L.cancel}</Link>
        <button className="btn btn-primary" style={{ padding: '11px 20px' }} disabled={save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? L.saving : L.save}
        </button>
      </div>
      <ErrorBox error={save.error} />

      <section className="panel">
        <span className="panel-title">{L.identity}</span>
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <Field label={L.name}><input className="input" {...input('name')} /></Field>
          <Field label={L.aliases}><input className="input" {...input('aliases')} /></Field>
          <Field label={L.stage}><Options value={str('stade')} options={STAGES} onChange={(v) => set('stade', v)} /></Field>
          <Field label={L.sector}><input className="input" {...input('secteur')} /></Field>
          <Field label={L.revenueModel}><Options value={str('modele_de_revenue')} options={MODELS} onChange={(v) => set('modele_de_revenue', v)} /></Field>
          <Field label={L.targetMarket}><Options value={str('marche_cible')} options={MARKETS} onChange={(v) => set('marche_cible', v)} /></Field>
          <Field label={L.city}><input className="input" {...input('hq_city')} /></Field>
          <Field label={L.countryL}><input className="input" {...input('hq_country')} /></Field>
          <Field label={L.website}><input className="input" placeholder="https://" {...input('website')} /></Field>
        </div>
      </section>

      <section className="panel">
        <span className="panel-title">{L.figures}</span>
        <div className="list-1px">
          {FIGS.map(({ p, money: m }) => {
            const label = { valuation: L.val, funding_total: L.funding, arr: L.arr, employees: L.employees }[p];
            const num = (k: string) => { const n = toNumberOrNull(str(k)); return n == null || Number.isNaN(n) ? null : n; };
            const pv = fig({
              [p + '_min']: num(p + '_min'), [p + '_max']: num(p + '_max'), [p + '_is_estimate']: D[p + '_is_estimate'],
              [p + '_currency']: m ? blankToNull(str(p + '_currency')) : null, [p + '_as_of']: m && str(p + '_as_of') ? str(p + '_as_of') + '-01' : null,
            }, p, lang, m ? undefined : 'count');
            return (
              <div key={p} className="fig-row">
                <div className="stack" style={{ gap: 4 }}>
                  <span className="name">{label}</span>
                  <span className="prev">{L.showsAs}: {pv.txt}{pv.month ? ' · ' + pv.month : ''}</span>
                </div>
                <Field label={L.min}><input className="input" inputMode="decimal" {...input(p + '_min')} /></Field>
                <Field label={L.max}><input className="input" inputMode="decimal" {...input(p + '_max')} /></Field>
                <button className="toggle-btn" onClick={() => set(p + '_is_estimate', !D[p + '_is_estimate'])} aria-pressed={!!D[p + '_is_estimate']}>
                  <Check on={!!D[p + '_is_estimate']} size="sm" />{L.estimate}
                </button>
                {m && <Field label={L.currency}><Options value={str(p + '_currency')} options={CURRENCIES} onChange={(v) => set(p + '_currency', v)} /></Field>}
                {m && <Field label={L.asOf}><input className="input" type="month" {...input(p + '_as_of')} /></Field>}
              </div>
            );
          })}
        </div>
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          <Field label={L.figNote}><input className="input" {...input('figures_note')} /></Field>
          <Field label={L.figSource}><input className="input" {...input('figures_source_url')} /></Field>
          <Field label={L.investors}><textarea className="textarea mono" style={{ fontFamily: 'var(--mono)' }} rows={2} {...input('investors')} /></Field>
          <Field label={L.competitors}><textarea className="textarea mono" style={{ fontFamily: 'var(--mono)' }} rows={2} {...input('concurrents')} /></Field>
        </div>
      </section>

      <section className="panel private">
        <span className="panel-title">{L.privateL} · {L.adminOnly}</span>
        <Field label={L.notes}><textarea className="textarea" style={{ fontSize: 14 }} rows={3} {...input('note')} /></Field>
        <div className="row-c" style={{ alignItems: 'flex-end', gap: 18 }}>
          <div className="stack" style={{ gap: 6 }}>
            <span className="label" style={{ letterSpacing: '.08em' }}>{L.etat}</span>
            <div className="row-c" style={{ gap: 6 }}>
              {ETATS.map((x) => {
                const list = D.etat as string[], on = list.includes(x);
                return <button key={x} className={'etat-btn' + (on ? ' on' : '')} aria-pressed={on} onClick={() => set('etat', on ? list.filter((y) => y !== x) : [...list, x])}>{x}</button>;
              })}
            </div>
          </div>
          <button className="toggle-btn" onClick={() => set('a_creuser', !D.a_creuser)} aria-pressed={!!D.a_creuser}>
            <Check on={!!D.a_creuser} size="sm" warn />{L.toDig}
          </button>
          <Field label={L.lastCheck}><input className="input" type="date" style={{ fontSize: 12, padding: '7px 9px' }} {...input('date_derniere_verif')} /></Field>
        </div>
      </section>

      {company && (
        <section className="stack" style={{ gap: 12 }}>
          <h2 style={{ font: '600 22px var(--sans)' }}>{L.approvedRounds}</h2>
          <ErrorBox error={rounds.error} />
          {rounds.data && rounds.data.length === 0 && <div className="mono muted" style={{ fontSize: 13 }}>{L.noRounds}</div>}
          {rounds.data && rounds.data.length > 0 && (
            <div className="list-1px">
              {rounds.data.map((d) => (
                <div key={d.id} style={{ background: 'var(--bg)', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <div className="row">
                    <span className="mono muted" style={{ fontSize: 12 }}>{dateL(d.announced_on, lang)}</span>
                    <span className="mono" style={{ font: '600 12px var(--mono)', color: stageColor(d.round_type) }}>{d.round_type}</span>
                    <span className="mono" style={{ font: '600 16px var(--mono)' }}>{money(d.amount, d.currency, lang) || L.nd}</span>
                    {d.valuation_amount != null && <span className="d-val">{L.valuationAt} {money(d.valuation_amount, d.valuation_currency, lang)}</span>}
                    <span className="mono faint" style={{ marginLeft: 'auto', fontSize: 10 }}>{L.origin}: {d.origin}</span>
                  </div>
                  {d.summary && <div style={{ font: '400 13px/1.5 var(--sans)', color: 'var(--text-body)' }}>{d.summary}</div>}
                  {d.review_note && <div className="mono muted" style={{ fontSize: 12 }}>{L.noteL}: {d.review_note}</div>}
                  <Sources list={d.detection_sources} small />
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
