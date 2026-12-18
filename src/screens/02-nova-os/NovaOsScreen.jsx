import { useEffect, useState } from 'react';
import {
  Cpu,
  FileCheck2,
  Save,
  ShieldCheck,
  User,
  UserSearch,
  Wrench,
} from 'lucide-react';
import { api } from '../../services/api';
import {
  ACCESSORY_SUGGESTIONS,
  DEVICE_TYPES,
  OS_STATUS_LIST,
} from '../../utils/constants';
import {
  applyCpfMask,
  applyPhoneMask,
  formatCurrency,
} from '../../utils/formatters';

function getCurrentLocalDateTime() {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  const local = new Date(now.getTime() - offset * 60000);
  return local.toISOString().slice(0, 16);
}

export default function NovaOsScreen({ user, notify, onCreated }) {
  const [nextOsNumber, setNextOsNumber] = useState('OS-...');
  const [technicians, setTechnicians] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [saving, setSaving] = useState(false);

  const [customer, setCustomer] = useState({
    id: null,
    name: '',
    phone: '',
    cpf: '',
    address: '',
    email: '',
    lgpd_consent: true,
  });

  const [device, setDevice] = useState({
    type: 'celular',
    brand: '',
    model: '',
    serial_number: '',
    accessories: '',
    physical_condition: '',
  });

  const [service, setService] = useState({
    defect_description: '',
    technical_diagnosis: '',
    service_to_perform: '',
    required_parts: '',
    service_value: '',
    parts_value: '',
    total_override: '',
    additional_notes: '',
  });

  const [admin, setAdmin] = useState({
    entry_date: getCurrentLocalDateTime(),
    delivery_forecast: '',
    technician_id: user?.role === 'tecnico' ? String(user.id) : '',
    status: 'Recebido',
  });

  useEffect(() => {
    api.getNextOsNumber().then((r) => setNextOsNumber(r.os_number)).catch(() => {});
    api.getTechnicians().then(setTechnicians).catch(() => {});
    api.getCustomers().then(setCustomers).catch(() => {});
  }, []);

  const serviceValNum = Number(service.service_value || 0);
  const partsValNum = Number(service.parts_value || 0);
  const calculatedTotal =
    service.total_override !== ''
      ? Number(service.total_override)
      : serviceValNum + partsValNum;

  const handleSelectExistingCustomer = (custId) => {
    setSelectedCustomerId(custId);
    if (!custId) {
      setCustomer({
        id: null,
        name: '',
        phone: '',
        cpf: '',
        address: '',
        email: '',
        lgpd_consent: true,
      });
      return;
    }
    const found = customers.find((c) => String(c.id) === String(custId));
    if (found) {
      setCustomer({
        id: found.id,
        name: found.name,
        phone: found.phone,
        cpf: found.cpf_is_masked ? '' : found.cpf,
        address: found.address || '',
        email: found.email || '',
        lgpd_consent: found.lgpd_consent,
      });
    }
  };

  const handleToggleAccessory = (item) => {
    if (item === 'Sem acessórios') {
      setDevice((prev) => ({ ...prev, accessories: 'Sem acessórios' }));
      return;
    }
    setDevice((prev) => {
      const current = prev.accessories
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && s !== 'Sem acessórios');
      if (current.includes(item)) {
        return {
          ...prev,
          accessories: current.filter((s) => s !== item).join(', '),
        };
      }
      return { ...prev, accessories: [...current, item].join(', ') };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!customer.name.trim() || !customer.phone.trim()) {
      notify('error', 'Preencha nome completo e telefone/WhatsApp do cliente.');
      return;
    }
    if (!device.brand.trim() || !device.model.trim()) {
      notify('error', 'Informe a marca e o modelo do aparelho.');
      return;
    }
    if (!service.defect_description.trim()) {
      notify('error', 'Informe a descrição do defeito apresentado.');
      return;
    }

    setSaving(true);
    try {
      const selectedTech = technicians.find(
        (t) => String(t.id) === String(admin.technician_id)
      );
      const res = await api.createOrder({
        customer,
        device,
        service: {
          ...service,
          service_value: serviceValNum,
          parts_value: partsValNum,
          total_value: calculatedTotal,
        },
        admin: {
          ...admin,
          technician_id: admin.technician_id ? Number(admin.technician_id) : null,
          technician_name: selectedTech?.name || '',
        },
      });
      notify('success', `Ordem de Serviço ${res.os_number} cadastrada com sucesso!`);
      onCreated(res.id);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="form-stack">
      {/* 1. Dados do Cliente */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <User size={18} />
            <span>1. Dados do Cliente</span>
          </div>
          <span className="text-muted" style={{ fontSize: 12 }}>
            OS Automática: <strong className="mono">{nextOsNumber}</strong>
          </span>
        </div>

        <div className="card-body">
          <div className="customer-lookup-box">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <UserSearch size={17} color="#2563eb" />
              <span className="fw-600">Cliente já cadastrado?</span>
              <span className="text-muted" style={{ fontSize: 12.5 }}>
                Selecione para preencher automaticamente ou digite os dados abaixo
              </span>
            </div>
            <select
              className="field-select"
              style={{ maxWidth: 320 }}
              value={selectedCustomerId}
              onChange={(e) => handleSelectExistingCustomer(e.target.value)}
            >
              <option value="">+ Cadastrar novo cliente</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.phone}
                </option>
              ))}
            </select>
          </div>

          <div className="form-grid">
            <div className="field-group col-6">
              <label className="field-label">
                Nome completo <span className="field-required">*</span>
              </label>
              <input
                className="field-input"
                type="text"
                required
                value={customer.name}
                onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
                placeholder="Ex.: Maria Aparecida dos Santos"
              />
            </div>

            <div className="field-group col-3">
              <label className="field-label">
                Telefone / WhatsApp <span className="field-required">*</span>
              </label>
              <input
                className="field-input"
                type="text"
                required
                value={customer.phone}
                onChange={(e) =>
                  setCustomer({ ...customer, phone: applyPhoneMask(e.target.value) })
                }
                placeholder="(11) 99999-9999"
              />
            </div>

            <div className="field-group col-3">
              <label className="field-label">CPF</label>
              <input
                className="field-input"
                type="text"
                value={customer.cpf}
                onChange={(e) =>
                  setCustomer({ ...customer, cpf: applyCpfMask(e.target.value) })
                }
                placeholder="000.000.000-00"
              />
            </div>

            <div className="field-group col-8">
              <label className="field-label">Endereço completo</label>
              <input
                className="field-input"
                type="text"
                value={customer.address}
                onChange={(e) => setCustomer({ ...customer, address: e.target.value })}
                placeholder="Rua, número, complemento, bairro, cidade - UF"
              />
            </div>

            <div className="field-group col-4">
              <label className="field-label">E-mail (opcional)</label>
              <input
                className="field-input"
                type="email"
                value={customer.email}
                onChange={(e) => setCustomer({ ...customer, email: e.target.value })}
                placeholder="cliente@email.com"
              />
            </div>

            <div className="col-12">
              <label className="lgpd-consent-box" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={customer.lgpd_consent}
                  onChange={(e) =>
                    setCustomer({ ...customer, lgpd_consent: e.target.checked })
                  }
                  style={{ marginTop: 2 }}
                />
                <span>
                  <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  <strong>Consentimento LGPD:</strong> O cliente concorda com o armazenamento dos
                  dados cadastrais exclusivamente para execução da Ordem de Serviço, contato e
                  garantia legal.
                </span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Dados do Aparelho */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <Cpu size={18} />
            <span>2. Dados do Aparelho</span>
          </div>
        </div>
        <div className="card-body">
          <div className="form-grid">
            <div className="field-group col-4">
              <label className="field-label">
                Tipo de eletrônico <span className="field-required">*</span>
              </label>
              <select
                className="field-select"
                value={device.type}
                onChange={(e) => setDevice({ ...device, type: e.target.value })}
              >
                {DEVICE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group col-4">
              <label className="field-label">
                Marca do aparelho <span className="field-required">*</span>
              </label>
              <input
                className="field-input"
                type="text"
                required
                value={device.brand}
                onChange={(e) => setDevice({ ...device, brand: e.target.value })}
                placeholder="Ex.: Samsung, Apple, Dell, LG, Sony"
              />
            </div>

            <div className="field-group col-4">
              <label className="field-label">
                Modelo do aparelho <span className="field-required">*</span>
              </label>
              <input
                className="field-input"
                type="text"
                required
                value={device.model}
                onChange={(e) => setDevice({ ...device, model: e.target.value })}
                placeholder="Ex.: Galaxy S23, Inspiron 15, PS5"
              />
            </div>

            <div className="field-group col-4">
              <label className="field-label">Número de série / IMEI (opcional)</label>
              <input
                className="field-input"
                type="text"
                value={device.serial_number}
                onChange={(e) => setDevice({ ...device, serial_number: e.target.value })}
                placeholder="S/N ou IMEI"
              />
            </div>

            <div className="field-group col-8">
              <label className="field-label">
                Acessórios recebidos (carregador, controle, cabo, bateria etc.)
              </label>
              <div className="chip-row">
                {ACCESSORY_SUGGESTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="chip-btn"
                    onClick={() => handleToggleAccessory(item)}
                  >
                    + {item}
                  </button>
                ))}
              </div>
              <input
                className="field-input"
                type="text"
                value={device.accessories}
                onChange={(e) => setDevice({ ...device, accessories: e.target.value })}
                placeholder="Descreva os acessórios deixados junto ao aparelho"
              />
            </div>

            <div className="field-group col-12">
              <label className="field-label">Estado físico do aparelho na entrada</label>
              <textarea
                className="field-textarea"
                style={{ minHeight: 68 }}
                value={device.physical_condition}
                onChange={(e) =>
                  setDevice({ ...device, physical_condition: e.target.value })
                }
                placeholder="Ex.: Riscos na carcaça, tela sem trincos, parafusos faltando, marcas de queda..."
              />
            </div>
          </div>
        </div>
      </div>

      {/* 3. Informações do Serviço */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <Wrench size={18} />
            <span>3. Informações do Serviço e Orçamento</span>
          </div>
        </div>
        <div className="card-body">
          <div className="form-grid">
            <div className="field-group col-6">
              <label className="field-label">
                Descrição do defeito apresentado <span className="field-required">*</span>
              </label>
              <textarea
                className="field-textarea"
                required
                value={service.defect_description}
                onChange={(e) =>
                  setService({ ...service, defect_description: e.target.value })
                }
                placeholder="Relato detalhado do problema informado pelo cliente..."
              />
            </div>

            <div className="field-group col-6">
              <label className="field-label">Diagnóstico técnico</label>
              <textarea
                className="field-textarea"
                disabled={!user?.permissions?.can_edit_diagnosis}
                value={service.technical_diagnosis}
                onChange={(e) =>
                  setService({ ...service, technical_diagnosis: e.target.value })
                }
                placeholder="Avaliação técnica inicial ou defeito identificado na bancada..."
              />
            </div>

            <div className="field-group col-6">
              <label className="field-label">Serviço que será realizado</label>
              <input
                className="field-input"
                type="text"
                value={service.service_to_perform}
                onChange={(e) =>
                  setService({ ...service, service_to_perform: e.target.value })
                }
                placeholder="Ex.: Troca de tela, reballing, limpeza química, troca de fonte"
              />
            </div>

            <div className="field-group col-6">
              <label className="field-label">Peças necessárias</label>
              <input
                className="field-input"
                type="text"
                value={service.required_parts}
                onChange={(e) =>
                  setService({ ...service, required_parts: e.target.value })
                }
                placeholder="Ex.: Display OLED, CI PWM, SSD 480GB"
              />
            </div>

            <div className="field-group col-4">
              <label className="field-label">Valor do serviço (R$)</label>
              <input
                className="field-input"
                type="number"
                step="0.01"
                min="0"
                value={service.service_value}
                onChange={(e) =>
                  setService({ ...service, service_value: e.target.value })
                }
                placeholder="0,00"
              />
            </div>

            <div className="field-group col-4">
              <label className="field-label">Valor das peças (R$)</label>
              <input
                className="field-input"
                type="number"
                step="0.01"
                min="0"
                value={service.parts_value}
                onChange={(e) =>
                  setService({ ...service, parts_value: e.target.value })
                }
                placeholder="0,00"
              />
            </div>

            <div className="field-group col-4">
              <label className="field-label">Valor total (R$ - opcional ajustar)</label>
              <input
                className="field-input"
                type="number"
                step="0.01"
                min="0"
                value={service.total_override}
                onChange={(e) =>
                  setService({ ...service, total_override: e.target.value })
                }
                placeholder={`${(serviceValNum + partsValNum).toFixed(2)} (automático)`}
              />
            </div>

            <div className="col-12">
              <div className="os-total-box">
                <div>
                  <div className="fw-600">Resumo do Orçamento</div>
                  <div className="text-muted" style={{ fontSize: 12.5 }}>
                    Serviço ({formatCurrency(serviceValNum)}) + Peças ({formatCurrency(partsValNum)})
                  </div>
                </div>
                <div className="os-total-amount">{formatCurrency(calculatedTotal)}</div>
              </div>
            </div>

            <div className="field-group col-12">
              <label className="field-label">Observações adicionais</label>
              <textarea
                className="field-textarea"
                style={{ minHeight: 68 }}
                value={service.additional_notes}
                onChange={(e) =>
                  setService({ ...service, additional_notes: e.target.value })
                }
                placeholder="Anotações internas, senhas do aparelho, orientações do cliente..."
              />
            </div>
          </div>
        </div>
      </div>

      {/* 4. Informações Administrativas */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <FileCheck2 size={18} />
            <span>4. Informações Administrativas</span>
          </div>
        </div>
        <div className="card-body">
          <div className="form-grid">
            <div className="field-group col-3">
              <label className="field-label">Número automático da OS</label>
              <input
                className="field-input mono fw-700"
                type="text"
                value={nextOsNumber}
                disabled
              />
            </div>

            <div className="field-group col-3">
              <label className="field-label">Data e horário de entrada</label>
              <input
                className="field-input"
                type="datetime-local"
                value={admin.entry_date}
                onChange={(e) => setAdmin({ ...admin, entry_date: e.target.value })}
              />
            </div>

            <div className="field-group col-2 col-3">
              <label className="field-label">Previsão de entrega</label>
              <input
                className="field-input"
                type="date"
                value={admin.delivery_forecast}
                onChange={(e) =>
                  setAdmin({ ...admin, delivery_forecast: e.target.value })
                }
              />
            </div>

            <div className="field-group col-3">
              <label className="field-label">Técnico responsável</label>
              <select
                className="field-select"
                value={admin.technician_id}
                onChange={(e) =>
                  setAdmin({ ...admin, technician_id: e.target.value })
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

            <div className="field-group col-4">
              <label className="field-label">Status da Ordem de Serviço</label>
              <select
                className="field-select"
                value={admin.status}
                onChange={(e) => setAdmin({ ...admin, status: e.target.value })}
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
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={16} />
              <span>{saving ? 'Salvando Ordem de Serviço...' : 'Salvar e Cadastrar OS'}</span>
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
