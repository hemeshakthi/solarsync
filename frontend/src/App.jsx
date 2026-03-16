import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import ProtectedRoute from './components/layout/ProtectedRoute';
import AppLayout from './components/layout/AppLayout';

import Login       from './pages/Login';
import Overview    from './pages/Overview';
import SolarPlant  from './pages/SolarPlant';
import Factories   from './pages/Factories';
import Storage     from './pages/Storage';
import Marketplace from './pages/Marketplace';
import Alerts      from './pages/Alerts';
import AuditLog    from './pages/AuditLog';
import Settings    from './pages/Settings';

export default function App() {
  const checkAuth = useAuthStore((s) => s.checkAuth);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  return (
    <BrowserRouter>
      <Routes>
        {/* Public */}
        <Route path="/login" element={<Login />} />

        {/* Protected — all pages live inside AppLayout */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="/overview" replace />} />
          <Route path="overview"    element={<Overview />} />
          <Route path="solar"       element={<SolarPlant />} />
          <Route path="factories"   element={<Factories />} />
          <Route path="storage"     element={<Storage />} />
          <Route path="marketplace" element={<Marketplace />} />
          <Route path="alerts"      element={<Alerts />} />
          <Route path="audit"       element={<AuditLog />} />
          <Route path="settings"    element={<Settings />} />
        </Route>

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
