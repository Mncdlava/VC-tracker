import { Link, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { Footer } from './components/Footer.tsx';
import { Header } from './components/Header.tsx';
import { useLang } from './lib/i18n.tsx';
import { configError } from './lib/supabase.ts';
import Home from './pages/public/Home.tsx';
import Companies from './pages/public/Companies.tsx';
import Company from './pages/public/Company.tsx';
import Rounds from './pages/public/Rounds.tsx';
import About from './pages/public/About.tsx';
import AdminGate from './pages/admin/AdminGate.tsx';
import Queue from './pages/admin/Queue.tsx';
import Approve from './pages/admin/Approve.tsx';
import Rejected from './pages/admin/Rejected.tsx';
import NewCompany from './pages/admin/CompanyEditor.tsx';

export default function App() {
  if (configError) {
    return (
      <main className="center-page">
        <div className="error-box" style={{ maxWidth: 560 }}>{configError}</div>
      </main>
    );
  }
  return (
    <>
      <Header />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/companies" element={<Companies />} />
        <Route path="/companies/:id" element={<Company />} />
        <Route path="/companies/new" element={<AdminGate />}>
          <Route index element={<NewCompany />} />
        </Route>
        <Route path="/rounds" element={<Rounds />} />
        <Route path="/about" element={<About />} />
        <Route path="/admin" element={<AdminGate />}>
          {/* /admin is the sign-in address; once signed in, the site's home page. */}
          <Route index element={<Navigate to="/" replace />} />
          <Route path="queue" element={<Queue />} />
          <Route path="approve/:id" element={<Approve />} />
          <Route path="rejected" element={<Rejected />} />
          {/* Old addresses of the admin company pages */}
          <Route path="companies" element={<Navigate to="/companies" replace />} />
          <Route path="companies/:id" element={<OldCompanyAddress />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Footer />
    </>
  );
}

function OldCompanyAddress() {
  const { id = '' } = useParams();
  return <Navigate to={id === 'new' ? '/companies/new' : `/companies/${id}`} replace />;
}

function NotFound() {
  const { L } = useLang();
  return (
    <main className="center-page">
      <div className="stack" style={{ gap: 14, alignItems: 'center' }}>
        <div className="mono muted">{L.notFound}</div>
        <Link to="/" className="btn btn-outline">{L.backHome}</Link>
      </div>
    </main>
  );
}
