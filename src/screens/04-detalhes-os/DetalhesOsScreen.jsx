import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Copy,
  Cpu,
  CreditCard,
  Edit3,
  ExternalLink,
  FileDown,
  History,
  Loader2,
  MessageCircle,
  MessageSquarePlus,
  Printer,
  Save,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { generateOsPdf } from '../../services/pdfGenerator';
import {
  DEVICE_TYPES,
  OS_STATUS_LIST,
  PAYMENT_METHODS,
} from '../../utils/constants';
import {
  applyCpfMask,
  applyPhoneMask,
  formatCurrency,
  formatDateOnly,
  formatDateTime,
} from '../../utils/formatters';
import StatusBadge from '../../components/StatusBadge';
import OsDocumentPrint from '../../components/OsDocumentPrint';

export default function DetalhesOsScreen({
  orderId,
  initialEditing = false,
  user,
  settings,
  onBack,
  notify,
}) {
  const [order, setOrder] = useState(null);
  const [technicians, setTechnicians] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(initialEditing);
  const [saving, setSaving] = useState(false);
  const [showPrintPreview, setShowPrintPreview] = useState(false);

  // Edit form state
  const [editForm, setEditForm] = useState(null);

  // Quick diagnosis / note / payment forms
  const [newNote, setNewNote] = useState('');
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    payment_method: 'Pix',
    payment_date: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  const perms = user?.permissions || {};

  const loadOrder = useCallback(async () => {
    setLoading(true);
    try {
      const [data, techs] = await Promise.all([
        api.getOrder(orderId),
        api.getTechnicians().catch(() => []),
      ]);
      setOrder(data);
      setTechnicians(techs);
      setEditForm({
        customer: {
          name: data.customer?.name || '',
          phone: data.customer?.phone || '',
          cpf: data.customer?.cpf_is_masked ? '' : data.customer?.cpf || '',
          address: data.customer?.address || '',
          email: data.customer?.email || '',
        },
        device: {
          type: data.device?.type || 'celular',
          brand: data.device?.brand || '',
          model: data.device?.model || '',
          serial_number: data.device?.serial_number || '',
          accessories: data.device?.accessories || '',
          physical_condition: data.device?.physical_condition || '',
        },
        defect_description: data.defect_description || '',
        technical_diagnosis: data.technical_diagnosis || '',
        service_to_perform: data.service_to_perform || '',
        required_parts: data.required_parts || '',
        service_value: data.service_value ?? 0,
        parts_value: data.parts_value ?? 0,
        total_value: data.total_value ?? 0,
        additional_notes: data.additional_notes || '',
        entry_date: data.entry_date || '',
        delivery_forecast: data.delivery_forecast || '',
        technician_id: data.technician_id ? String(data.technician_id) : '',
        status: data.status || 'Recebido',
      });
      if (data.pending_amount > 0) {
        setPaymentForm((prev) => ({
          ...prev,
          amount: Number(data.pending_amount).toFixed(2),
        }));
      }
    } catch (err) {
      notify('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [orderId, notify]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  useEffect(() => {
    setEditing(initialEditing);
  }, [initialEditing]);

  const handleStatusChange = async (newStatus) => {
    if (newStatus === order.status) return;
    try {
      await api.updateOrderStatus(order.id, newStatus);
      notify('success', `Status atualizado para "${newStatus}".`);
      loadOrder();
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const tech = technicians.find(
        (t) => String(t.id) === String(editForm.technician_id)
      );
      await api.updateOrder(order.id, {
        ...editForm,
        service_value: Number(editForm.service_value || 0),
        parts_value: Number(editForm.parts_value || 0),
        total_value: Number(editForm.total_value || 0),
        technician_id: editForm.technician_id ? Number(editForm.technician_id) : null,
        technician_name: tech?.name || order.technician_name,
      });
      notify('success', 'Ordem de Serviço atualizada com sucesso!');
      setEditing(false);
      loadOrder();
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!newNote.trim()) return;
    try {
      await api.addOrderNote(order.id, newNote);
      setNewNote('');
      notify('success', 'Observação adicionada à OS.');
      loadOrder();
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleRegisterPayment = async (e) => {
    e.preventDefault();
    try {
      await api.addOrderPayment(order.id, {
        ...paymentForm,
        amount: Number(paymentForm.amount),
      });
      notify('success', 'Pagamento registrado com sucesso!');
      setPaymentForm((prev) => ({ ...prev, amount: '', notes: '' }));
      loadOrder();
    } catch (err) {
      notify('error', err.message);
    }
  };

  if (loading) {
    return (
      <div className="loading-box">
        <Loader2 className="spin" size={22} />
        <span>Carregando Ordem de Serviço...</span>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="empty-state">
        <p>Ordem de Serviço não encontrada.</p>
        <button type="button" className="btn btn-secondary mt-2" onClick={onBack}>
          Voltar
        </button>
      </div>
    );
  }

  const trackingUrl = order?.public_token
    ? `${window.location.origin}/acompanhar/${order.public_token}`
    : '';

  const buildWhatsappTrackingUrl = () => {
    if (!trackingUrl || !order) return '';
    const digits = String(order.customer?.phone || '').replace(/\D/g, '');
    if (!digits) return '';
    const waPhone = digits.length <= 11 && !digits.startsWith('55') ? `55${digits}` : digits;
    const firstName = String(order.customer?.name || 'cliente').trim().split(/\s+/)[0];
    const companyName = settings?.company_name || 'Eletrônica Digital';
    const deviceLabel = [order.device?.brand, order.device?.model].filter(Boolean).join(' ');
    const message =
      `Olá, ${firstName}!\n\n` +
      `Acompanhe o status da sua Ordem de Serviço *${order.os_number}*` +
      (deviceLabel ? ` (${deviceLabel})` : '') +
      ` na *${companyName}*:\n\n` +
      `Status atual: *${order.status}*\n` +
      `${trackingUrl}`;
    return `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
  };

  const handleCopyTrackingLink = async () => {
    if (!trackingUrl) return;
    try {
      await navigator.clipboard.writeText(trackingUrl);
      notify('success', 'Link de acompanhamento copiado!');
    } catch {
      const input = document.createElement('input');
      input.value = trackingUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      notify('success', 'Link de acompanhamento copiado!');
    }
  };

  const handleSendWhatsapp = () => {
    const url = buildWhatsappTrackingUrl();
    if (!url) {
      notify('error', 'Cadastre um telefone/WhatsApp válido para este cliente.');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div>
      <div className="details-header-bar no-print">
        <div className="details-title-wrap">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
            <ArrowLeft size={15} />
            <span>Voltar</span>
          </button>
          <span className="details-os-number">{order.os_number}</span>
          <StatusBadge status={order.status} />
        </div>

        <div className="details-actions">
          {trackingUrl && (
            <button
              type="button"
              className="btn btn-whatsapp btn-sm"
              onClick={handleSendWhatsapp}
            >
              <MessageCircle size={15} />
              <span>Enviar no WhatsApp</span>
            </button>
          )}
          {perms.can_edit_os && (
            <button
              type="button"
              className={`btn btn-sm ${editing ? 'btn-secondary' : 'btn-primary'}`}
              onClick={() => setEditing((v) => !v)}
            >
              {editing ? <X size={15} /> : <Edit3 size={15} />}
              <span>{editing ? 'Cancelar Edição' : 'Editar OS / Diagnóstico / Valores'}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowPrintPreview(true)}
          >
            <Printer size={15} />
            <span>Visualizar / Imprimir</span>
          </button>
          <button
            type="button"
            className="btn btn-success btn-sm"
            onClick={() => {
              generateOsPdf(order, settings);
              notify('success', `PDF da ${order.os_number} baixado!`);
            }}
          >
            <FileDown size={15} />
            <span>Gerar PDF</span>
          </button>
        </div>
      </div>

      {/* Status Pipeline Bar */}
      <div className="card mb-2 no-print">
        <div className="card-header">
          <div className="card-title">
            <Clock size={17} />
            <span>Alterar Status da Ordem de Serviço</span>
          </div>
          <span className="text-muted" style={{ fontSize: 12 }}>
            Clique em um status para atualizar instantaneamente
          </span>
        </div>
        <div className="card-body">
          <div className="status-pipeline">
            {OS_STATUS_LIST.map((st) => (
              <button
                key={st.value}
                type="button"
                disabled={!perms.can_change_status}
                onClick={() => handleStatusChange(st.value)}
                className={`status-pill-btn ${order.status === st.value ? 'active' : ''}`}
                style={
                  order.status === st.value
                    ? { borderColor: st.color, color: st.color, background: '#f8fafc' }
                    : undefined
                }
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Link de Acompanhamento para WhatsApp */}
      {trackingUrl && (
        <div className="card mb-2 no-print">
          <div className="card-header">
            <div className="card-title">
              <MessageCircle size={17} color="#16a34a" />
              <span>Link de Acompanhamento do Cliente (WhatsApp)</span>
            </div>
            <span className="text-muted" style={{ fontSize: 12 }}>
              Página pública sem login • dados protegidos (LGPD)
            </span>
          </div>
          <div className="card-body">
            <div className="whatsapp-share-card">
              <div className="whatsapp-share-url" title={trackingUrl}>
                {trackingUrl}
              </div>
              <div className="details-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCopyTrackingLink}
                >
                  <Copy size={14} />
                  <span>Copiar Link</span>
                </button>
                <a
                  href={trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <ExternalLink size={14} />
                  <span>Abrir Prévia</span>
                </a>
                <button
                  type="button"
                  className="btn btn-whatsapp btn-sm"
                  onClick={handleSendWhatsapp}
                >
                  <MessageCircle size={14} />
                  <span>Enviar no WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editing && editForm ? (
        <form onSubmit={handleSaveEdit} className="form-stack mb-2 no-print">
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <Edit3 size={17} />
                <span>Editar Informações, Diagnóstico e Valores</span>
              </div>
            </div>
            <div className="card-body">
              <div className="form-grid">
                <div className="field-group col-4">
                  <label className="field-label">Nome do Cliente</label>
                  <input
                    className="field-input"
                    value={editForm.customer.name}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        customer: { ...editForm.customer, name: e.target.value },
                      })
                    }
                  />
                </div>
                <div className="field-group col-4">
                  <label className="field-label">Telefone / WhatsApp</label>
                  <input
                    className="field-input"
                    value={editForm.customer.phone}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        customer: {
                          ...editForm.customer,
                          phone: applyPhoneMask(e.target.value),
                        },
                      })
                    }
                  />
                </div>
                <div className="field-group col-4">
                  <label className="field-label">
                    CPF {order.customer?.cpf_is_masked ? '(deixe vazio para manter)' : ''}
                  </label>
                  <input
                    className="field-input"
                    value={editForm.customer.cpf}
                    placeholder={order.customer?.cpf_masked || '000.000.000-00'}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        customer: {
                          ...editForm.customer,
                          cpf: applyCpfMask(e.target.value),
                        },
                      })
                    }
                  />
                </div>

                <div className="field-group col-8">
                  <label className="field-label">Endereço</label>
                  <input
                    className="field-input"
                    value={editForm.customer.address}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        customer: { ...editForm.customer, address: e.target.value },
                      })
                    }
                  />
                </div>
                <div className="field-group col-4">
                  <label className="field-label">E-mail</label>
                  <input
                    className="field-input"
                    value={editForm.customer.email}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        customer: { ...editForm.customer, email: e.target.value },
                      })
                    }
                  />
                </div>

                <div className="field-group col-3">
                  <label className="field-label">Tipo de Eletrônico</label>
                  <select
                    className="field-select"
                    value={editForm.device.type}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        device: { ...editForm.device, type: e.target.value },
                      })
                    }
                  >
                    {DEVICE_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field-group col-3">
                  <label className="field-label">Marca</label>
                  <input
                    className="field-input"
                    value={editForm.device.brand}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        device: { ...editForm.device, brand: e.target.value },
                      })
                    }
                  />
                </div>
                <div className="field-group col-3">
                  <label className="field-label">Modelo</label>
                  <input
                    className="field-input"
                    value={editForm.device.model}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        device: { ...editForm.device, model: e.target.value },
                      })
                    }
                  />
                </div>
                <div className="field-group col-3">
                  <label className="field-label">Número de Série</label>
                  <input
                    className="field-input"
                    value={editForm.device.serial_number}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        device: { ...editForm.device, serial_number: e.target.value },
                      })
                    }
                  />
                </div>

                <div className="field-group col-6">
                  <label className="field-label">Acessórios Recebidos</label>
                  <input
                    className="field-input"
                    value={editForm.device.accessories}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        device: { ...editForm.device, accessories: e.target.value },
                      })
                    }
                  />
                </div>
                <div className="field-group col-6">
                  <label className="field-label">Estado Físico na Entrada</label>
                  <input
                    className="field-input"
                    value={editForm.device.physical_condition}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        device: {
                          ...editForm.device,
                          physical_condition: e.target.value,
                        },
                      })
                    }
                  />
                </div>

                <div className="field-group col-6">
                  <label className="field-label">Defeito Apresentado</label>
                  <textarea
                    className="field-textarea"
                    value={editForm.defect_description}
                    onChange={(e) =>
                      setEditForm({ ...editForm, defect_description: e.target.value })
                    }
                  />
                </div>
                <div className="field-group col-6">
                  <label className="field-label">Diagnóstico Técnico</label>
                  <textarea
                    className="field-textarea"
                    disabled={!perms.can_edit_diagnosis}
                    value={editForm.technical_diagnosis}
                    onChange={(e) =>
                      setEditForm({ ...editForm, technical_diagnosis: e.target.value })
                    }
                  />
                </div>

                <div className="field-group col-6">
                  <label className="field-label">Serviço que será realizado</label>
                  <input
                    className="field-input"
                    value={editForm.service_to_perform}
                    onChange={(e) =>
                      setEditForm({ ...editForm, service_to_perform: e.target.value })
                    }
                  />
                </div>
                <div className="field-group col-6">
                  <label className="field-label">Peças necessárias</label>
                  <input
                    className="field-input"
                    value={editForm.required_parts}
                    onChange={(e) =>
                      setEditForm({ ...editForm, required_parts: e.target.value })
                    }
                  />
                </div>

                <div className="field-group col-3">
                  <label className="field-label">Valor do Serviço (R$)</label>
                  <input
                    className="field-input"
                    type="number"
                    step="0.01"
                    value={editForm.service_value}
                    onChange={(e) => {
                      const sv = Number(e.target.value || 0);
                      const pv = Number(editForm.parts_value || 0);
                      setEditForm({
                        ...editForm,
                        service_value: e.target.value,
                        total_value: (sv + pv).toFixed(2),
                      });
                    }}
                  />
                </div>
                <div className="field-group col-3">
                  <label className="field-label">Valor das Peças (R$)</label>
                  <input
                    className="field-input"
                    type="number"
                    step="0.01"
                    value={editForm.parts_value}
                    onChange={(e) => {
                      const sv = Number(editForm.service_value || 0);
                      const pv = Number(e.target.value || 0);
                      setEditForm({
                        ...editForm,
                        parts_value: e.target.value,
                        total_value: (sv + pv).toFixed(2),
                      });
                    }}
                  />
                </div>
                <div className="field-group col-3">
                  <label className="field-label">Valor Total (R$)</label>
                  <input
                    className="field-input"
                    type="number"
                    step="0.01"
                    value={editForm.total_value}
                    onChange={(e) =>
                      setEditForm({ ...editForm, total_value: e.target.value })
                    }
                  />
                </div>
                <div className="field-group col-3">
                  <label className="field-label">Previsão de Entrega</label>
                  <input
                    className="field-input"
                    type="date"
                    value={editForm.delivery_forecast}
                    onChange={(e) =>
                      setEditForm({ ...editForm, delivery_forecast: e.target.value })
                    }
                  />
                </div>

                <div className="field-group col-6">
                  <label className="field-label">Técnico Responsável</label>
                  <select
                    className="field-select"
                    value={editForm.technician_id}
                    onChange={(e) =>
                      setEditForm({ ...editForm, technician_id: e.target.value })
                    }
                  >
                    <option value="">A definir</option>
                    {technicians.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group col-6">
                  <label className="field-label">Status</label>
                  <select
                    className="field-select"
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm({ ...editForm, status: e.target.value })
                    }
                  >
                    {OS_STATUS_LIST.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="form-actions-bar mt-2">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setEditing(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  <Save size={15} />
                  <span>{saving ? 'Salvando...' : 'Salvar Alterações'}</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      ) : null}

      <div className="details-layout no-print">
        <div className="details-column">
          {/* Cliente & Aparelho */}
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <User size={17} />
                <span>Dados do Cliente</span>
              </div>
            </div>
            <div className="card-body">
              <div className="info-grid">
                <div>
                  <div className="info-item-label">Nome Completo</div>
                  <div className="info-item-value">{order.customer?.name}</div>
                </div>
                <div>
                  <div className="info-item-label">Telefone / WhatsApp</div>
                  <div className="info-item-value">{order.customer?.phone}</div>
                </div>
                <div>
                  <div className="info-item-label">CPF (LGPD)</div>
                  <div className="info-item-value mono">
                    {order.customer?.cpf || 'Não informado'}
                  </div>
                </div>
                <div>
                  <div className="info-item-label">E-mail</div>
                  <div className="info-item-value">{order.customer?.email || '—'}</div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <div className="info-item-label">Endereço Completo</div>
                  <div className="info-item-value">{order.customer?.address || '—'}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <Cpu size={17} />
                <span>Dados do Aparelho</span>
              </div>
            </div>
            <div className="card-body">
              <div className="info-grid">
                <div>
                  <div className="info-item-label">Tipo</div>
                  <div className="info-item-value" style={{ textTransform: 'capitalize' }}>
                    {order.device?.type}
                  </div>
                </div>
                <div>
                  <div className="info-item-label">Marca / Modelo</div>
                  <div className="info-item-value">
                    {order.device?.brand} — {order.device?.model}
                  </div>
                </div>
                <div>
                  <div className="info-item-label">Número de Série</div>
                  <div className="info-item-value mono">
                    {order.device?.serial_number || '—'}
                  </div>
                </div>
                <div>
                  <div className="info-item-label">Acessórios Recebidos</div>
                  <div className="info-item-value">
                    {order.device?.accessories || 'Nenhum'}
                  </div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <div className="info-item-label">Estado Físico na Entrada</div>
                  <div className="info-block">
                    {order.device?.physical_condition || 'Sem observações de entrada.'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <Wrench size={17} />
                <span>Defeito, Diagnóstico e Serviço</span>
              </div>
            </div>
            <div className="card-body form-stack" style={{ gap: 14 }}>
              <div className="info-grid">
                <div>
                  <div className="info-item-label">Data de Entrada</div>
                  <div className="info-item-value">{formatDateTime(order.entry_date)}</div>
                </div>
                <div>
                  <div className="info-item-label">Previsão de Entrega</div>
                  <div className="info-item-value">
                    {formatDateOnly(order.delivery_forecast)}
                  </div>
                </div>
                <div>
                  <div className="info-item-label">Técnico Responsável</div>
                  <div className="info-item-value">
                    {order.technician_name || 'A definir'}
                  </div>
                </div>
                <div>
                  <div className="info-item-label">Peças Necessárias</div>
                  <div className="info-item-value">{order.required_parts || '—'}</div>
                </div>
              </div>

              <div>
                <div className="info-item-label">Defeito Informado</div>
                <div className="info-block">{order.defect_description}</div>
              </div>

              <div>
                <div className="info-item-label">Diagnóstico Técnico</div>
                <div className="info-block">
                  {order.technical_diagnosis || 'Aguardando diagnóstico técnico.'}
                </div>
              </div>

              <div>
                <div className="info-item-label">Serviço a Realizar / Executado</div>
                <div className="info-block">{order.service_to_perform || '—'}</div>
              </div>

              <div>
                <div className="info-item-label">Observações Adicionais</div>
                <div className="info-block">
                  {order.additional_notes || 'Nenhuma observação adicionada.'}
                </div>
              </div>

              {perms.can_edit_os && (
                <form onSubmit={handleAddNote} style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="field-input"
                    type="text"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    placeholder="Adicionar nova observação ao atendimento..."
                  />
                  <button type="submit" className="btn btn-secondary">
                    <MessageSquarePlus size={15} />
                    <span>Adicionar</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Pagamentos & Histórico */}
        <div className="details-column">
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <CreditCard size={17} />
                <span>Valores e Pagamentos</span>
              </div>
            </div>
            <div className="card-body">
              <div className="payment-summary-strip">
                <div className="payment-stat">
                  <span>Valor Total</span>
                  <strong>{formatCurrency(order.total_value)}</strong>
                </div>
                <div className="payment-stat">
                  <span>Total Pago</span>
                  <strong className="text-success">{formatCurrency(order.paid_amount)}</strong>
                </div>
                <div className="payment-stat">
                  <span>Saldo Pendente</span>
                  <strong className={order.pending_amount > 0 ? 'text-danger' : 'text-success'}>
                    {formatCurrency(order.pending_amount)}
                  </strong>
                </div>
              </div>

              <div className="text-muted mb-2" style={{ fontSize: 12.5 }}>
                Serviço: <strong>{formatCurrency(order.service_value)}</strong> • Peças:{' '}
                <strong>{formatCurrency(order.parts_value)}</strong>
              </div>

              {perms.can_register_payments && (
                <form onSubmit={handleRegisterPayment} className="form-stack" style={{ gap: 10 }}>
                  <div className="form-grid" style={{ gap: 10 }}>
                    <div className="field-group col-6">
                      <label className="field-label">Valor (R$)</label>
                      <input
                        className="field-input"
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={paymentForm.amount}
                        onChange={(e) =>
                          setPaymentForm({ ...paymentForm, amount: e.target.value })
                        }
                        placeholder="0,00"
                      />
                    </div>
                    <div className="field-group col-6">
                      <label className="field-label">Forma de Pagamento</label>
                      <select
                        className="field-select"
                        value={paymentForm.payment_method}
                        onChange={(e) =>
                          setPaymentForm({
                            ...paymentForm,
                            payment_method: e.target.value,
                          })
                        }
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field-group col-6">
                      <label className="field-label">Data</label>
                      <input
                        className="field-input"
                        type="date"
                        value={paymentForm.payment_date}
                        onChange={(e) =>
                          setPaymentForm({
                            ...paymentForm,
                            payment_date: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="field-group col-6">
                      <label className="field-label">Observação</label>
                      <input
                        className="field-input"
                        type="text"
                        value={paymentForm.notes}
                        onChange={(e) =>
                          setPaymentForm({ ...paymentForm, notes: e.target.value })
                        }
                        placeholder="Ex.: Sinal / Quitação"
                      />
                    </div>
                  </div>
                  <button type="submit" className="btn btn-success">
                    <CreditCard size={15} />
                    <span>Registrar Pagamento</span>
                  </button>
                </form>
              )}

              {order.payments?.length > 0 && (
                <div className="mt-2">
                  <div className="info-item-label mb-2">Pagamentos Lançados</div>
                  <div className="timeline" style={{ gap: 8 }}>
                    {order.payments.map((p) => (
                      <div key={p.id} className="timeline-diff">
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <strong>{formatCurrency(p.amount)}</strong>
                          <span>{p.payment_method}</span>
                        </div>
                        <div className="text-muted" style={{ fontSize: 11.5 }}>
                          {formatDateOnly(p.payment_date)}
                          {p.notes ? ` • ${p.notes}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <History size={17} />
                <span>Histórico de Alterações</span>
              </div>
            </div>
            <div className="card-body">
              {order.history?.length === 0 ? (
                <p className="text-muted">Sem registros de alterações.</p>
              ) : (
                <div className="timeline">
                  {order.history.map((h) => (
                    <div key={h.id} className="timeline-item">
                      <div className="timeline-dot" />
                      <div className="timeline-content">
                        <div className="timeline-title">{h.action}</div>
                        <div className="timeline-meta">
                          {formatDateTime(h.created_at)} • {h.user_name}
                        </div>
                        {(h.old_value || h.new_value) && (
                          <div className="timeline-diff">
                            {h.old_value ? (
                              <span>
                                <span className="text-muted">{h.old_value}</span> →{' '}
                              </span>
                            ) : null}
                            <strong>{h.new_value}</strong>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modal de Visualização e Impressão da Ficha de OS */}
      {showPrintPreview && (
        <div className="modal-overlay">
          <div className="modal-content modal-lg">
            <div className="modal-header no-print">
              <h3>Documento de Ordem de Serviço — {order.os_number}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setShowPrintPreview(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <OsDocumentPrint order={order} settings={settings} />
            </div>
            <div className="modal-footer no-print">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowPrintPreview(false)}
              >
                Fechar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => window.print()}
              >
                <Printer size={15} />
                <span>Imprimir Ficha</span>
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => generateOsPdf(order, settings)}
              >
                <FileDown size={15} />
                <span>Baixar PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
