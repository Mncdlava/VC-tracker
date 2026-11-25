import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLang } from '../../lib/i18n.tsx';
import { blankToNull, fig, money, norm, prettyDbFigure, roundToStage, splitList, toNumberOrNull } from '../../lib/format.ts';
import {
  CURRENCIES, MARKETS, MODELS, ROUNDS, STAGES, STATUSES,
  type ApplyField, type Company, type DetectionWithSources, type Suggestion,
} from '../../lib/types.ts';
import { approveDetection, fetchCompanies, fetchDetection, fetchSuggestions, updateDetection, type DetectionPatch } from '../../lib/api.ts';
import { Check, ErrorBox, Field, Flag, Skeletons, Sources } from '../../components/bits.tsx';
import { useToast } from '../../components/Toast.tsx';
import { DetectionFigures, DetectionMeta } from '../../components/RoundBits.tsx';
import { DetectionFlag, DetectionTitle, detectionCountry, useRefreshAfterReview } from './DetectionBits.tsx';
import { hqOf } from '../public/shared.tsx';
import { COUNTRY_NAMES, countryCode, storedCountryName } from '../../lib/geo.ts';
import { compactName, sameNameCompany } from '../../lib/match.ts';

/** Every company with its private columns. Only for the signed-in admin: pass false to skip the request. */
export const useAdminCompanies = (enabled = true) => useQuery({ queryKey: ['admin', 'companies'], queryFn: fetchCompanies, enabled });

export default function Approve() {
  const { id = '' } = useParams();
  const { L } = useLang();
  const detection = useQuery({ queryKey: ['detection', id], queryFn: () => fetchDetection(id) });
  const companies = useAdminCompanies();
  const d = detection.data;

  return (
    <main className="page">
      <div className="wrap w-980 stack" style={{ paddingTop: 36, paddingBottom: 80, gap: 26 }}>
        <Link to="/admin/queue" className="btn-ghost back">← {L.backQueue}</Link>
        <ErrorBox error={detection.error || companies.error} />
        {detection.isLoading && <Skeletons n={2} height={160} />}
        {detection.data === null && <div className="empty-box">{L.notFound}</div>}
        {d && d.status !== STATUSES.pending && <div className="empty-box">{L.alreadyReviewed} ({d.status})</div>}
        {d && d.status === STATUSES.pending && !companies.isLoading && <ApproveFlow key={d.id} d={d} companies={companies.data ?? []} />}
      </div>
    </main>
  );
}

type Mode = 'existing' | 'new' | null;
const NEW_CO_FIELDS = ['name', 'secteur', 'stade', 'modele_de_revenue', 'marche_cible', 'hq_city', 'hq_country', 'website'] as const;
type NewCo = Record<(typeof NEW_CO_FIELDS)[number], string>;
const sugKey = (r: Suggestion) => r.field + ':' + r.suggested_value;

