import { Link, useLocation } from 'react-router-dom';
import { useLang } from '../lib/i18n.tsx';
import { groupId, groupKey, groupTitle, parseGroupId, savedGroupBy } from '../lib/group.ts';
import type { PublicCompany } from '../lib/types.ts';

/**
 * Companies › group › company. The group is the one the company was opened
 * from, or (opened by search or by address) the one it belongs to in the
 * grouping used last. Clicking it reopens that group's list.
 * company = null: the "new company" form.
 */
export function CompanyPath({ company }: { company: PublicCompany | null }) {
  const { L, lang } = useLang();
  const state = useLocation().state as { from?: string } | null;
  const by = savedGroupBy();
  const group = parseGroupId(state?.from) ?? (company ? { by, key: groupKey(company, by) } : null);
  return (
    <nav className="crumbs" aria-label={L.path}>
      <Link to="/companies">{L.companies}</Link>
      {company && group && (
        <>
          <span aria-hidden="true">›</span>
          <Link to={`/companies?open=${encodeURIComponent(groupId(group.by, group.key))}`}>{groupTitle(group.by, group.key, lang)}</Link>
        </>
      )}
      <span aria-hidden="true">›</span>
      <span aria-current="page">{company ? company.name : L.newCompanyTitle}</span>
    </nav>
  );
}
