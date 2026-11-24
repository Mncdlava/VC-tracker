import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Logo } from './bits.tsx';
import { useLang } from '../lib/i18n.tsx';
import { useAuth } from '../lib/auth.tsx';
import { fetchWaitingCount } from '../lib/api.ts';

/**
 * Fixed top bar. Hides when scrolling down more than 4px, shows again when
 * scrolling up more than 4px or near the top (< 80px). Changing page shows it.
 */
export function Header() {
  const { L, lang, toggleLang } = useLang();
  const { session, isAdmin, signOut } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const inAdmin = pathname.startsWith('/admin');
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || 0;
      setHidden((h) => (y < 80 ? false : y > lastY.current + 4 ? true : y < lastY.current - 4 ? false : h));
      lastY.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    lastY.current = 0;
    setHidden(false);
  }, [pathname]);

  const waiting = useQuery({ queryKey: ['waitingCount'], queryFn: fetchWaitingCount, enabled: inAdmin && isAdmin });

  const nav: { to: string; label: string; badge?: number; end?: boolean }[] = !inAdmin
    ? [{ to: '/', label: L.home, end: true }, { to: '/companies', label: L.companies }, { to: '/rounds', label: L.latest }]
    : isAdmin
      ? [
          { to: '/admin/queue', label: L.queue, badge: waiting.data },
          { to: '/admin/rejected', label: L.rejected },
          { to: '/admin/companies', label: L.adminCompanies },
        ]
      : [];

  // The approve flow belongs to the "Review queue" tab.
  const isActive = (to: string, active: boolean) => active || (to === '/admin/queue' && pathname.startsWith('/admin/approve'));

  return (
    <header className={'header' + (hidden ? ' hidden' : '')}>
      <button className="logo" onClick={() => navigate(inAdmin ? '/admin/queue' : '/')} aria-label="NumDeal">
        <Logo />
        <span>NumDeal</span>
      </button>
      <nav className="nav">
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive: a }) => (isActive(n.to, a) ? 'active' : '')}>
            <span>{n.label}</span>
            {!!n.badge && <span className="count">{n.badge}</span>}
          </NavLink>
        ))}
      </nav>
      <div className="header-right">
        {inAdmin && session && (
          <div className="row-c" style={{ gap: 8 }}>
            <span className="header-email">{session.user.email}</span>
            <button className="btn-small" onClick={() => signOut()}>{L.logout}</button>
          </div>
        )}
        <button className="btn-small lang" onClick={toggleLang} aria-label="Switch language">
          {lang === 'en' ? 'FR' : 'EN'}
        </button>
      </div>
    </header>
  );
}
