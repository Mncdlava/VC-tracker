import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { Header } from './components/Header.tsx';
import { useLang } from './lib/i18n.tsx';
import { configError } from './lib/supabase.ts';
import Home from './pages/public/Home.tsx';
import Companies from './pages/public/Companies.tsx';
import Company from './pages/public/Company.tsx';
import Rounds from './pages/public/Rounds.tsx';
import AdminGate from './pages/admin/AdminGate.tsx';
import Queue from './pages/admin/Queue.tsx';
import Approve from './pages/admin/Approve.tsx';
import Rejected from './pages/admin/Rejected.tsx';
import AdminCompanies from './pages/admin/AdminCompanies.tsx';
import CompanyEditor from './pages/admin/CompanyEditor.tsx';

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
        <Route path="/rounds" element={<Rounds />} />
        <Route path="/admin" element={<AdminGate />}>
          <Route index element={<Navigate to="/admin/queue" replace />} />
          <Route path="queue" element={<Queue />} />
          <Route path="approve/:id" element={<Approve />} />
          <Route path="rejected" element={<Rejected />} />
          <Route path="companies" element={<AdminCompanies />} />
          <Route path="companies/:id" element={<CompanyEditor />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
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
