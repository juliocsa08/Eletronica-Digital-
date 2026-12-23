import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './services/api';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import ToastContainer from './components/ToastContainer';

// Telas organizadas em ordem de tela
import LoginScreen from './screens/00-login/LoginScreen';
import DashboardScreen from './screens/01-dashboard/DashboardScreen';
import NovaOsScreen from './screens/02-nova-os/NovaOsScreen';
import ProcurarOsScreen from './screens/03-procurar-os/ProcurarOsScreen';
import DetalhesOsScreen from './screens/04-detalhes-os/DetalhesOsScreen';
import ClientesScreen from './screens/05-clientes/ClientesScreen';
import FinanceiroScreen from './screens/06-financeiro/FinanceiroScreen';
import ConfiguracoesScreen from './screens/07-configuracoes/ConfiguracoesScreen';
import AcompanhamentoOsScreen from './screens/08-acompanhamento/AcompanhamentoOsScreen';

function getTrackingTokenFromUrl() {
  if (typeof window === 'undefined') return '';
  const match = window.location.pathname.match(/^\/acompanhar\/([a-f0-9]+)\/?$/i);
  if (match) return match[1];
  const qs = new URLSearchParams(window.location.search).get('acompanhar');
  return qs ? qs.trim() : '';
}

export default function App() {
  const trackingToken = getTrackingTokenFromUrl();
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [settings, setSettings] = useState(null);

  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedOsId, setSelectedOsId] = useState(null);
  const [openInEditMode, setOpenInEditMode] = useState(false);
  const [searchStatusFilter, setSearchStatusFilter] = useState('Todos');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((type, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const s = await api.getSettings();
      setSettings(s);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (trackingToken) {
      setAuthChecking(false);
      return;
    }
    const token = getStoredToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    api
      .me()
      .then((res) => {
        setUser(res.user);
        loadSettings();
      })
      .catch(() => {
        setStoredToken('');
      })
      .finally(() => {
        setAuthChecking(false);
      });
  }, [loadSettings, trackingToken]);

  const handleLoginSuccess = (token, loggedUser) => {
    setStoredToken(token);
    setUser(loggedUser);
    setActiveTab('dashboard');
    loadSettings();
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setStoredToken('');
    setUser(null);
    setSelectedOsId(null);
    setActiveTab('dashboard');
    notify('info', 'Sessão encerrada com segurança.');
  };

  const handleOpenOs = (orderId, editMode = false) => {
    setSelectedOsId(orderId);
    setOpenInEditMode(editMode);
    setActiveTab('detalhes-os');
  };

  const handleFilterStatus = (status) => {
    setSearchStatusFilter(status || 'Todos');
    setActiveTab('procurar-os');
  };

  if (trackingToken) {
    return <AcompanhamentoOsScreen token={trackingToken} />;
  }

  if (authChecking) {
    return (
      <div className="loading-box" style={{ minHeight: '100vh' }}>
        <Loader2 className="spin" size={26} />
        <span>Verificando sessão...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <ToastContainer toasts={toasts} onRemove={removeToast} />
        <LoginScreen onLoginSuccess={handleLoginSuccess} notify={notify} />
      </>
    );
  }

  return (
    <div className="app-shell">
      <ToastContainer toasts={toasts} onRemove={removeToast} />

      <Sidebar
        activeTab={activeTab}
        onNavigate={(tab) => {
          if (tab === 'procurar-os') setSearchStatusFilter('Todos');
          setActiveTab(tab);
        }}
        user={user}
        settings={settings}
        onLogout={handleLogout}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="main-area">
        <Header
          activeTab={activeTab}
          user={user}
          onOpenMobile={() => setMobileMenuOpen(true)}
          onNewOs={() => setActiveTab('nova-os')}
        />

        <main className="page-content">
          {activeTab === 'dashboard' && (
            <DashboardScreen
              user={user}
              settings={settings}
              onOpenOs={handleOpenOs}
              onFilterStatus={handleFilterStatus}
              onNewOs={() => setActiveTab('nova-os')}
              notify={notify}
            />
          )}

          {activeTab === 'nova-os' && (
            <NovaOsScreen
              user={user}
              notify={notify}
              onCreated={(id) => handleOpenOs(id, false)}
            />
          )}

          {activeTab === 'procurar-os' && (
            <ProcurarOsScreen
              user={user}
              settings={settings}
              initialStatusFilter={searchStatusFilter}
              onOpenOs={handleOpenOs}
              notify={notify}
            />
          )}

          {activeTab === 'detalhes-os' && selectedOsId && (
            <DetalhesOsScreen
              orderId={selectedOsId}
              initialEditing={openInEditMode}
              user={user}
              settings={settings}
              onBack={() => setActiveTab('procurar-os')}
              notify={notify}
            />
          )}

          {activeTab === 'clientes' && (
            <ClientesScreen
              user={user}
              onOpenOs={(id) => handleOpenOs(id, false)}
              notify={notify}
            />
          )}

          {activeTab === 'financeiro' && (
            <FinanceiroScreen
              onOpenOs={(id) => handleOpenOs(id, false)}
              notify={notify}
            />
          )}

          {activeTab === 'configuracoes' && (
            <ConfiguracoesScreen
              user={user}
              settings={settings}
              onSettingsUpdated={(updated) => setSettings(updated)}
              notify={notify}
            />
          )}
        </main>
      </div>
    </div>
  );
}
