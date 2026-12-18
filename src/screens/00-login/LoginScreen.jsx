import { useState } from 'react';
import { Lock, ShieldCheck, UserCheck, Wrench } from 'lucide-react';
import { api } from '../../services/api';

export default function LoginScreen({ onLoginSuccess, notify }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin123');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      notify('error', 'Informe usuário e senha para continuar.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.login(username.trim(), password);
      onLoginSuccess(res.token, res.user);
      notify('success', `Bem-vindo(a), ${res.user.name}!`);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (user, pass) => {
    setUsername(user);
    setPassword(pass);
  };

  return (
    <div className="login-page">
      <div className="login-hero">
        <div className="login-hero-brand">
          <div className="login-hero-logo-frame">
            <img src="/logo-service.jpg" alt="Eletrônica Digital" />
          </div>
          <div>
            <div className="login-hero-brand-title">
              Eletrônica <span>Digital</span>
            </div>
            <div className="login-hero-brand-sub">
              Assistência Técnica Especializada
            </div>
          </div>
        </div>

        <div className="login-hero-content">
          <h1>Gestão completa para sua Assistência Técnica de Eletrônicos</h1>
          <p>
            Controle ordens de serviço, diagnósticos, estoque de peças solicitadas,
            pagamentos e fichas profissionais em PDF em um único lugar.
          </p>

          <div className="login-features">
            <div className="login-feature-item">
              <Wrench size={18} />
              <span>Acompanhamento com 9 status e histórico completo de alterações</span>
            </div>
            <div className="login-feature-item">
              <UserCheck size={18} />
              <span>Controle de acesso por perfil (Admin, Técnico e Atendente)</span>
            </div>
            <div className="login-feature-item">
              <ShieldCheck size={18} />
              <span>Proteção de dados pessoais (CPF criptografado) conforme a LGPD</span>
            </div>
          </div>
        </div>

        <div className="login-hero-footer">
          <Lock size={14} />
          <span>Banco de dados local persistente com autenticação por sessão segura</span>
        </div>
      </div>

      <div className="login-form-side">
        <div className="login-card">
          <div className="login-card-brand">
            <img
              src="/logo-service.jpg"
              alt="Eletrônica Digital"
              className="login-card-logo"
            />
            <div>
              <div className="fw-700" style={{ fontSize: 16 }}>Eletrônica Digital</div>
              <div className="text-muted" style={{ fontSize: 12 }}>
                Sistema de Gestão de Ordens de Serviço
              </div>
            </div>
          </div>

          <div className="login-card-header">
            <h2>Entrar no Sistema</h2>
            <p>Acesse com suas credenciais de colaborador</p>
          </div>

          <form onSubmit={handleSubmit} className="form-stack">
            <div className="field-group">
              <label className="field-label" htmlFor="login-username">
                Usuário
              </label>
              <input
                id="login-username"
                className="field-input"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ex.: admin"
                autoComplete="username"
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="login-password">
                Senha
              </label>
              <input
                id="login-password"
                className="field-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Digite sua senha"
                autoComplete="current-password"
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Autenticando...' : 'Acessar Painel'}
            </button>
          </form>

          <div className="login-demo-box">
            <div className="login-demo-title">Perfis de Acesso Cadastrados</div>
            <div className="login-demo-grid">
              <button
                type="button"
                className="login-demo-btn"
                onClick={() => fillDemo('admin', 'admin123')}
              >
                <strong>Admin</strong>
                <span>admin / admin123</span>
              </button>
              <button
                type="button"
                className="login-demo-btn"
                onClick={() => fillDemo('tecnico', 'tec123')}
              >
                <strong>Técnico</strong>
                <span>tecnico / tec123</span>
              </button>
              <button
                type="button"
                className="login-demo-btn"
                onClick={() => fillDemo('atendente', 'atend123')}
              >
                <strong>Atendente</strong>
                <span>atendente / atend123</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
