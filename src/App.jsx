import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { isConfigured } from './lib/supabase';
import { AuthProvider, DataProvider, ToastProvider, useAuth } from './lib/store';
import Layout from './components/Layout';
import { Loading } from './components/ui';
import Login from './pages/Login';
import Signup from './pages/Signup';
import Reset from './pages/Reset';
import Ledger from './pages/Ledger';
import Fixed from './pages/Fixed';
import Dashboard from './pages/Dashboard';
import Settings from './pages/Settings';

function Routed() {
  const { session, recovery } = useAuth();
  if (session === undefined) return <Loading text="tj-debug boot" />;

  if (recovery) {
    return (
      <Routes>
        <Route path="*" element={<Reset />} />
      </Routes>
    );
  }

  if (!session) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/reset" element={<Reset />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <DataProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Ledger />} />
          <Route path="fixed" element={<Fixed />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="settings" element={<Settings />} />
        </Route>
        <Route path="/reset" element={<Reset />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </DataProvider>
  );
}

function NotConfigured() {
  return (
    <div className="auth">
      <div className="auth-mid mono" style={{ gap: 12, fontSize: 13, lineHeight: 1.8 }}>
        <div className="c-orange">[fail] Supabase 환경변수가 없습니다</div>
        <div className="c-2">프로젝트 루트에 <span className="c-fg">.env</span> 파일을 만들고 아래 값을 채운 뒤 dev 서버를 다시 시작하세요.</div>
        <pre className="term" style={{ padding: 12, margin: 0, whiteSpace: 'pre-wrap', color: 'var(--fg)' }}>
VITE_SUPABASE_URL=https://xxxx.supabase.co{'\n'}VITE_SUPABASE_ANON_KEY=eyJ...
        </pre>
      </div>
    </div>
  );
}

export default function App() {
  if (!isConfigured) return <NotConfigured />;
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routed />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
