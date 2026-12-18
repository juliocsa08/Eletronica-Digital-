import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Cpu,
  Edit,
  Loader2,
  Plus,
  Save,
  Shield,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { PERMISSION_LABELS } from '../../utils/constants';
import { formatDateTime } from '../../utils/formatters';

export default function ConfiguracoesScreen({
  user,
  settings,
  onSettingsUpdated,
  notify,
}) {
  const perms = user?.permissions || {};
  const [activeSubTab, setActiveSubTab] = useState(
    perms.can_manage_settings ? 'empresa' : 'usuarios'
  );
  const [form, setForm] = useState({
    company_name: '',
    company_document: '',
    company_phone: '',
    company_address: '',
    company_email: '',
    logo_data_url: '',
    warranty_terms: '',
    pdf_footer_notes: '',
    default_payment_conditions: '',
    lgpd_dpo_contact: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  // Users management
  const [usersList, setUsersList] = useState([]);
  const [rolePresets, setRolePresets] = useState({});
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [userForm, setUserForm] = useState({
    name: '',
    username: '',
    email: '',
    password: '',
    role: 'atendente',
    active: true,
    permissions: {},
  });

  // Audit logs
  const [auditLogs, setAuditLogs] = useState([]);

  useEffect(() => {
    if (settings) {
      setForm({
        company_name: settings.company_name || '',
        company_document: settings.company_document || '',
        company_phone: settings.company_phone || '',
        company_address: settings.company_address || '',
        company_email: settings.company_email || '',
        logo_data_url: settings.logo_data_url || '',
        warranty_terms: settings.warranty_terms || '',
        pdf_footer_notes: settings.pdf_footer_notes || '',
        default_payment_conditions: settings.default_payment_conditions || '',
        lgpd_dpo_contact: settings.lgpd_dpo_contact || '',
      });
    }
  }, [settings]);

  const loadUsers = useCallback(async () => {
    if (!perms.can_manage_users) return;
    setLoadingUsers(true);
    try {
      const res = await api.getUsers();
      setUsersList(res.users || []);
      setRolePresets(res.rolePresets || {});
    } catch (err) {
      notify('error', err.message);
    } finally {
      setLoadingUsers(false);
    }
  }, [perms.can_manage_users, notify]);

  const loadAudit = useCallback(async () => {
    if (!perms.can_manage_settings) return;
    try {
      const logs = await api.getAuditLogs();
      setAuditLogs(logs);
    } catch {
      // ignore if restricted
    }
  }, [perms.can_manage_settings]);

  useEffect(() => {
    if (activeSubTab === 'usuarios') loadUsers();
    if (activeSubTab === 'lgpd') loadAudit();
  }, [activeSubTab, loadUsers, loadAudit]);

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      notify('error', 'A imagem da logo deve ter no máximo 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({ ...prev, logo_data_url: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await api.updateSettings(form);
      onSettingsUpdated(form);
      notify('success', 'Configurações salvas e aplicadas aos documentos PDF!');
    } catch (err) {
      notify('error', err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const openCreateUser = () => {
    const defaultRole = 'atendente';
    setEditingUser(null);
    setUserForm({
      name: '',
      username: '',
      email: '',
      password: '',
      role: defaultRole,
      active: true,
      permissions: { ...(rolePresets[defaultRole]?.permissions || {}) },
    });
    setUserModalOpen(true);
  };

  const openEditUser = (u) => {
    setEditingUser(u);
    setUserForm({
      name: u.name,
      username: u.username,
      email: u.email || '',
      password: '',
      role: u.role,
      active: u.active,
      permissions: { ...u.permissions },
    });
    setUserModalOpen(true);
  };

  const handleRoleChange = (role) => {
    setUserForm((prev) => ({
      ...prev,
      role,
      permissions: { ...(rolePresets[role]?.permissions || prev.permissions) },
    }));
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    try {
      if (editingUser) {
        await api.updateUser(editingUser.id, userForm);
        notify('success', `Usuário "${userForm.name}" atualizado!`);
      } else {
        if (!userForm.password) {
          notify('error', 'Informe uma senha inicial para o novo usuário.');
          return;
        }
        await api.createUser(userForm);
        notify('success', `Usuário "${userForm.name}" criado!`);
      }
      setUserModalOpen(false);
      loadUsers();
    } catch (err) {
      notify('error', err.message);
    }
  };

  return (
    <div>
      <div className="settings-tabs">
        {perms.can_manage_settings && (
          <button
            type="button"
            className={`settings-tab-btn ${activeSubTab === 'empresa' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('empresa')}
          >
            <Building2 size={16} />
            <span>Empresa, PDF e Termos</span>
          </button>
        )}
        {perms.can_manage_users && (
          <button
            type="button"
            className={`settings-tab-btn ${activeSubTab === 'usuarios' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('usuarios')}
          >
            <Users size={16} />
            <span>Usuários e Permissões</span>
          </button>
        )}
        {perms.can_manage_settings && (
          <button
            type="button"
            className={`settings-tab-btn ${activeSubTab === 'lgpd' ? 'active' : ''}`}
            onClick={() => setActiveSubTab('lgpd')}
          >
            <Shield size={16} />
            <span>Auditoria e Segurança LGPD</span>
          </button>
        )}
      </div>

      {/* Subtab 1: Empresa e PDF */}
      {activeSubTab === 'empresa' && perms.can_manage_settings && (
        <form onSubmit={handleSaveSettings} className="form-stack">
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <Building2 size={18} />
                <span>Identidade da Assistência Técnica</span>
              </div>
            </div>
            <div className="card-body">
              <div className="form-grid">
                <div className="col-12">
                  <label className="field-label mb-2">Logo da Empresa (exibida no sistema e PDF)</label>
                  <div className="logo-upload-area">
                    <div className="logo-preview-box">
                      {form.logo_data_url ? (
                        <img src={form.logo_data_url} alt="Logo" />
                      ) : (
                        <Cpu size={32} color="#64748b" />
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                        <Upload size={15} />
                        <span>Selecionar Logo (PNG/JPG)</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleLogoUpload}
                          style={{ display: 'none' }}
                        />
                      </label>
                      {form.logo_data_url && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm text-danger"
                          onClick={() => setForm({ ...form, logo_data_url: '' })}
                        >
                          <Trash2 size={15} />
                          <span>Remover Logo</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="field-group col-6">
                  <label className="field-label">Nome da Assistência Técnica *</label>
                  <input
                    className="field-input"
                    required
                    value={form.company_name}
                    onChange={(e) =>
                      setForm({ ...form, company_name: e.target.value })
                    }
                  />
                </div>

                <div className="field-group col-3">
                  <label className="field-label">CNPJ ou CPF da Empresa</label>
                  <input
                    className="field-input"
                    value={form.company_document}
                    onChange={(e) =>
                      setForm({ ...form, company_document: e.target.value })
                    }
                  />
                </div>

                <div className="field-group col-3">
                  <label className="field-label">Telefone / WhatsApp Comercial</label>
                  <input
                    className="field-input"
                    value={form.company_phone}
                    onChange={(e) =>
                      setForm({ ...form, company_phone: e.target.value })
                    }
                  />
                </div>

                <div className="field-group col-8">
                  <label className="field-label">Endereço Comercial</label>
                  <input
                    className="field-input"
                    value={form.company_address}
                    onChange={(e) =>
                      setForm({ ...form, company_address: e.target.value })
                    }
                  />
                </div>

                <div className="field-group col-4">
                  <label className="field-label">E-mail Comercial</label>
                  <input
                    className="field-input"
                    type="email"
                    value={form.company_email}
                    onChange={(e) =>
                      setForm({ ...form, company_email: e.target.value })
                    }
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <span>Dados dos Documentos PDF e Termos de Garantia</span>
              </div>
            </div>
            <div className="card-body">
              <div className="form-grid">
                <div className="field-group col-6">
                  <label className="field-label">Condições Padrão de Pagamento (PDF)</label>
                  <input
                    className="field-input"
                    value={form.default_payment_conditions}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        default_payment_conditions: e.target.value,
                      })
                    }
                  />
                </div>

                <div className="field-group col-6">
                  <label className="field-label">Contato do Encarregado LGPD (DPO)</label>
                  <input
                    className="field-input"
                    value={form.lgpd_dpo_contact}
                    onChange={(e) =>
                      setForm({ ...form, lgpd_dpo_contact: e.target.value })
                    }
                  />
                </div>

                <div className="field-group col-12">
                  <label className="field-label">
                    Termos de Garantia e Condições de Serviço (exibidos na ficha PDF)
                  </label>
                  <textarea
                    className="field-textarea"
                    style={{ minHeight: 110 }}
                    value={form.warranty_terms}
                    onChange={(e) =>
                      setForm({ ...form, warranty_terms: e.target.value })
                    }
                  />
                </div>

                <div className="field-group col-12">
                  <label className="field-label">Rodapé Informativo do PDF</label>
                  <input
                    className="field-input"
                    value={form.pdf_footer_notes}
                    onChange={(e) =>
                      setForm({ ...form, pdf_footer_notes: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="form-actions-bar mt-2">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingSettings}
                >
                  <Save size={16} />
                  <span>
                    {savingSettings ? 'Salvando...' : 'Salvar Configurações'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Subtab 2: Usuários e Permissões */}
      {activeSubTab === 'usuarios' && perms.can_manage_users && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <Users size={18} />
              <span>Usuários e Permissões de Acesso</span>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={openCreateUser}
            >
              <Plus size={15} />
              <span>Novo Usuário</span>
            </button>
          </div>

          {loadingUsers ? (
            <div className="loading-box">
              <Loader2 className="spin" size={20} />
              <span>Carregando usuários...</span>
            </div>
          ) : (
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Nome</th>
                    <th>Usuário</th>
                    <th>Perfil</th>
                    <th>Status</th>
                    <th className="text-right">Editar</th>
                  </tr>
                </thead>
                <tbody>
                  {usersList.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div className="fw-600">{u.name}</div>
                        <div className="text-muted" style={{ fontSize: 12 }}>
                          {u.email || 'Sem e-mail'}
                        </div>
                      </td>
                      <td className="mono">{u.username}</td>
                      <td>
                        <span className={`role-badge role-${u.role}`}>
                          {u.role_label}
                        </span>
                      </td>
                      <td>
                        <span className={u.active ? 'text-success fw-600' : 'text-danger fw-600'}>
                          {u.active ? 'Ativo' : 'Desativado'}
                        </span>
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => openEditUser(u)}
                        >
                          <Edit size={15} />
                          <span>Permissões / Editar</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Subtab 3: Auditoria LGPD */}
      {activeSubTab === 'lgpd' && perms.can_manage_settings && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <Shield size={18} />
              <span>Registro de Auditoria e Proteção de Dados (LGPD)</span>
            </div>
          </div>
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Data / Hora</th>
                  <th>Usuário</th>
                  <th>Evento</th>
                  <th>Detalhes</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td>{formatDateTime(log.created_at)}</td>
                    <td className="fw-600">{log.user_name}</td>
                    <td className="mono">{log.event_type}</td>
                    <td>{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Criar / Editar Usuário */}
      {userModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content modal-lg">
            <div className="modal-header">
              <h3>{editingUser ? `Editar ${editingUser.name}` : 'Novo Usuário do Sistema'}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setUserModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveUser}>
              <div className="modal-body">
                <div className="form-grid">
                  <div className="field-group col-6">
                    <label className="field-label">Nome completo *</label>
                    <input
                      className="field-input"
                      required
                      value={userForm.name}
                      onChange={(e) =>
                        setUserForm({ ...userForm, name: e.target.value })
                      }
                    />
                  </div>
                  <div className="field-group col-6">
                    <label className="field-label">Usuário de login *</label>
                    <input
                      className="field-input"
                      required
                      disabled={Boolean(editingUser)}
                      value={userForm.username}
                      onChange={(e) =>
                        setUserForm({ ...userForm, username: e.target.value })
                      }
                    />
                  </div>
                  <div className="field-group col-4">
                    <label className="field-label">E-mail</label>
                    <input
                      className="field-input"
                      type="email"
                      value={userForm.email}
                      onChange={(e) =>
                        setUserForm({ ...userForm, email: e.target.value })
                      }
                    />
                  </div>
                  <div className="field-group col-4">
                    <label className="field-label">
                      {editingUser ? 'Nova senha (opcional)' : 'Senha inicial *'}
                    </label>
                    <input
                      className="field-input"
                      type="password"
                      required={!editingUser}
                      value={userForm.password}
                      onChange={(e) =>
                        setUserForm({ ...userForm, password: e.target.value })
                      }
                    />
                  </div>
                  <div className="field-group col-4">
                    <label className="field-label">Perfil Base</label>
                    <select
                      className="field-select"
                      value={userForm.role}
                      onChange={(e) => handleRoleChange(e.target.value)}
                    >
                      <option value="admin">Administrador</option>
                      <option value="tecnico">Técnico</option>
                      <option value="atendente">Atendente</option>
                    </select>
                  </div>

                  <div className="col-12">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={userForm.active}
                        onChange={(e) =>
                          setUserForm({ ...userForm, active: e.target.checked })
                        }
                      />
                      <span className="fw-600">Conta ativa (pode acessar o sistema)</span>
                    </label>
                  </div>

                  <div className="col-12">
                    <div className="field-label">Permissões Específicas</div>
                    <div className="permissions-grid">
                      {Object.entries(PERMISSION_LABELS).map(([key, label]) => (
                        <label key={key} className="permission-check">
                          <input
                            type="checkbox"
                            checked={Boolean(userForm.permissions?.[key])}
                            onChange={(e) =>
                              setUserForm((prev) => ({
                                ...prev,
                                permissions: {
                                  ...prev.permissions,
                                  [key]: e.target.checked,
                                },
                              }))
                            }
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setUserModalOpen(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary">
                  Salvar Usuário
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
