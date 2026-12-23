import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  CreditCard,
  History,
  Inbox,
  Loader2,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { api } from '../../services/api';
import { DEVICE_TYPES } from '../../utils/constants';
import {
  formatCurrency,
  formatDateOnly,
  formatDateTime,
} from '../../utils/formatters';

const TRACKING_STEPS = [
  { key: 'Recebido', short: 'Recebido', label: 'Aparelho recebido' },
  { key: 'Em análise', short: 'Análise', label: 'Em análise técnica' },
  { key: 'Aguardando aprovação', short: 'Aprovação', label: 'Aguardando aprovação' },
  { key: 'Aguardando peças', short: 'Peças', label: 'Aguardando peças' },
  { key: 'Em manutenção', short: 'Manutenção', label: 'Em manutenção' },
  { key: 'Concluído', short: 'Concluído', label: 'Serviço concluído' },
  { key: 'Pronto para retirada', short: 'Retirada', label: 'Pronto para retirada' },
  { key: 'Entregue', short: 'Entregue', label: 'Entregue' },
];

const STATUS_META = {
  Recebido: {
    icon: Inbox,
    color: '#334155',
    bg: '#f1f5f9',
    border: '#cbd5e1',
    headline: 'Recebemos seu aparelho!',
    description:
      'Sua Ordem de Serviço foi aberta e seu equipamento já está registrado em nossa bancada.',
  },
  'Em análise': {
    icon: Search,
    color: '#1d4ed8',
    bg: '#eff6ff',
    border: '#bfdbfe',
    headline: 'Seu aparelho está em análise técnica',
    description:
      'Nossa equipe está avaliando o equipamento para identificar o defeito e preparar o orçamento.',
  },
  'Aguardando aprovação': {
    icon: AlertCircle,
    color: '#b45309',
    bg: '#fffbeb',
    border: '#fde68a',
    headline: 'Aguardando sua aprovação',
    description:
      'O diagnóstico está pronto! Fale conosco pelo WhatsApp para aprovar o orçamento e autorizar o reparo.',
  },
  'Aguardando peças': {
    icon: Package,
    color: '#c2410c',
    bg: '#fff7ed',
    border: '#fed7aa',
    headline: 'Aguardando chegada de peças',
    description:
      'Já solicitamos as peças necessárias para o reparo. Assim que chegarem, retomaremos o serviço.',
  },
  'Em manutenção': {
    icon: Wrench,
    color: '#6d28d9',
    bg: '#f5f3ff',
    border: '#ddd6fe',
    headline: 'Seu aparelho está em manutenção',
    description:
      'Estamos realizando o reparo técnico com todo cuidado. Em breve passaremos novas atualizações.',
  },
  Concluído: {
    icon: CheckCircle2,
    color: '#0e7490',
    bg: '#ecfeff',
    border: '#a5f3fc',
    headline: 'Reparo concluído!',
    description:
      'O serviço foi finalizado e o aparelho está passando pela conferência final para retirada.',
  },
  'Pronto para retirada': {
    icon: CheckCircle2,
    color: '#047857',
    bg: '#ecfdf5',
    border: '#a7f3d0',
    headline: 'Pronto para retirada!',
    description:
      'Ótima notícia! Seu aparelho já está pronto e liberado para retirada em nossa loja.',
  },
  Entregue: {
    icon: CheckCircle2,
    color: '#14532d',
    bg: '#dcfce7',
    border: '#86efac',
    headline: 'Aparelho entregue',
    description:
      'Esta Ordem de Serviço foi finalizada e o equipamento entregue. Obrigado pela confiança!',
  },
  Cancelado: {
    icon: XCircle,
    color: '#b91c1c',
    bg: '#fef2f2',
    border: '#fecaca',
    headline: 'Ordem de Serviço cancelada',
    description:
      'Esta OS foi cancelada. Caso tenha qualquer dúvida, entre em contato pelo nosso WhatsApp.',
  },
};

function getDeviceTypeLabel(type) {
  const found = DEVICE_TYPES.find((d) => d.value === type);
  return found ? found.label : type || 'Equipamento';
}