function ApproveFlow({ d, companies }: { d: DetectionWithSources; companies: Company[] }) {
  const { L, lang } = useLang();
  const navigate = useNavigate();
  const toast = useToast();
  const refresh = useRefreshAfterReview();
  const qc = useQueryClient();

  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  // Step 1: corrections
  const [editing, setEditing] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  // Step 2: company choice
  // Not linked, but a company you follow has the same name written differently
  // ("Black Forest Labs" / "BlackForestLabs"): choose it to begin with.
  const [same] = useState(() => (d.company_id ? null : sameNameCompany(d.company_name, companies)));
  const [mode, setMode] = useState<Mode>(d.company_id || same ? 'existing' : null);
  const [companyId, setCompanyId] = useState<string | null>(d.company_id ?? same?.id ?? null);
  const [changing, setChanging] = useState(false);
  const [search, setSearch] = useState('');
  const [newCo, setNewCo] = useState<NewCo>({
    name: d.company_name ?? '', secteur: d.sector_detected ?? '', stade: roundToStage(d.round_type) ?? '',
    modele_de_revenue: '', marche_cible: '', hq_city: '', hq_country: storedCountryName(detectionCountry(d).code ?? ''), website: '',
  });
  // Step 3: ticks
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [invTicks, setInvTicks] = useState<Record<string, boolean>>({});
  const [useVal, setUseVal] = useState(d.valuation_amount != null);
  const [setTotal, setSetTotal] = useState(false);
  // Step 4
  const [note, setNote] = useState('');

  const chosen = companyId ? companies.find((c) => c.id === companyId) ?? null : null;
  const chosenName = chosen?.name ?? (companyId === d.company_id ? d.companies?.name : undefined);
  const isExisting = mode === 'existing' && !!companyId;
  const isNew = mode === 'new';

  // Suggestions come from the database. Re-asked whenever the company or the detection changes.
  const suggestions = useQuery({
    queryKey: ['suggestions', d.id, companyId, d.updated_at],
    queryFn: () => fetchSuggestions(d.id, companyId as string),
    enabled: isExisting,
  });
  const sug = isExisting ? suggestions.data ?? [] : [];
  const ticked = (r: Suggestion) => ticks[sugKey(r)] ?? r.ticked_by_default;
  const invOn = (i: string) => invTicks[i] ?? true;
  const shown = (r: Suggestion) => (r.field === 'valuation' || r.field === 'funding_total' ? prettyDbFigure(r.suggested_value, lang) : r.suggested_value);
  const shownCur = (r: Suggestion) => (r.field === 'valuation' || r.field === 'funding_total' ? prettyDbFigure(r.current_value, lang) : r.current_value) || '—';
  const fieldLabel = (f: Suggestion['field']) => ({ investor: L.f_investor, stade: L.f_stade, valuation: L.f_valuation, funding_total: L.f_funding_total, secteur: L.f_secteur })[f];

  const results = useMemo(() => {
    const q = norm(search), k = compactName(search);
    return companies
      .filter((c) => !q || [c.name, ...(c.aliases || [])].some((n) => norm(n).includes(q) || (!!k && compactName(n).includes(k))))
      .slice(0, 8);
  }, [companies, search]);

  const pickCompany = (id: string) => { setCompanyId(id); setMode('existing'); setChanging(false); setTicks({}); setError(null); };

  const step2ok = (mode === 'existing' && !!companyId) || (mode === 'new' && !!newCo.name.trim());
  const next = () => {
    if (editing) { setError(L.saveOrCancel); return; }
    if (step === 2 && !step2ok) { setError(L.chooseFirst); return; }
    setError(null);
    setStep(step + 1);
  };

  const approve = useMutation({
    mutationFn: () => {
      let apply: ApplyField[] = [];
      let investors: string[] = [];
      if (isNew) {
        if (useVal && d.valuation_amount != null) apply.push('valuation');
        if (setTotal) apply.push('funding_total');
        investors = d.investors.filter(invOn);
      } else {
        for (const r of sug) {
          if (!ticked(r)) continue;
          if (r.field === 'investor') investors.push(r.suggested_value);
          else if (!apply.includes(r.field)) apply.push(r.field);
        }
      }
      apply = [...new Set(apply)];
      return approveDetection({
        p_detection_id: d.id,
        p_company_id: isNew ? null : companyId,
        p_new_company: isNew ? Object.fromEntries(NEW_CO_FIELDS.map((k) => [k, blankToNull(newCo[k])])) : null,
        p_apply: apply,
        p_investors_to_add: investors,
        p_review_note: blankToNull(note),
      });
    },
    onSuccess: async () => {
      toast(`${L.approved} · ${isNew ? newCo.name.trim() : chosenName ?? ''}`);
      await refresh();
      navigate('/admin/queue');
    },
  });

  const recap: string[] = [];
  if (isNew) {
    const inv = d.investors.filter(invOn);
    if (inv.length) recap.push(`${L.investors}: ${inv.join(', ')}`);
    if (useVal && d.valuation_amount != null) recap.push(`${L.f_valuation}: ${money(d.valuation_amount, d.valuation_currency, lang)}`);
    if (setTotal) recap.push(`${L.f_funding_total}: ${money(d.amount, d.currency, lang) || L.nd}`);
  } else {
    sug.filter(ticked).forEach((r) => recap.push(`${fieldLabel(r.field)}: ${shown(r)}`));
  }

  const steps = [L.step1, L.step2, L.step3, L.step4];

  return (
    <>
      <div>
        <div className="kicker">{L.approveTitle}</div>
        <h1 style={{ margin: '8px 0 0', font: '600 36px var(--sans)', letterSpacing: '-.025em' }}><DetectionFlag d={d} /> {d.company_name}</h1>
      </div>

      <div className="stepper">
        {steps.map((label, i) => {
          const n = i + 1, current = step === n, done = step > n;
          return (
            <button key={n} className={'step' + (current ? ' current' : done ? ' done' : '')} disabled={!done}
              onClick={() => { if (done) { setStep(n); setError(null); } }} aria-current={current ? 'step' : undefined}>
              <span className="num">{done ? '✓' : n}</span><span>{label}</span>
            </button>
          );
        })}
      </div>

      {step === 1 && (
        <section className="stack" style={{ gap: 16 }}>
          {editing
            ? <EditDetection d={d} onDone={(patch) => {
                setEditing(false);
                if (patch) {
                  setUseVal(patch.valuation_amount != null);
                  // Carry the corrections into the "Create a new company" form,
                  // which was pre-filled before they were made.
                  setNewCo((c) => ({
                    ...c,
                    name: patch.company_name ?? '',
                    secteur: patch.sector_detected ?? '',
                    stade: roundToStage(patch.round_type) ?? '',
                    hq_country: patch.country_detected ?? c.hq_country,
                  }));
                  qc.invalidateQueries({ queryKey: ['detection', d.id] });
                  qc.invalidateQueries({ queryKey: ['queue'] });
                  toast(L.saved);
                }
              }} />
            : (
              <div className="card stack" style={{ padding: 22, gap: 12 }}>
                <div className="row-c">
                  <DetectionTitle d={d} />
                  <button className="btn btn-outline" style={{ marginLeft: 'auto', fontSize: 11, padding: '7px 12px' }} onClick={() => { setEditing(true); setError(null); }}>✎ {L.editFields}</button>
                </div>
                <DetectionFigures d={d} big />
                {d.summary && <div className="d-summary">{d.summary}</div>}
                <DetectionMeta d={d} />
                <div className="dashed-top"><Sources list={d.detection_sources} /></div>
              </div>
            )}
          <div className="ai-box">
            <button className="ai-toggle" onClick={() => setAiOpen(!aiOpen)} aria-expanded={aiOpen}>
              <span className="accent">{aiOpen ? '▾' : '▸'}</span>{L.aiSaid}<span className="ro">{L.readOnly}</span>
            </button>
            {aiOpen && <pre className="ai-json">{d.ai_extraction == null ? '—' : JSON.stringify(d.ai_extraction, null, 2)}</pre>}
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="stack" style={{ gap: 16 }}>
          {mode === 'existing' && companyId && !changing ? (
            <div className="chosen">
              <div className="stack" style={{ gap: 6, minWidth: 0 }}>
                <span className="label accent">{L.linkedTo}</span>
                <span style={{ font: '600 20px var(--sans)' }}><Flag code={countryCode(chosen?.hq_country)} /> {chosenName}</span>
                {same && same.id === companyId && <span className="mono" style={{ fontSize: 12, color: 'var(--warn)' }}>{L.sameName}</span>}
                {chosen && <span className="mono muted" style={{ fontSize: 12 }}>{chosen.stade || '—'} · {hqOf(chosen)} · {L.val} {fig(chosen, 'valuation', lang).txt}</span>}
              </div>
              <button className="btn btn-outline" style={{ marginLeft: 'auto', fontSize: 11, padding: '8px 12px' }} onClick={() => { setChanging(true); setMode('existing'); }}>{L.change}</button>
            </div>
          ) : (
            <>
              <div className="row-c" style={{ gap: 12 }}>
                <button className={'tile' + (mode === 'existing' ? ' on' : '')} onClick={() => { setMode('existing'); setError(null); }}>
                  <span className="dot">{mode === 'existing' ? '●' : '○'}</span>{L.linkExisting}
                </button>
                <button className={'tile' + (mode === 'new' ? ' on' : '')} onClick={() => { setMode('new'); setError(null); }}>
                  <span className="dot">{mode === 'new' ? '●' : '○'}</span>{L.createNew}
                </button>
              </div>
              {mode === 'existing' && (
                <div className="card">
                  <input className="input" style={{ border: 'none', borderBottom: '1px solid var(--border)', padding: '12px 14px' }}
                    value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L.searchCo} aria-label={L.searchCo} autoFocus />
                  {results.map((c) => (
                    <button key={c.id} className={'co-result' + (c.id === companyId ? ' on' : '')} onClick={() => pickCompany(c.id)}>
                      <span>{c.id === companyId ? '●' : '○'}</span>
                      <Flag code={countryCode(c.hq_country)} slot />
                      <span className="n">{c.name}</span>
                      <span className="m">{[c.stade, hqOf(c)].filter(Boolean).join(' · ')}</span>
                      <span className="a">{c.aliases?.length ? 'aka ' + c.aliases.join(', ') : ''}</span>
                    </button>
                  ))}
                </div>
              )}
              {mode === 'new' && (
                <div className="card form-grid" style={{ padding: 22 }}>
                  <Field label={L.name} full><input className="input" style={{ fontSize: 14 }} value={newCo.name} onChange={(e) => setNewCo({ ...newCo, name: e.target.value })} /></Field>
                  <Field label={L.sector}><input className="input" value={newCo.secteur} onChange={(e) => setNewCo({ ...newCo, secteur: e.target.value })} /></Field>
                  <Field label={L.stage}><Options value={newCo.stade} options={STAGES} onChange={(v) => setNewCo({ ...newCo, stade: v })} /></Field>
                  <Field label={L.revenueModel}><Options value={newCo.modele_de_revenue} options={MODELS} onChange={(v) => setNewCo({ ...newCo, modele_de_revenue: v })} /></Field>
                  <Field label={L.targetMarket}><Options value={newCo.marche_cible} options={MARKETS} onChange={(v) => setNewCo({ ...newCo, marche_cible: v })} /></Field>
                  <Field label={L.city}><input className="input" value={newCo.hq_city} onChange={(e) => setNewCo({ ...newCo, hq_city: e.target.value })} /></Field>
                  <Field label={L.countryL}><input className="input" list="country-names" value={newCo.hq_country} onChange={(e) => setNewCo({ ...newCo, hq_country: e.target.value })} /></Field>
                  <datalist id="country-names">{COUNTRY_NAMES.map((n) => <option key={n} value={n} />)}</datalist>
                  <Field label={L.website}><input className="input" value={newCo.website} placeholder="https://" onChange={(e) => setNewCo({ ...newCo, website: e.target.value })} /></Field>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {step === 3 && (
        <section className="stack" style={{ gap: 12 }}>
          {isExisting && (
            <>
              <ErrorBox error={suggestions.error} />
              {suggestions.isLoading && <Skeletons n={2} height={56} />}
              {sug.length > 0 && (
                <div className="list-1px">
                  {sug.map((r) => (
                    <button key={sugKey(r)} className="sug-row" onClick={() => setTicks({ ...ticks, [sugKey(r)]: !ticked(r) })} aria-pressed={ticked(r)}>
                      <Check on={ticked(r)} />
                      <span className="f">{fieldLabel(r.field)}</span>
                      <div style={{ minWidth: 0 }}>
                        <div className="cs"><span className="cur">{shownCur(r)}</span> <span className="arrow">→</span> {shown(r)}</div>
                        <div className="why">{r.reason}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
              {suggestions.isSuccess && sug.length === 0 && <div className="empty-box" style={{ padding: 28 }}>{L.noSuggestions}</div>}
            </>
          )}
          {isNew && (
            <div className="list-1px">
              {d.investors.length > 0 && (
                <div style={{ background: 'var(--surface)', padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <span style={{ font: '600 11px var(--mono)', textTransform: 'uppercase', letterSpacing: '.06em' }}>{L.newInvestors}</span>
                  <div className="chips" style={{ gap: 8 }}>
                    {d.investors.map((i) => (
                      <button key={i} className="inv-chip" onClick={() => setInvTicks({ ...invTicks, [i]: !invOn(i) })} aria-pressed={invOn(i)}>
                        <Check on={invOn(i)} size="sm" />{i}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <button className="opt-row" disabled={d.valuation_amount == null} onClick={() => setUseVal(!useVal)} aria-pressed={useVal && d.valuation_amount != null}>
                <Check on={useVal && d.valuation_amount != null} />
                <span>{L.useValuation}</span>
                <span className="hint accent">{d.valuation_amount != null ? money(d.valuation_amount, d.valuation_currency, lang) : L.nd}</span>
              </button>
              <button className="opt-row" onClick={() => setSetTotal(!setTotal)} aria-pressed={setTotal}>
                <Check on={setTotal} />
                <span>{L.setTotal}</span>
                <span className="hint" style={{ color: 'var(--text-2)' }}>{money(d.amount, d.currency, lang) || L.nd}</span>
              </button>
            </div>
          )}
        </section>
      )}

      {step === 4 && (
        <section className="stack" style={{ gap: 16 }}>
          <div className="card stack" style={{ padding: '20px 22px', gap: 10 }}>
            <div className="row-c">
              <span className="badge-ok">{isNew ? L.newCompany : L.linkedTo}</span>
              <span style={{ font: '600 20px var(--sans)' }}>{isNew ? newCo.name.trim() || '—' : chosenName ?? '—'}</span>
            </div>
            {recap.length > 0 && (
              <div className="stack" style={{ gap: 5 }}>
                {recap.map((x) => <div key={x} className="mono" style={{ fontSize: 12, color: 'var(--text-body)' }}>✓ {x}</div>)}
              </div>
            )}
          </div>
          <Field label={L.noteL}>
            <textarea className="textarea" style={{ background: 'var(--surface)', fontSize: 14, padding: '10px 12px' }} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </section>
      )}

      <ErrorBox error={error || approve.error} />
      <div className="actions">
        {step > 1 && <button className="btn btn-outline" onClick={() => { setStep(step - 1); setError(null); }}>← {L.prev}</button>}
        <div style={{ flex: 1 }} />
        {step < 4 && <button className="btn btn-primary" style={{ padding: '12px 22px' }} onClick={next}>{L.next} →</button>}
        {step === 4 && (
          <button className="btn btn-primary btn-approve" disabled={approve.isPending} onClick={() => approve.mutate()}>
            {approve.isPending ? L.approving : `✓ ${L.approveBtn}`}
          </button>
        )}
      </div>
    </>
  );
}

/** A select with an empty "—" choice (saved as null) and the database's allowed values. */
export function Options({ value, options, onChange, includeBlank = true }: { value: string; options: readonly string[]; onChange: (v: string) => void; includeBlank?: boolean }) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      {includeBlank && <option value="">—</option>}
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

/** Step 1 "Correct fields": a normal update on funding_detections. Never touches status or ai_extraction. */
function EditDetection({ d, onDone }: { d: DetectionWithSources; onDone: (patch: DetectionPatch | null) => void }) {
  const { L } = useLang();
  const [f, setF] = useState({
    company_name: d.company_name ?? '', round_type: d.round_type ?? '', announced_on: d.announced_on ?? '',
    amount: d.amount?.toString() ?? '', currency: d.currency ?? '',
    valuation_amount: d.valuation_amount?.toString() ?? '', valuation_currency: d.valuation_currency ?? '',
    investors: d.investors.join(', '), sector_detected: d.sector_detected ?? '', summary: d.summary ?? '',
    country_detected: d.country_detected ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const hasCountry = 'country_detected' in d; // the column exists (supabase/changes/002)
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  const save = useMutation({
    mutationFn: async () => {
      const amount = toNumberOrNull(f.amount), valuation = toNumberOrNull(f.valuation_amount);
      if ([amount, valuation].some((n) => n != null && (Number.isNaN(n) || n < 0))) throw new Error(L.amountsNumbers);
      if (!f.company_name.trim()) throw new Error(L.nameRequired);
      const patch: DetectionPatch = {
        company_name: f.company_name.trim(),
        round_type: blankToNull(f.round_type),
        announced_on: blankToNull(f.announced_on),
        amount,
        currency: blankToNull(f.currency),
        valuation_amount: valuation,
        valuation_currency: valuation != null ? blankToNull(f.valuation_currency) : null,
        investors: splitList(f.investors),
        sector_detected: blankToNull(f.sector_detected),
        summary: blankToNull(f.summary),
      };
      if (hasCountry) patch.country_detected = blankToNull(f.country_detected);
      await updateDetection(d.id, patch);
      return patch;
    },
    onSuccess: (patch) => onDone(patch),
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });

  return (
    <div className="card form-grid" style={{ padding: 22, borderColor: 'var(--accent-dark)' }}>
      <Field label={L.companyName} full><input className="input" value={f.company_name} onChange={(e) => set('company_name')(e.target.value)} /></Field>
      <Field label={L.roundType}><Options value={f.round_type} options={ROUNDS} onChange={set('round_type')} /></Field>
      <Field label={L.date}><input className="input" type="date" value={f.announced_on} onChange={(e) => set('announced_on')(e.target.value)} /></Field>
      <Field label={L.amount}><input className="input" inputMode="decimal" value={f.amount} onChange={(e) => set('amount')(e.target.value)} /></Field>
      <Field label={L.currency}><Options value={f.currency} options={CURRENCIES} onChange={set('currency')} /></Field>
      <Field label={L.val}><input className="input" inputMode="decimal" value={f.valuation_amount} onChange={(e) => set('valuation_amount')(e.target.value)} /></Field>
      <Field label={L.currency}><Options value={f.valuation_currency} options={CURRENCIES} onChange={set('valuation_currency')} /></Field>
      <Field label={L.investors} full><input className="input" value={f.investors} onChange={(e) => set('investors')(e.target.value)} /></Field>
      <Field label={L.sector} full><input className="input" value={f.sector_detected} onChange={(e) => set('sector_detected')(e.target.value)} /></Field>
      {hasCountry && (
        <Field label={L.country} full>
          <input className="input" list="country-names-d" value={f.country_detected} onChange={(e) => set('country_detected')(e.target.value)} />
          <datalist id="country-names-d">{COUNTRY_NAMES.map((n) => <option key={n} value={n} />)}</datalist>
        </Field>
      )}
      <Field label={L.summary} full><textarea className="textarea" rows={3} value={f.summary} onChange={(e) => set('summary')(e.target.value)} /></Field>
      <ErrorBox error={error} style={{ gridColumn: '1 / -1', fontSize: 12, padding: '9px 12px' }} />
      <div className="row-c" style={{ gridColumn: '1 / -1' }}>
        <button className="btn btn-primary" style={{ padding: '10px 16px' }} disabled={save.isPending} onClick={() => { setError(null); save.mutate(); }}>{save.isPending ? L.saving : L.saveFields}</button>
        <button className="btn btn-outline" style={{ padding: '10px 16px', color: 'var(--muted)' }} onClick={() => onDone(null)}>{L.cancel}</button>
      </div>
    </div>
  );
}
