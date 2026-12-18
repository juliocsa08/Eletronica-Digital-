import { FilePlus2, Menu, ShieldCheck } from 'lucide-react';

const TAB_TITLES = {
  dashboard: {
    title: 'Dashboard',
    subtitle: 'Visão geral das ordens de serviço e indicadores da assistência',
  },
  'nova-os': {
    title: 'Nova Ordem de Serviço',
    subtitle: 'Cadastro completo de entrada do cliente, aparelho e serviço',
  },
  'procurar-os': {
    title: 'Procurar Ordens de Serviço',
    subtitle: 'Pesquisa por número da OS, cliente, CPF, telefone, marca ou modelo',
  },
  'detalhes-os': {
    title: 'Detalhes da Ordem de Serviço',
    subtitle: 'Acompanhamento técnico, histórico, pagamentos e impressão',
  },
  clientes: {
    title: 'Gerenciamento de Clientes',
    subtitle: 'Cadastro, histórico de atendimentos e conformidade LGPD',
  },
  financeiro: {
    title: 'Controle Financeiro',
    subtitle: 'Faturamento, pagamentos recebidos, parciais e pendentes',
  },
  configuracoes: {
    title: 'Configurações do Sistema',
    subtitle: 'Dados da empresa, termos do PDF, usuários e permissões',
  },
};

export default function Header({ activeTab, user, onOpenMobile, onNewOs }) {
  const info = TAB_TITLES[activeTab] || TAB_TITLES.dashboard;

  return (
    <header className="topbar no-print">
      <div className="topbar-left">
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={onOpenMobile}
          aria-label="Abrir menu"
        >
          <Menu size={20} />
        </button>
        <div className="topbar-title-group">
          <h1>{info.title}</h1>
          <p>{info.subtitle}</p>
        </div>
      </div>

      <div className="topbar-actions">
        <span className="lgpd-pill" title="Dados pessoais protegidos com criptografia conforme LGPD">
          <ShieldCheck size={14} />
          <span>LGPD Protegido</span>
        </span>
        {user?.permissions?.can_create_os && activeTab !== 'nova-os' && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onNewOs}>
            <FilePlus2 size={15} />
            <span>Nova OS</span>
          </button>
        )}
      </div>
    </header>
  );
}