function buildShopWhatsappUrl(phone, osNumber, status) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  const waNumber = digits.length <= 11 && !digits.startsWith('55') ? `55${digits}` : digits;
  const text = `Olá! Estou acompanhando minha OS *${osNumber}* (status: ${status}) e gostaria de tirar uma dúvida.`;
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(text)}`;
}

export default function AcompanhamentoOsScreen({ token }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);
  const [showWarranty, setShowWarranty] = useState(false);

  const loadTracking = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const res = await api.getPublicTracking(token);
        setData(res);
        setError('');
        setLastUpdated(new Date());
      } catch (err) {
        if (!data || err.status === 400 || err.status === 404) {
          setError(err.message || 'Link de acompanhamento inválido.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    loadTracking(false);
    const interval = setInterval(() => loadTracking(false), 30000);
    return () => clearInterval(interval);
  }, [loadTracking]);

  useEffect(() => {
    if (data?.order?.os_number) {
      document.title = `${data.order.os_number} — ${data.company?.name || data.company?.company_name || 'Acompanhamento de OS'}`;
    }
  }, [data]);

  if (loading) {
    return (
      <div className="tracking-page">
        <div className="tracking-state-card">
          <Loader2 className="spin" size={30} color="#2563eb" />
          <h2>Carregando status do seu aparelho...</h2>
          <p>Aguarde só um instante.</p>
        </div>
      </div>
    );
  }

  if (error || !data?.order) {
    return (
      <div className="tracking-page">
        <div className="tracking-state-card">
          <div className="tracking-error-icon">
            <AlertCircle size={32} />
          </div>
          <h2>Link inválido ou não encontrado</h2>
          <p>
            {error ||
              'Não localizamos uma Ordem de Serviço para este link. Confira se você abriu o endereço completo enviado no seu WhatsApp.'}
          </p>
        </div>
      </div>
    );
  }

  const { company, order } = data;
  const companyName = company?.company_name || 'Eletrônica Digital';
  const meta = STATUS_META[order.status] || STATUS_META.Recebido;
  const StatusIcon = meta.icon;
  const isCancelled = order.status === 'Cancelado';
  const currentStepIndex = TRACKING_STEPS.findIndex((s) => s.key === order.status);
  const progressPercent = isCancelled
    ? 0
    : currentStepIndex >= 0
      ? Math.round(((currentStepIndex + 1) / TRACKING_STEPS.length) * 100)
      : 12;

  const shopWaUrl = buildShopWhatsappUrl(
    company?.company_phone,
    order.os_number,
    order.status
  );
  const hasValues = order.total_value > 0 || order.paid_amount > 0;
  const updatedTimeLabel = lastUpdated
    ? lastUpdated.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : '';

  return (
    <div className="tracking-page">
      {/* Header com identidade da assistência */}
      <header className="tracking-hero">
        <div className="tracking-container">
          <div className="tracking-hero-top">
            <div className="tracking-brand">
              <div className="tracking-logo-frame">
                <img
                  src={company?.logo_data_url || '/logo-service.jpg'}
                  alt={companyName}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              </div>
              <div>
                <div className="tracking-brand-name">{companyName}</div>
                <div className="tracking-brand-sub">Acompanhamento de Ordem de Serviço</div>
              </div>
            </div>

            <button
              type="button"
              className="tracking-refresh-btn"
              onClick={() => loadTracking(true)}
              disabled={refreshing}
              title="Atualizar status agora"
            >
              <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
              <span>{refreshing ? 'Atualizando...' : 'Atualizar'}</span>
            </button>
          </div>

          <div className="tracking-hero-greeting">
            <div>
              <p className="tracking-hello">
                Olá, <strong>{order.customer_first_name}</strong>!
              </p>
              <h1 className="tracking-device-title">
                {order.device?.brand} {order.device?.model}
              </h1>
            </div>
            <div className="tracking-os-pill">
              <span className="tracking-os-label">OS</span>
              <span className="tracking-os-code">{order.os_number}</span>
            </div>
          </div>

          {updatedTimeLabel && (
            <div className="tracking-updated-hint">
              <Clock size={12} />
              <span>Atualização automática ativa • consultado às {updatedTimeLabel}</span>
            </div>
          )}
        </div>
      </header>

      <main className="tracking-container tracking-main">
        {/* Card principal de status */}
        <section
          className="tracking-card tracking-status-card"
          style={{ borderColor: meta.border }}
        >
          <div className="tracking-status-top">
            <div
              className="tracking-status-icon"
              style={{ background: meta.bg, color: meta.color, borderColor: meta.border }}
            >
              <StatusIcon size={26} />
            </div>
            <div className="tracking-status-text">
              <span
                className="tracking-status-chip"
                style={{ background: meta.bg, color: meta.color }}
              >
                {order.status}
              </span>
              <h2>{meta.headline}</h2>
              <p>{meta.description}</p>
            </div>
          </div>

          <div className="tracking-dates-strip">
            <div className="tracking-date-item">
              <Calendar size={14} />
              <span>
                Entrada: <strong>{formatDateOnly(order.entry_date)}</strong>
              </span>
            </div>
            {order.delivery_forecast && (
              <div className="tracking-date-item">
                <Clock size={14} />
                <span>
                  Previsão: <strong>{formatDateOnly(order.delivery_forecast)}</strong>
                </span>
              </div>
            )}
          </div>

          {order.status === 'Aguardando aprovação' && shopWaUrl && (
            <a
              href={shopWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="tracking-wa-cta"
            >
              <MessageCircle size={18} />
              <span>Aprovar ou tirar dúvidas no WhatsApp</span>
            </a>
          )}
        </section>

        {/* Barra de progresso das etapas */}
        {!isCancelled && (
          <section className="tracking-card">
            <div className="tracking-card-head">
              <h3>Andamento do Serviço</h3>
              <span className="tracking-progress-pct">{progressPercent}%</span>
            </div>

            <div className="tracking-progress-bar">
              <div
                className="tracking-progress-fill"
                style={{ width: `${progressPercent}%`, background: meta.color }}
              />
            </div>

            <ol className="tracking-steps">
              {TRACKING_STEPS.map((step, idx) => {
                const done = currentStepIndex > idx || order.status === 'Entregue';
                const current = currentStepIndex === idx && order.status !== 'Entregue';
                return (
                  <li
                    key={step.key}
                    className={`tracking-step ${done ? 'done' : ''} ${current ? 'current' : ''}`}
                  >
                    <div
                      className="tracking-step-dot"
                      style={
                        current
                          ? { background: meta.color, borderColor: meta.color }
                          : undefined
                      }
                    >
                      {done ? <Check size={12} strokeWidth={3} /> : idx + 1}
                    </div>
                    <span className="tracking-step-label">{step.short}</span>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {/* Dados do Equipamento */}
        <section className="tracking-card">
          <div className="tracking-card-head">
            <div className="tracking-head-title">
              <Cpu size={17} />
              <h3>Dados do Aparelho</h3>
            </div>
          </div>

          <div className="tracking-info-grid">
            <div>
              <span className="tracking-field-label">Tipo</span>
              <span className="tracking-field-value">
                {getDeviceTypeLabel(order.device?.type)}
              </span>
            </div>
            <div>
              <span className="tracking-field-label">Marca</span>
              <span className="tracking-field-value">{order.device?.brand || '—'}</span>
            </div>
            <div>
              <span className="tracking-field-label">Modelo</span>
              <span className="tracking-field-value">{order.device?.model || '—'}</span>
            </div>
            <div>
              <span className="tracking-field-label">Acessórios deixados</span>
              <span className="tracking-field-value">
                {order.device?.accessories || 'Nenhum informado'}
              </span>
            </div>
          </div>

          {order.device?.physical_condition && (
            <div className="tracking-sub-block">
              <span className="tracking-field-label">Estado físico na entrada</span>
              <p>{order.device.physical_condition}</p>
            </div>
          )}
        </section>

        {/* Defeito, Diagnóstico e Serviço */}
        <section className="tracking-card">
          <div className="tracking-card-head">
            <div className="tracking-head-title">
              <Wrench size={17} />
              <h3>Diagnóstico e Serviço</h3>
            </div>
          </div>

          <div className="tracking-sub-block first">
            <span className="tracking-field-label">Defeito relatado</span>
            <p>{order.defect_description || '—'}</p>
          </div>

          {order.technical_diagnosis && (
            <div className="tracking-sub-block highlight">
              <span className="tracking-field-label">Diagnóstico técnico</span>
              <p>{order.technical_diagnosis}</p>
            </div>
          )}

          {order.service_to_perform && (
            <div className="tracking-sub-block">
              <span className="tracking-field-label">Serviço a realizar</span>
              <p>{order.service_to_perform}</p>
            </div>
          )}

          {order.required_parts && (
            <div className="tracking-sub-block">
              <span className="tracking-field-label">Peças utilizadas / solicitadas</span>
              <p>{order.required_parts}</p>
            </div>
          )}
        </section>

        {/* Resumo de Valores */}
        {hasValues && (
          <section className="tracking-card">
            <div className="tracking-card-head">
              <div className="tracking-head-title">
                <CreditCard size={17} />
                <h3>Resumo de Valores</h3>
              </div>
            </div>

            <div className="tracking-values-list">
              <div className="tracking-value-row">
                <span>Mão de obra / Serviço</span>
                <strong>{formatCurrency(order.service_value)}</strong>
              </div>
              <div className="tracking-value-row">
                <span>Peças</span>
                <strong>{formatCurrency(order.parts_value)}</strong>
              </div>
              <div className="tracking-value-row total">
                <span>Valor Total</span>
                <strong>{formatCurrency(order.total_value)}</strong>
              </div>
              {order.paid_amount > 0 && (
                <div className="tracking-value-row paid">
                  <span>Valor Pago</span>
                  <strong>{formatCurrency(order.paid_amount)}</strong>
                </div>
              )}
              {order.pending_amount > 0 && (
                <div className="tracking-value-row pending">
                  <span>Saldo na Retirada</span>
                  <strong>{formatCurrency(order.pending_amount)}</strong>
                </div>
              )}
              {order.total_value > 0 && order.pending_amount === 0 && (
                <div className="tracking-paid-badge">
                  <CheckCircle2 size={15} />
                  <span>Totalmente quitado</span>
                </div>
              )}
            </div>

            {company?.default_payment_conditions && (
              <p className="tracking-payment-note">
                Formas de pagamento: {company.default_payment_conditions}
              </p>
            )}
          </section>
        )}

        {/* Histórico público de atualizações */}
        <section className="tracking-card">
          <div className="tracking-card-head">
            <div className="tracking-head-title">
              <History size={17} />
              <h3>Histórico de Atualizações</h3>
            </div>
          </div>

          {!order.timeline || order.timeline.length === 0 ? (
            <p className="tracking-muted">Nenhuma atualização registrada ainda.</p>
          ) : (
            <div className="tracking-timeline">
              {order.timeline.map((item, index) => (
                <div
                  key={item.id}
                  className={`tracking-timeline-item ${index === 0 ? 'latest' : ''}`}
                >
                  <div className="tracking-timeline-dot" />
                  <div className="tracking-timeline-body">
                    <div className="tracking-timeline-title">
                      {item.field_name === 'status'
                        ? item.new_value || item.action
                        : item.action}
                    </div>
                    {item.field_name === 'technical_diagnosis' && item.new_value && (
                      <div className="tracking-timeline-desc">{item.new_value}</div>
                    )}
                    <div className="tracking-timeline-time">
                      {formatDateTime(item.created_at)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Contato / WhatsApp da loja */}
        <section className="tracking-card tracking-contact-card">
          <div className="tracking-contact-info">
            <h3>Ficou com alguma dúvida?</h3>
            <p>Nossa equipe está pronta para te atender sobre a {order.os_number}.</p>
            {company?.company_phone && (
              <div className="tracking-contact-line">
                <Phone size={14} />
                <span>{company.company_phone}</span>
              </div>
            )}
            {company?.company_address && (
              <div className="tracking-contact-line">
                <MapPin size={14} />
                <span>{company.company_address}</span>
              </div>
            )}
          </div>

          {shopWaUrl && (
            <a
              href={shopWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="tracking-wa-cta"
            >
              <MessageCircle size={18} />
              <span>Falar no WhatsApp</span>
            </a>
          )}
        </section>

        {/* Termos de garantia (recolhível) */}
        {company?.warranty_terms && (
          <section className="tracking-card tracking-warranty-card">
            <button
              type="button"
              className="tracking-warranty-toggle"
              onClick={() => setShowWarranty((v) => !v)}
            >
              <span className="tracking-head-title">
                <ShieldCheck size={16} />
                <span>Termos de Garantia</span>
              </span>
              <span>{showWarranty ? 'Ocultar' : 'Ver termos'}</span>
            </button>
            {showWarranty && (
              <div className="tracking-warranty-body">{company.warranty_terms}</div>
            )}
          </section>
        )}

        <footer className="tracking-footer">
          <ShieldCheck size={13} />
          <span>
            {companyName} • Seus dados pessoais são protegidos conforme a LGPD (Lei nº 13.709/2018).
          </span>
        </footer>
      </main>
    </div>
  );
}
