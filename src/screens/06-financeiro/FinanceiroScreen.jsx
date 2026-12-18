import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Loader2,
  Wallet,
} from 'lucide-react';
import { api } from '../../services/api';
import { PAYMENT_METHODS } from '../../utils/constants';
import { formatCurrency, formatDateOnly } from '../../utils/formatters';
import StatusBadge from '../../components/StatusBadge';

export default function FinanceiroScreen({ onOpenOs, notify }) {
  const [filters, setFilters] = useState({
    startDate: '',
    endDate: '',
    paymentMethod: 'Todos',
  });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadFinancial = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getFinancial(filters);
      setData(res);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [filters, notify]);

  useEffect(() => {
    loadFinancial();
  }, [loadFinancial]);

  const applyPreset = (preset) => {
    const today = new Date();
    const toStr = (d) => d.toISOString().slice(0, 10);

    if (preset === 'all') {
      setFilters((f) => ({ ...f, startDate: '', endDate: '' }));
    } else if (preset === 'today') {
      const s = toStr(today);
      setFilters((f) => ({ ...f, startDate: s, endDate: s }));
    } else if (preset === '7d') {
      const start = new Date(today);
      start.setDate(start.getDate() - 7);
      setFilters((f) => ({ ...f, startDate: toStr(start), endDate: toStr(today) }));
    } else if (preset === 'month') {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      setFilters((f) => ({ ...f, startDate: toStr(start), endDate: toStr(today) }));
    }
  };

  if (loading && !data) {
    return (
      <div className="loading-box">
        <Loader2 className="spin" size={22} />
        <span>Carregando dados financeiros...</span>
      </div>
    );
  }

  const summary = data?.summary || {};
  const methodTotals = data?.methodTotals || {};
  const partialOrders = data?.partialOrders || [];
  const pendingOrders = data?.pendingOrders || [];
  const payments = data?.payments || [];
  const revenueByDate = data?.revenueByDate || [];

  const maxMethodVal = Math.max(1, ...Object.values(methodTotals));

  return (
    <div>
      <div className="financial-filters">
        <div className="field-group">
          <label className="field-label">Data Inicial</label>
          <input
            className="field-input"
            type="date"
            value={filters.startDate}
            onChange={(e) => setFilters({ ...filters, startDate: e.target.value })}
          />
        </div>

        <div className="field-group">
          <label className="field-label">Data Final</label>
          <input
            className="field-input"
            type="date"
            value={filters.endDate}
            onChange={(e) => setFilters({ ...filters, endDate: e.target.value })}
          />
        </div>

        <div className="field-group">
          <label className="field-label">Forma de Pagamento</label>
          <select
            className="field-select"
            value={filters.paymentMethod}
            onChange={(e) =>
              setFilters({ ...filters, paymentMethod: e.target.value })
            }
          >
            <option value="Todos">Todas as formas</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="period-presets">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => applyPreset('today')}
          >
            Hoje
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => applyPreset('7d')}
          >
            7 dias
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => applyPreset('month')}
          >
            Este mês
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => applyPreset('all')}
          >
            Todo o período
          </button>
        </div>
      </div>

      {/* KPIs Financeiros */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Serviços Realizados</div>
            <div className="kpi-value">{summary.completed_services_count ?? 0}</div>
            <div className="kpi-sub">
              De {summary.total_orders ?? 0} OS no período ({formatCurrency(summary.total_services_value)})
            </div>
          </div>
          <div className="kpi-icon kpi-icon-blue">
            <CheckCircle2 size={20} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Valores Recebidos</div>
            <div className="kpi-value text-success">
              {formatCurrency(summary.total_received)}
            </div>
            <div className="kpi-sub">{payments.length} pagamento(s) lançado(s)</div>
          </div>
          <div className="kpi-icon kpi-icon-green">
            <DollarSign size={20} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Valores Pendentes</div>
            <div className="kpi-value text-danger">
              {formatCurrency(summary.total_pending)}
            </div>
            <div className="kpi-sub">{pendingOrders.length} OS com saldo aberto</div>
          </div>
          <div className="kpi-icon kpi-icon-amber">
            <AlertCircle size={20} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Pagamentos Parciais</div>
            <div className="kpi-value">{summary.partial_count ?? 0}</div>
            <div className="kpi-sub">OS com sinal / pagamento parcial</div>
          </div>
          <div className="kpi-icon kpi-icon-purple">
            <Wallet size={20} />
          </div>
        </div>
      </section>

      <div className="financial-grid">
        {/* Formas de Pagamento */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <CreditCard size={18} />
              <span>Recebimentos por Forma de Pagamento</span>
            </div>
          </div>
          <div className="card-body">
            <div className="method-bar-list">
              {Object.entries(methodTotals).map(([method, amount]) => {
                const pct = Math.round((Number(amount) / maxMethodVal) * 100);
                return (
                  <div key={method}>
                    <div className="method-bar-header">
                      <span>{method}</span>
                      <span>{formatCurrency(amount)}</span>
                    </div>
                    <div className="method-bar-track">
                      <div
                        className="method-bar-fill"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Faturamento por Período */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <Calendar size={18} />
              <span>Faturamento por Data de Recebimento</span>
            </div>
          </div>
          <div className="card-body">
            {revenueByDate.length === 0 ? (
              <div className="empty-state" style={{ padding: '24px 10px' }}>
                <p>Nenhum recebimento registrado neste período.</p>
              </div>
            ) : (
              <div className="table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th className="text-right">Valor Recebido</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revenueByDate.map((item) => (
                      <tr key={item.date}>
                        <td>{formatDateOnly(item.date)}</td>
                        <td className="text-right fw-700 text-success">
                          {formatCurrency(item.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Pagamentos Parciais e Saldos Pendentes */}
      <div className="card mb-2">
        <div className="card-header">
          <div className="card-title">
            <Wallet size={18} />
            <span>OS com Saldos Pendentes e Pagamentos Parciais ({pendingOrders.length})</span>
          </div>
        </div>
        {pendingOrders.length === 0 ? (
          <div className="empty-state" style={{ padding: '28px 16px' }}>
            <p>Todas as Ordens de Serviço do período estão quitadas.</p>
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nº OS</th>
                  <th>Cliente</th>
                  <th>Status</th>
                  <th>Valor Total</th>
                  <th>Já Pago</th>
                  <th>Saldo Pendente</th>
                  <th className="text-right">Ação</th>
                </tr>
              </thead>
              <tbody>
                {pendingOrders.map((os) => (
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
                        {os.device_brand} {os.device_model}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={os.status} />
                    </td>
                    <td>{formatCurrency(os.total_value)}</td>
                    <td className="text-success fw-600">
                      {formatCurrency(os.paid_amount)}
                      {partialOrders.some((p) => p.id === os.id) ? ' (Parcial)' : ''}
                    </td>
                    <td className="text-danger fw-700">
                      {formatCurrency(os.pending_amount)}
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onOpenOs(os.id)}
                      >
                        Receber / Abrir OS
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Histórico de Lançamentos */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <DollarSign size={18} />
            <span>Histórico de Pagamentos Recebidos ({payments.length})</span>
          </div>
        </div>
        {payments.length === 0 ? (
          <div className="empty-state" style={{ padding: '28px 16px' }}>
            <p>Nenhum pagamento registrado no filtro selecionado.</p>
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Nº OS</th>
                  <th>Cliente</th>
                  <th>Forma de Pagamento</th>
                  <th>Observação</th>
                  <th className="text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td>{formatDateOnly(p.payment_date)}</td>
                    <td>
                      <button
                        type="button"
                        className="os-code-link"
                        onClick={() => onOpenOs(p.service_order_id)}
                      >
                        {p.os_number}
                      </button>
                    </td>
                    <td>{p.customer_name}</td>
                    <td>{p.payment_method}</td>
                    <td className="text-muted">
                      {p.notes || (p.is_partial ? 'Pagamento parcial' : 'Integral')}
                    </td>
                    <td className="text-right fw-700 text-success">
                      {formatCurrency(p.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
