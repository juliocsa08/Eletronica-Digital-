import {
  DollarSign,
  FilePlus2,
  LayoutDashboard,
  LogOut,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import { getInitials } from '../utils/formatters';

export default function Sidebar({
  activeTab,
  onNavigate,
  user,
  settings,
  onLogout,
  mobileOpen,
  onCloseMobile,
}) {
  const perms = user?.permissions || {};

  const navItems = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      visible: perms.can_view_dashboard !== false,
    },
    {
      id: 'nova-os',
      label: 'Nova OS',
      icon: FilePlus2,
      visible: Boolean(perms.can_create_os),
    },
    {
      id: 'procurar-os',
      label: 'Procurar OS',
      icon: Search,
      visible: true,
    },
    {
      id: 'clientes',
      label: 'Clientes',
      icon: Users,
      visible: Boolean(perms.can_manage_customers),
    },
    {
      id: 'financeiro',
      label: 'Financeiro',
      icon: DollarSign,
      visible: Boolean(perms.can_view_financial),
    },
    {
      id: 'configuracoes',
      label: 'Configurações',
      icon: Settings,
      visible: Boolean(perms.can_manage_settings || perms.can_manage_users),
    },
  ].filter((item) => item.visible);

  const handleClick = (id) => {
    onNavigate(id);
    onCloseMobile();
  };

  return (
    <>
      <div
        className={`sidebar-backdrop ${mobileOpen ? 'open' : ''}`}
        onClick={onCloseMobile}
      />
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="sidebar-logo-box">
            <img
              src={settings?.logo_data_url || '/logo-service.jpg'}
              alt={settings?.company_name || 'Eletrônica Digital'}
            />
          </div>
          <div className="sidebar-brand-text">
            <div className="sidebar-brand-title">
              {settings?.company_name || 'Eletrônica Digital'}
            </div>
            <div className="sidebar-brand-sub">Assistência Técnica</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section-label">Menu Principal</div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activeTab === item.id ||
              (activeTab === 'detalhes-os' && item.id === 'procurar-os');

            return (
              <button
                key={item.id}
                type="button"
                className={`sidebar-item ${isActive ? 'active' : ''}`}
                onClick={() => handleClick(item.id)}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user-card">
            <div className="sidebar-avatar">{getInitials(user?.name)}</div>
            <div className="sidebar-user-info">
              <div className="sidebar-user-name">{user?.name}</div>
              <div className="sidebar-user-role">{user?.role_label}</div>
            </div>
          </div>
          <button type="button" className="sidebar-logout-btn" onClick={onLogout}>
            <LogOut size={15} />
            <span>Sair do Sistema</span>
          </button>
        </div>
      </aside>
    </>
  );
}
