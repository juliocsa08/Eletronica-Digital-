import { useCallback, useEffect, useState } from 'react';
import {
  Edit,
  Eye,
  FileDown,
  Loader2,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../../services/api';
import { generateOsPdf } from '../../services/pdfGenerator';
import { OS_STATUS_LIST } from '../../utils/constants';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import StatusBadge from '../../components/StatusBadge';

export default function ProcurarOsScreen({
  user,
  settings,
  initialStatusFilter = 'Todos',
  onOpenOs,
  notify,
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.getOrders(query, statusFilter);
      setOrders(list);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter, notify]);

  useEffect(() => {
    const timer = setTimeout(fetchOrders, 220);
    return () => clearTimeout(timer);
  }, [fetchOrders]);

  const handlePrintPdf = async (orderId) => {
    try {
      const fullOrder = await api.getOrder(orderId);
      generateOsPdf(fullOrder, settings);
      notify('success', `PDF da ${fullOrder.os_number} gerado com sucesso!`);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleDelete = async (os) => {
    if (!window.confirm(`Deseja realmente excluir a ${os.os_number}? Esta ação não pode ser desfeita.`)) {
      return;
    }
    try {
      await api.deleteOrder(os.id);
      notify('success', `${os.os_number} excluída.`);
      fetchOrders();
    } catch (err) {
      notify('error', err.message);
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div className="search-box">
          <Search size={17} />
          <input
            className="search-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar por Nº OS, nome do cliente, CPF, telefone, marca ou modelo..."
          />
        </div>

        <select
          className="filter-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="Todos">Todos os status</option>
          {OS_STATUS_LIST.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <span>Ordens de Serviço Encontradas ({orders.length})</span>
          </div>
        </div>

        {loading ? (
          <div className="loading-box">
            <Loader2 className="spin" size={20} />
            <span>Buscando ordens de serviço...</span>
          </div>
        ) : orders.length === 0 ? (
          <div className="empty-state">
            <Search size={36} />
            <p>Nenhuma Ordem de Serviço encontrada com os critérios informados.</p>
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Número da OS</th>
                  <th>Cliente</th>
                  <th>Aparelho</th>
                  <th>Modelo</th>
                  <th>Data de Entrada</th>
                  <th>Valor do Serviço</th>
                  <th>Status Atual</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((os) => (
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
                        {os.customer_cpf ? ` • CPF: ${os.customer_cpf}` : ''}
                      </div>
                    </td>
                    <td>
                      <div style={{ textTransform: 'capitalize' }}>{os.device_type}</div>
                      <div className="text-muted" style={{ fontSize: 12 }}>
                        {os.device_brand}
                      </div>
                    </td>
                    <td>{os.device_model}</td>
                    <td>{formatDateTime(os.entry_date)}</td>
                    <td>
                      <div className="fw-600">{formatCurrency(os.total_value)}</div>
                      <div className="text-muted" style={{ fontSize: 11.5 }}>
                        Serv: {formatCurrency(os.service_value)}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={os.status} />
                    </td>
                    <td className="text-right">
                      <div className="table-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          title="Visualizar detalhes"
                          onClick={() => onOpenOs(os.id, false)}
                        >
                          <Eye size={16} />
                        </button>
                        {user?.permissions?.can_edit_os && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            title="Editar OS"
                            onClick={() => onOpenOs(os.id, true)}
                          >
                            <Edit size={16} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          title="Gerar PDF / Imprimir"
                          onClick={() => handlePrintPdf(os.id)}
                        >
                          <Printer size={16} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          title="Baixar PDF"
                          onClick={() => handlePrintPdf(os.id)}
                        >
                          <FileDown size={16} />
                        </button>
                        {user?.permissions?.can_delete_os && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon text-danger"
                            title="Excluir OS"
                            onClick={() => handleDelete(os)}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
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
