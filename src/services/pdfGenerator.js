import { jsPDF } from 'jspdf';
import { formatCurrency, formatDateOnly, formatDateTime } from '../utils/formatters';

export function generateOsPdf(order, settings = {}) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = 14;

  const ensurePageSpace = (needed = 20) => {
    if (y + needed > pageHeight - 18) {
      doc.addPage();
      y = 16;
    }
  };

  // Header: Company Logo + Info + OS Box
  let textStartX = margin;
  if (settings.logo_data_url) {
    try {
      const format = settings.logo_data_url.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(settings.logo_data_url, format, margin, y, 22, 22);
      textStartX = margin + 26;
    } catch {
      textStartX = margin;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.company_name || 'Eletrônica Digital', textStartX, y + 5, {
    maxWidth: 105,
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const companyLines = [
    settings.company_document ? `CNPJ/CPF: ${settings.company_document}` : '',
    settings.company_phone ? `Tel/WhatsApp: ${settings.company_phone}` : '',
    settings.company_address || '',
    settings.company_email || '',
  ].filter(Boolean);
  doc.text(companyLines, textStartX, y + 11, { maxWidth: 105 });

  // OS Badge Box on Top Right
  const boxW = 54;
  const boxX = pageWidth - margin - boxW;
  doc.setDrawColor(15, 23, 42);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(boxX, y, boxW, 24, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('ORDEM DE SERVIÇO', boxX + boxW / 2, y + 5.5, { align: 'center' });

  doc.setFontSize(12.5);
  doc.setTextColor(37, 99, 235);
  doc.text(order.os_number || '', boxX + boxW / 2, y + 12.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(`Status: ${order.status}`, boxX + boxW / 2, y + 18, { align: 'center' });
  doc.text(`Entrada: ${formatDateTime(order.entry_date)}`, boxX + boxW / 2, y + 22, {
    align: 'center',
  });

  y += 29;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(margin, y, pageWidth - margin, y);
  y += 5;

  const drawSectionHeader = (title) => {
    ensurePageSpace(16);
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.rect(margin, y, contentWidth, 6.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(title.toUpperCase(), margin + 3, y + 4.4);
    y += 9;
  };

  const drawTextBlock = (label, value) => {
    const cleanVal = value ? String(value) : '—';
    const lines = doc.splitTextToSize(cleanVal, contentWidth - 4);
    const needed = 5 + lines.length * 4.2 + 2;
    ensurePageSpace(needed);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`${label}:`, margin + 2, y);
    y += 4.2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(lines, margin + 2, y);
    y += lines.length * 4.2 + 3;
  };

  // 1. Dados do Cliente
  drawSectionHeader('Dados do Cliente');
  const cust = order.customer || {};
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('Nome:', margin + 2, y);
  doc.setFont('helvetica', 'normal');
  doc.text(cust.name || '—', margin + 16, y);

  doc.setFont('helvetica', 'bold');
  doc.text('CPF:', margin + 108, y);
  doc.setFont('helvetica', 'normal');
  doc.text(cust.cpf || '—', margin + 118, y);
  y += 5.2;

  doc.setFont('helvetica', 'bold');
  doc.text('Telefone:', margin + 2, y);
  doc.setFont('helvetica', 'normal');
  doc.text(cust.phone || '—', margin + 19, y);

  doc.setFont('helvetica', 'bold');
  doc.text('E-mail:', margin + 108, y);
  doc.setFont('helvetica', 'normal');
  doc.text(cust.email || '—', margin + 122, y);
  y += 5.2;

  doc.setFont('helvetica', 'bold');
  doc.text('Endereço:', margin + 2, y);
  doc.setFont('helvetica', 'normal');
  const addrLines = doc.splitTextToSize(cust.address || '—', contentWidth - 22);
  doc.text(addrLines, margin + 20, y);
  y += addrLines.length * 4.2 + 4;

  // 2. Dados do Aparelho
  drawSectionHeader('Dados do Aparelho');
  const dev = order.device || {};
  doc.setFont('helvetica', 'bold');
  doc.text('Tipo:', margin + 2, y);
  doc.setFont('helvetica', 'normal');
  doc.text(String(dev.type || order.device_type || '—').toUpperCase(), margin + 14, y);

  doc.setFont('helvetica', 'bold');
  doc.text('Marca:', margin + 62, y);
  doc.setFont('helvetica', 'normal');
  doc.text(dev.brand || order.device_brand || '—', margin + 76, y);

  doc.setFont('helvetica', 'bold');
  doc.text('Modelo:', margin + 120, y);
  doc.setFont('helvetica', 'normal');
  doc.text(dev.model || order.device_model || '—', margin + 135, y);
  y += 5.2;

  doc.setFont('helvetica', 'bold');
  doc.text('Nº de Série:', margin + 2, y);
  doc.setFont('helvetica', 'normal');
  doc.text(dev.serial_number || '—', margin + 24, y);

  doc.setFont('helvetica', 'bold');
  doc.text('Previsão Entrega:', margin + 108, y);
  doc.setFont('helvetica', 'normal');
  doc.text(formatDateOnly(order.delivery_forecast), margin + 138, y);
  y += 5.5;

  drawTextBlock('Acessórios Recebidos', dev.accessories);
  drawTextBlock('Estado Físico na Entrada', dev.physical_condition);

  // 3. Defeito, Diagnóstico e Serviço
  drawSectionHeader('Avaliação Técnica e Serviço');
  drawTextBlock('Defeito Informado pelo Cliente', order.defect_description);
  drawTextBlock('Diagnóstico Técnico', order.technical_diagnosis);
  drawTextBlock('Serviço Solicitado / Executado', order.service_to_perform);
  if (order.required_parts) {
    drawTextBlock('Peças Necessárias', order.required_parts);
  }
  if (order.technician_name) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('Técnico Responsável:', margin + 2, y);
    doc.setFont('helvetica', 'normal');
    doc.text(order.technician_name, margin + 38, y);
    y += 6;
  }

  // 4. Valores e Condições de Pagamento
  drawSectionHeader('Valores e Condições de Pagamento');
  ensurePageSpace(24);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y - 2, contentWidth, 14, 'FD');

  const colW = contentWidth / 4;
  const cols = [
    { label: 'Valor Serviço', val: formatCurrency(order.service_value) },
    { label: 'Valor Peças', val: formatCurrency(order.parts_value) },
    { label: 'Valor Total', val: formatCurrency(order.total_value) },
    { label: 'Já Pago / Saldo', val: `${formatCurrency(order.paid_amount)} / ${formatCurrency(order.pending_amount)}` },
  ];
  cols.forEach((col, idx) => {
    const cx = margin + idx * colW + 3;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(col.label, cx, y + 2.5);
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(col.val, cx, y + 8.5);
  });
  y += 16;

  if (settings.default_payment_conditions) {
    drawTextBlock('Condições de Pagamento', settings.default_payment_conditions);
  }

  // 5. Termos e Condições
  if (settings.warranty_terms) {
    drawSectionHeader('Termos de Garantia e Condições de Serviço');
    const termLines = doc.splitTextToSize(settings.warranty_terms, contentWidth - 4);
    ensurePageSpace(termLines.length * 3.8 + 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    doc.text(termLines, margin + 2, y);
    y += termLines.length * 3.8 + 5;
  }

  // 6. Assinaturas
  ensurePageSpace(28);
  y += 12;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.line(margin + 4, y, margin + 78, y);
  doc.line(pageWidth - margin - 78, y, pageWidth - margin - 4, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Cliente: ${cust.name || ''}`, margin + 41, y + 4.5, { align: 'center' });
  doc.text(
    `Responsável Técnico: ${order.technician_name || settings.company_name || ''}`,
    pageWidth - margin - 41,
    y + 4.5,
    { align: 'center' }
  );

  // Footer LGPD
  if (settings.pdf_footer_notes) {
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(settings.pdf_footer_notes, pageWidth / 2, pageHeight - 8, {
      align: 'center',
      maxWidth: contentWidth,
    });
  }

  doc.save(`${order.os_number || 'ordem-de-servico'}.pdf`);
}
