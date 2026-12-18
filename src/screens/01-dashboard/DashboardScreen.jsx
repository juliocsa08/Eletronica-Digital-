import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  DollarSign,
  Eye,
  FilePlus2,
  FolderOpen,
  Loader2,
  Search,
  Truck,
  Wrench,
} from 'lucide-react';
import { api } from '../../services/api';
import { OS_STATUS_LIST } from '../../utils/constants';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import StatusBadge from '../../components/StatusBadge';

export default function DashboardScreen({
  user,
  settings,
  onOpenOs,
  onFilterStatus,
  onNewOs,
  notify,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api
      .getDashboard()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => notify('error', err.message))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [notify]);

  if (loading) {
    return (
      <div className="loading-box">
        <Loader2 className="spin" size={22} />
        <span>Carregando indicadores do painel...</span>
      </div>
    );
  }

  const ind = data?.indicators || {};
  const statusCounts = data?.statusCounts || {};
  const recentOrders = data?.recentOrders || [];

  const cards = [
    {
      label: 'Total de OS Cadastradas',
      value: ind.total ?? 0,
      sub: 'Histórico geral no sistema',
      icon: ClipboardList,
      iconClass: 'kpi-icon-blue',
    },
    {
      label: 'OS Abertas',
      value: ind.abertas ?? 0,
      sub: 'Ativas na bancada / fila',
      icon: FolderOpen,
      iconClass: 'kpi-icon-orange',
    },
    {
      label: 'OS Em Andamento',
      value: ind.em_andamento ?? 0,
      sub: 'Análise, peças e manutenção',
      icon: Wrench,
      iconClass: 'kpi-icon-purple',
    },
    {
      label: 'Aguardando Aprovação',
      value: ind.aguardando_aprovacao ?? 0,
      sub: 'Orçamentos enviados ao cliente',
      icon: Clock,
      iconClass: 'kpi-icon-amber',
    },
    {
      label: 'OS Concluídas',
      value: ind.concluidas ?? 0,
      sub: 'Finalizadas / prontas p/ retirada',
      icon: CheckCircle2,
      iconClass: 'kpi-icon-cyan',
    },
    {
      label: 'OS Entregues',
      value: ind.entregues ?? 0,
      sub: 'Aparelhos devolvidos ao cliente',
      icon: Truck,
      iconClass: 'kpi-icon-green',
    },
    {
      label: 'Faturamento Total dos Serviços',
      value: formatCurrency(ind.faturamento_total),
      sub: `Recebido: ${formatCurrency(ind.total_recebido)}`,
      icon: DollarSign,
      iconClass: 'kpi-icon-glass',
      highlight: true,
    },
  ];

  return (
    <div>
      <section className="dashboard-brand-banner">
        <div className="dashboard-brand-left">
          <img
            src={settings?.logo_data_url || '/logo-service.jpg'}
            alt={settings?.company_name || 'Eletrônica Digital'}
            className="dashboard-brand-logo"
          />
          <div>
            <span className="dashboard-brand-kicker">Painel Operacional • Tempo Real</span>
            <div className="dashboard-brand-title">
              {settings?.company_name || 'Eletrônica Digital'}
            </div>
            <div className="dashboard-brand-meta">
              {settings?.company_phone ? `${settings.company_phone} • ` : ''}
              {settings?.company_document ? `CNPJ/CPF: ${settings.company_document}` : 'Gestão de Assistência Técnica'}
            </div>
          </div>
        </div>

        <div className="dashboard-brand-actions">
          {user?.permissions?.can_create_os && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onNewOs}>
              <FilePlus2 size={15} />
              <span>Nova Ordem de Serviço</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onFilterStatus('Todos')}
          >
            <Search size={15} />
            <span>Procurar OS</span>
          </button>
        </div>
      </section>

      <section className="kpi-grid">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className={`kpi-card ${card.highlight ? 'kpi-highlight' : ''}`}
            >
              <div>
                <div className="kpi-label">{card.label}</div>
                <div className="kpi-value">{card.value}</div>
                <div className="kpi-sub">{card.sub}</div>
              </div>
              <div className={`kpi-icon ${card.iconClass}`}>
                <Icon size={20} />
              </div>
            </div>
          );
        })}
      </section>

      <div className="dashboard-split">
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <ClipboardList size={18} />
              <span>Últimas Ordens de Serviço Cadastradas</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onFilterStatus('Todos')}
            >
              Ver todas
            </button>
          </div>

          {recentOrders.length === 0 ? (
            <div className="empty-state">
              <p>Nenhuma Ordem de Serviço cadastrada ainda.</p>
            </div>
          ) : (
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Nº OS</th>
                    <th>Cliente</th>
                    <th>Aparelho</th>
                    <th>Entrada</th>
                    <th>Valor</th>
                    <th>Status</th>
                    <th className="text-right">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((os) => (
                    <tr key={os.id}>
                      <td>
                        <button
                          type="button"
                          className="os-code-link"
                          onClick={() => onOpenOs(os.id)}
                        >
                          {os.os_number}
                        </button>
                      </td>
                      <td>
                        <div className="fw-600">{os.customer_name}</div>
                        <div className="text-muted" style={{ fontSize: 12 }}>
                          {os.customer_phone}
                        </div>
                      </td>
                      <td>
                        <div>
                          {os.device_brand} {os.device_model}
                        </div>
                        <div className="text-muted" style={{ fontSize: 12, textTransform: 'capitalize' }}>
                          {os.device_type}
                        </div>
                      </td>
                      <td>{formatDateTime(os.entry_date)}</td>
                      <td className="fw-600">{formatCurrency(os.total_value)}</td>
                      <td>
                        <StatusBadge status={os.status} />
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onOpenOs(os.id)}
                        >
                          <Eye size={15} />
                          <span>Abrir</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <Wrench size={18} />
              <span>Distribuição por Status</span>
            </div>
          </div>
          <div className="card-body">
            <div className="status-summary-list">
              {OS_STATUS_LIST.map((st) => {
                const count = statusCounts[st.value] || 0;
                const total = Math.max(1, ind.total || 0);
                const pct = Math.round((count / total) * 100);
                return (
                  <div
                    key={st.value}
                    className="status-summary-row"
                    onClick={() => onFilterStatus(st.value)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && onFilterStatus(st.value)}
                  >
                    <div className="status-summary-top">
                      <StatusBadge status={st.value} />
                      <span className="status-count-pill">{count}</span>
                    </div>
                    <div className="status-mini-track">
                      <div
                        className="status-mini-fill"
                        style={{ width: `${pct}%`, background: st.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
