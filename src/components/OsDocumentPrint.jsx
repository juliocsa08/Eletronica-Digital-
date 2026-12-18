import { formatCurrency, formatDateOnly, formatDateTime } from '../utils/formatters';

export default function OsDocumentPrint({ order, settings }) {
  if (!order) return null;
  const cust = order.customer || {};
  const dev = order.device || {};

  return (
    <div id="printable-os-document" className="print-sheet-wrapper">
      <div className="print-doc-header">
        <div className="print-company-block">
          <img
            src={settings?.logo_data_url || '/logo-service.jpg'}
            alt={settings?.company_name || 'Eletrônica Digital'}
            className="print-company-logo"
          />
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 700 }}>
              {settings?.company_name || 'Eletrônica Digital'}
            </h2>
            {settings?.company_document && (
              <div>CNPJ/CPF: {settings.company_document}</div>
            )}
            {settings?.company_phone && <div>Tel/WhatsApp: {settings.company_phone}</div>}
            {settings?.company_address && <div>{settings.company_address}</div>}
            {settings?.company_email && <div>{settings.company_email}</div>}
          </div>
        </div>

        <div className="print-os-badge-box">
          <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b' }}>
            FICHA DE ORDEM DE SERVIÇO
          </div>
          <div className="os-num">{order.os_number}</div>
          <div style={{ marginTop: 4 }}>
            <strong>Status:</strong> {order.status}
          </div>
          <div>
            <strong>Entrada:</strong> {formatDateTime(order.entry_date)}
          </div>
        </div>
      </div>

      <div className="print-section">
        <div className="print-section-title">Dados do Cliente</div>
        <div className="print-section-grid">
          <div>
            <strong>Nome:</strong> {cust.name || '—'}
          </div>
          <div>
            <strong>CPF:</strong> {cust.cpf || '—'}
          </div>
          <div>
            <strong>Telefone / WhatsApp:</strong> {cust.phone || '—'}
          </div>
          <div>
            <strong>E-mail:</strong> {cust.email || '—'}
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <strong>Endereço:</strong> {cust.address || '—'}
          </div>
        </div>
      </div>

      <div className="print-section">
        <div className="print-section-title">Dados do Aparelho</div>
        <div className="print-section-grid">
          <div>
            <strong>Tipo:</strong> {String(dev.type || order.device_type || '—').toUpperCase()}
          </div>
          <div>
            <strong>Marca / Modelo:</strong> {dev.brand || order.device_brand}{' '}
            {dev.model || order.device_model}
          </div>
          <div>
            <strong>Número de Série:</strong> {dev.serial_number || '—'}
          </div>
          <div>
            <strong>Previsão de Entrega:</strong> {formatDateOnly(order.delivery_forecast)}
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <strong>Acessórios Recebidos:</strong> {dev.accessories || 'Nenhum informado'}
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <strong>Estado Físico na Entrada:</strong> {dev.physical_condition || '—'}
          </div>
        </div>
      </div>

      <div className="print-section">
        <div className="print-section-title">Defeito, Diagnóstico e Serviço</div>
        <div className="print-section-full">
          <div style={{ marginBottom: 6 }}>
            <strong>Defeito Informado:</strong> {order.defect_description || '—'}
          </div>
          <div style={{ marginBottom: 6 }}>
            <strong>Diagnóstico Técnico:</strong>{' '}
            {order.technical_diagnosis || 'Aguardando avaliação técnica'}
          </div>
          <div style={{ marginBottom: 6 }}>
            <strong>Serviço Solicitado:</strong> {order.service_to_perform || '—'}
          </div>
          {order.required_parts && (
            <div style={{ marginBottom: 6 }}>
              <strong>Peças Necessárias:</strong> {order.required_parts}
            </div>
          )}
          <div>
            <strong>Técnico Responsável:</strong> {order.technician_name || '—'}
          </div>
        </div>
      </div>

      <div className="print-section">
        <div className="print-section-title">Valores e Condições de Pagamento</div>
        <div className="print-values-row">
          <div>
            <div style={{ fontSize: 10.5, color: '#64748b' }}>Valor do Serviço</div>
            <strong>{formatCurrency(order.service_value)}</strong>
          </div>
          <div>
            <div style={{ fontSize: 10.5, color: '#64748b' }}>Valor das Peças</div>
            <strong>{formatCurrency(order.parts_value)}</strong>
          </div>
          <div>
            <div style={{ fontSize: 10.5, color: '#64748b' }}>Valor Total</div>
            <strong>{formatCurrency(order.total_value)}</strong>
          </div>
          <div>
            <div style={{ fontSize: 10.5, color: '#64748b' }}>Pago / Saldo</div>
            <strong>
              {formatCurrency(order.paid_amount)} / {formatCurrency(order.pending_amount)}
            </strong>
          </div>
        </div>
        {settings?.default_payment_conditions && (
          <div style={{ padding: '6px 12px', borderTop: '1px solid #e2e8f0' }}>
            <strong>Condições de Pagamento:</strong> {settings.default_payment_conditions}
          </div>
        )}
      </div>

      {settings?.warranty_terms && (
        <div className="print-section">
          <div className="print-section-title">Termos e Condições de Serviço</div>
          <div className="print-section-full" style={{ fontSize: 11, whiteSpace: 'pre-wrap' }}>
            {settings.warranty_terms}
          </div>
        </div>
      )}

      <div className="print-signatures">
        <div className="print-sig-line">
          <strong>{cust.name || 'Assinatura do Cliente'}</strong>
          <div>Cliente / Responsável pela Entrega</div>
        </div>
        <div className="print-sig-line">
          <strong>{order.technician_name || settings?.company_name || 'Técnico'}</strong>
          <div>Responsável Técnico</div>
        </div>
      </div>

      {settings?.pdf_footer_notes && (
        <div style={{ marginTop: 18, textAlign: 'center', fontSize: 10.5, color: '#64748b' }}>
          {settings.pdf_footer_notes}
        </div>
      )}
    </div>
  );
}
