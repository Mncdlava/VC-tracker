import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLang } from '../../lib/i18n.tsx';
import { dateL, fig, norm, stageColor } from '../../lib/format.ts';
import { ErrorBox, Skeletons } from '../../components/bits.tsx';
import { hqOf } from '../public/shared.tsx';
import { useAdminCompanies } from './Approve.tsx';

export default function AdminCompanies() {
  const { L, lang } = useLang();
  const navigate = useNavigate();
  const companies = useAdminCompanies();
  const [search, setSearch] = useState('');
  const q = norm(search);
  const rows = (companies.data ?? []).filter((c) => !q || [c.name, ...(c.aliases || [])].some((n) => norm(n).includes(q)));

  return (
    <main className="page">
      <div className="wrap w-1280">
        <div className="row" style={{ gap: 16 }}>
          <h1 className="page-title">{L.acTitle}</h1>
          <span className="mono muted" style={{ fontSize: 13 }}>{rows.length} · {L.acSub}</span>
          <Link to="/admin/companies/new" className="btn btn-primary" style={{ marginLeft: 'auto' }}>+ {L.addCompany}</Link>
        </div>
        <input className="search" style={{ width: '100%', maxWidth: 420, margin: '22px 0 16px' }} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L.searchCo} aria-label={L.searchCo} />
        <ErrorBox error={companies.error} />
        {companies.isLoading && <Skeletons n={4} height={40} />}
        {rows.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{L.name}</th><th>{L.stage}</th><th>{L.sector}</th><th>{L.hq}</th><th>{L.val}</th><th>{L.funding}</th>
                  <th className="private">{L.etat}</th><th className="private">{L.aCreuser}</th><th className="private">{L.lastCheck}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} onClick={() => navigate(`/admin/companies/${c.id}`)} tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/admin/companies/${c.id}`); }}>
                    <td className="name">{c.name}</td>
                    <td style={{ color: stageColor(c.stade) }}>{c.stade || '—'}</td>
                    <td className="wrap-ok">{c.secteur || '—'}</td>
                    <td className="muted">{hqOf(c)}</td>
                    <td>{fig(c, 'valuation', lang).txt}</td>
                    <td>{fig(c, 'funding_total', lang).txt}</td>
                    <td style={{ color: 'var(--warn)' }}>{c.etat?.join(', ') || '—'}</td>
                    <td style={{ color: 'var(--err)', textAlign: 'center' }}>{c.a_creuser ? '●' : ''}</td>
                    <td className="muted">{dateL(c.date_derniere_verif, lang) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {companies.data && rows.length === 0 && <div className="empty-box">{L.empty}</div>}
      </div>
    </main>
  );
}
