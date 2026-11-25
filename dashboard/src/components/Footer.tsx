import { Link } from 'react-router-dom';
import { useLang } from '../lib/i18n.tsx';
import { useAuth } from '../lib/auth.tsx';

/** Bottom of every page: info link, the signed-in account, language. */
export function Footer() {
  const { L, lang, toggleLang } = useLang();
  const { session, signOut } = useAuth();
  return (
    <footer className="footer">
      <span>NumDeal (2026)</span>
      <Link to="/about">{L.about}</Link>
      <span className="footer-part">
        {session && (
          <>
            <span>{session.user.email}</span>
            <button className="btn-small" onClick={() => signOut()}>{L.logout}</button>
          </>
        )}
        <button className="btn-small lang" onClick={toggleLang} aria-label={lang === 'en' ? 'Passer en français' : 'Switch to English'}>
          {lang === 'en' ? 'FR' : 'EN'}
        </button>
      </span>
    </footer>
  );
}
