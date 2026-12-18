import { useCallback, useEffect, useState } from 'react';
import {
  ClipboardList,
  Edit,
  Eye,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import {
  applyCpfMask,
  applyPhoneMask,
  formatCurrency,
  formatDateTime,
} from '../../utils/formatters';
import StatusBadge from '../../components/StatusBadge';

export default function ClientesScreen({ user, onOpenOs, notify }) {
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);

  // Modal create/edit customer
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    cpf: '',
    address: '',
    email: '',
    notes: '',
    lgpd_consent: true,
  });

  // Modal view customer details + OS history
  const [detailModal, setDetailModal] = useState(null);

  const perms = user?.permissions || {};

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.getCustomers(query);
      setCustomers(list);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [query, notify]);

  useEffect(() => {
    const t = setTimeout(loadCustomers, 200);
    return () => clearTimeout(t);
  }, [loadCustomers]);

  const openCreateModal = () => {
    setEditingCustomer(null);
    setFormData({
      name: '',
      phone: '',
      cpf: '',
      address: '',
      email: '',
      notes: '',
      lgpd_consent: true,
    });
    setFormOpen(true);
  };

  const openEditModal = (c) => {
    setEditingCustomer(c);
    setFormData({
      name: c.name,
      phone: c.phone,
      cpf: c.cpf_is_masked ? '' : c.cpf || '',
      address: c.address || '',
      email: c.email || '',
      notes: c.notes || '',
      lgpd_consent: c.lgpd_consent,
    });
    setFormOpen(true);
  };

  const handleSaveCustomer = async (e) => {
    e.preventDefault();
    try {
      if (editingCustomer) {
        await api.updateCustomer(editingCustomer.id, formData);
        notify('success', 'Dados do cliente atualizados!');
      } else {
        await api.createCustomer(formData);
        notify('success', 'Cliente cadastrado com sucesso!');
      }
      setFormOpen(false);
      loadCustomers();
    } catch (err) {
      notify('error', err.message);
    }
  };

  const openHistoryModal = async (customerId) => {
    try {
      const details = await api.getCustomerDetails(customerId);
      setDetailModal(details);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleAnonymize = async (c) => {
    if (
      !window.confirm(
        `Deseja anonimizar os dados pessoais de "${c.name}" conforme a LGPD? Os registros fiscais das OS serão preservados sem dados identificáveis.`
      )
    ) {
      return;
    }
    try {
      await api.anonymizeCustomer(c.id);
      notify('success', 'Dados pessoais anonimizados conforme LGPD.');
      setDetailModal(null);
      loadCustomers();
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
            placeholder="Consultar cliente por nome, telefone, CPF ou e-mail..."
          />
        </div>

        <button type="button" className="btn btn-primary" onClick={openCreateModal}>
          <Plus size={16} />
          <span>Novo Cliente</span>
        </button>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <span>Clientes Cadastrados ({customers.length})</span>
          </div>
          <span className="text-muted" style={{ fontSize: 12 }}>
            <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            CPF criptografado em banco (LGPD)
          </span>
        </div>

        {loading ? (
          <div className="loading-box">
            <Loader2 className="spin" size={20} />
            <span>Carregando clientes...</span>
          </div>
        ) : customers.length === 0 ? (
          <div className="empty-state">
            <p>Nenhum cliente encontrado.</p>
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Telefone / WhatsApp</th>
                  <th>CPF</th>
                  <th>OS Vinculadas</th>
                  <th>Total Faturado</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div className="fw-600">{c.name}</div>
                      <div className="text-muted" style={{ fontSize: 12 }}>
                        {c.email || c.address || 'Sem endereço/e-mail'}
                      </div>
                    </td>
                    <td>{c.phone}</td>
                    <td className="mono">{c.cpf || '—'}</td>
                    <td>
                      <span className="status-count-pill">{c.os_count}</span>
                    </td>
                    <td className="fw-600">{formatCurrency(c.total_billed)}</td>
                    <td className="text-right">
                      <div className="table-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => openHistoryModal(c.id)}
                        >
                          <Eye size={15} />
                          <span>OS / Histórico</span>
                        </button>
                        {!c.anonymized && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            title="Editar cliente"
                            onClick={() => openEditModal(c)}
                          >
                            <Edit size={15} />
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

      {/* Modal Criar / Editar Cliente */}
      {formOpen && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3>{editingCustomer ? 'Editar Cliente' : 'Cadastrar Novo Cliente'}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setFormOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveCustomer}>
              <div className="modal-body">
                <div className="form-grid">
                  <div className="field-group col-12">
                    <label className="field-label">Nome completo *</label>
                    <input
                      className="field-input"
                      required
                      value={formData.name}
                      onChange={(e) =>
                        setFormData({ ...formData, name: e.target.value })
                      }
                    />
                  </div>
                  <div className="field-group col-6">
                    <label className="field-label">Telefone / WhatsApp *</label>
                    <input
                      className="field-input"
                      required
                      value={formData.phone}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          phone: applyPhoneMask(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="field-group col-6">
                    <label className="field-label">
                      CPF{' '}
                      {editingCustomer?.cpf_is_masked
                        ? '(deixe vazio para manter atual)'
                        : ''}
                    </label>
                    <input
                      className="field-input"
                      value={formData.cpf}
                      placeholder={editingCustomer?.cpf_masked || '000.000.000-00'}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          cpf: applyCpfMask(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="field-group col-12">
                    <label className="field-label">Endereço completo</label>
                    <input
                      className="field-input"
                      value={formData.address}
                      onChange={(e) =>
                        setFormData({ ...formData, address: e.target.value })
                      }
                    />
                  </div>
                  <div className="field-group col-12">
                    <label className="field-label">E-mail (opcional)</label>
                    <input
                      className="field-input"
                      type="email"
                      value={formData.email}
                      onChange={(e) =>
                        setFormData({ ...formData, email: e.target.value })
                      }
                    />
                  </div>
                  <div className="field-group col-12">
                    <label className="field-label">Observações</label>
                    <textarea
                      className="field-textarea"
                      style={{ minHeight: 60 }}
                      value={formData.notes}
                      onChange={(e) =>
                        setFormData({ ...formData, notes: e.target.value })
                      }
                    />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setFormOpen(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary">
                  Salvar Cliente
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Histórico de Atendimentos & OS Vinculadas */}
      {detailModal && (
        <div className="modal-overlay">
          <div className="modal-content modal-lg">
            <div className="modal-header">
              <h3>Histórico de Atendimentos — {detailModal.customer.name}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setDetailModal(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body form-stack">
              <div className="info-grid">
                <div>
                  <div className="info-item-label">Telefone</div>
                  <div className="info-item-value">{detailModal.customer.phone}</div>
                </div>
                <div>
                  <div className="info-item-label">CPF</div>
                  <div className="info-item-value mono">
                    {detailModal.customer.cpf || '—'}
                  </div>
                </div>
                <div>
                  <div className="info-item-label">E-mail</div>
                  <div className="info-item-value">
                    {detailModal.customer.email || '—'}
                  </div>
                </div>
                <div>
                  <div className="info-item-label">Endereço</div>
                  <div className="info-item-value">
                    {detailModal.customer.address || '—'}
                  </div>
                </div>
              </div>

              <div>
                <div
                  className="card-title mb-2"
                  style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <ClipboardList size={16} />
                  <span>Ordens de Serviço Vinculadas ({detailModal.orders.length})</span>
                </div>
                {detailModal.orders.length === 0 ? (
                  <p className="text-muted">Nenhuma OS registrada para este cliente.</p>
                ) : (
                  <div className="table-wrapper">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Nº OS</th>
                          <th>Aparelho</th>
                          <th>Entrada</th>
                          <th>Valor</th>
                          <th>Status</th>
                          <th className="text-right">Abrir</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailModal.orders.map((os) => (
                          <tr key={os.id}>
                            <td className="mono fw-600">{os.os_number}</td>
                            <td>
                              {os.device_brand} {os.device_model}
                            </td>
                            <td>{formatDateTime(os.entry_date)}</td>
                            <td className="fw-600">{formatCurrency(os.total_value)}</td>
                            <td>
                              <StatusBadge status={os.status} />
                            </td>
                            <td className="text-right">
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setDetailModal(null);
                                  onOpenOs(os.id);
                                }}
                              >
                                Ver OS
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <div>
                {perms.can_anonymize_lgpd && !detailModal.customer.anonymized && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleAnonymize(detailModal.customer)}
                  >
                    <ShieldAlert size={15} />
                    <span>Anonimizar Dados (LGPD)</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDetailModal(null)}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
