export const OS_STATUS_LIST = [
  {
    value: 'Recebido',
    label: 'Recebido',
    className: 'status-recebido',
    color: '#334155',
  },
  {
    value: 'Em análise',
    label: 'Em análise',
    className: 'status-em-analise',
    color: '#1d4ed8',
  },
  {
    value: 'Aguardando aprovação',
    label: 'Aguardando aprovação',
    className: 'status-aguardando-aprovacao',
    color: '#b45309',
  },
  {
    value: 'Aguardando peças',
    label: 'Aguardando peças',
    className: 'status-aguardando-pecas',
    color: '#c2410c',
  },
  {
    value: 'Em manutenção',
    label: 'Em manutenção',
    className: 'status-em-manutencao',
    color: '#6d28d9',
  },
  {
    value: 'Concluído',
    label: 'Concluído',
    className: 'status-concluido',
    color: '#0e7490',
  },
  {
    value: 'Pronto para retirada',
    label: 'Pronto para retirada',
    className: 'status-pronto-retirada',
    color: '#047857',
  },
  {
    value: 'Entregue',
    label: 'Entregue',
    className: 'status-entregue',
    color: '#14532d',
  },
  {
    value: 'Cancelado',
    label: 'Cancelado',
    className: 'status-cancelado',
    color: '#b91c1c',
  },
];

export const DEVICE_TYPES = [
  { value: 'celular', label: 'Celular / Smartphone' },
  { value: 'televisão', label: 'Televisão / Smart TV' },
  { value: 'notebook', label: 'Notebook' },
  { value: 'computador', label: 'Computador / Desktop' },
  { value: 'videogame', label: 'Videogame / Console' },
  { value: 'caixa de som', label: 'Caixa de Som / Áudio' },
  { value: 'monitor', label: 'Monitor' },
  { value: 'impressora', label: 'Impressora' },
  { value: 'outros', label: 'Outros Eletrônicos' },
];

export const ACCESSORY_SUGGESTIONS = [
  'Carregador',
  'Fonte',
  'Cabo HDMI',
  'Cabo de força',
  'Controle remoto',
  'Controle / Joystick',
  'Bateria',
  'Capa / Case',
  'Sem acessórios',
];

export const PAYMENT_METHODS = [
  'Pix',
  'Dinheiro',
  'Cartão de Crédito',
  'Cartão de Débito',
  'Outros',
];

export const PERMISSION_LABELS = {
  can_view_dashboard: 'Visualizar Dashboard',
  can_create_os: 'Cadastrar Nova OS',
  can_edit_os: 'Editar Dados da OS',
  can_delete_os: 'Excluir Ordem de Serviço',
  can_edit_diagnosis: 'Atualizar Diagnóstico Técnico',
  can_change_status: 'Alterar Status da OS',
  can_manage_customers: 'Gerenciar Clientes',
  can_view_full_cpf: 'Visualizar CPF completo (LGPD)',
  can_anonymize_lgpd: 'Anonimizar Titular (LGPD)',
  can_view_financial: 'Acessar Aba Financeiro',
  can_register_payments: 'Registrar Pagamentos',
  can_manage_settings: 'Editar Configurações da Empresa',
  can_manage_users: 'Gerenciar Usuários e Permissões',
};
