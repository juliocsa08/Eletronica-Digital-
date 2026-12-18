import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase, OS_STATUSES } from './db.js';
import {
  createAuthMiddleware,
  generateSessionToken,
  hashPassword,
  requirePermission,
  ROLE_PRESETS,
  sanitizeUser,
  verifyPassword,
} from './auth.js';
import {
  encryptSensitive,
  formatCpf,
  formatCustomerForUser,
  hashCpfForLookup,
  normalizeDigits,
} from './lgpd.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3001;

const db = initDatabase();
const app = express();
const requireAuth = createAuthMiddleware(db);

app.use(cors());
app.use(express.json({ limit: '6mb' }));

function logAudit(user, eventType, targetType, targetId, details = '') {
  db.prepare(`
    INSERT INTO audit_logs (user_id, user_name, event_type, target_type, target_id, details)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(user?.id || null, user?.name || 'Sistema', eventType, targetType, String(targetId || ''), details);
}

function generateNextOsNumber() {
  const year = new Date().getFullYear();
  const prefix = `OS-${year}-`;
  const row = db
    .prepare(
      `SELECT os_number FROM service_orders
       WHERE os_number LIKE ?
       ORDER BY id DESC LIMIT 1`
    )
    .get(`${prefix}%`);

  if (!row) {
    return `${prefix}0001`;
  }
  const parts = row.os_number.split('-');
  const lastSeq = parseInt(parts[2] || '0', 10);
  const nextSeq = String((Number.isNaN(lastSeq) ? 0 : lastSeq) + 1).padStart(4, '0');
  return `${prefix}${nextSeq}`;
}

function getOrderPaymentsSummary(orderId) {
  const row = db
    .prepare('SELECT COALESCE(SUM(amount), 0) as paid FROM payments WHERE service_order_id = ?')
    .get(orderId);
  return Number(row?.paid || 0);
}

// ==================== AUTH ====================

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Informe usuário e senha.' });
  }

  const user = db
    .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)')
    .get(String(username).trim());

  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
  }

  if (!user.active) {
    return res.status(403).json({ error: 'Esta conta está desativada.' });
  }

  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    user.id,
    expiresAt
  );

  const sanitized = sanitizeUser(user);
  logAudit(sanitized, 'LOGIN', 'user', user.id, `Login realizado por ${user.username}`);
  res.json({ token, user: sanitized });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(req.authToken);
  logAudit(req.user, 'LOGOUT', 'user', req.user.id, 'Logout realizado');
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// ==================== DASHBOARD ====================

app.get('/api/dashboard', requireAuth, (req, res) => {
  const allOrders = db
    .prepare(`
      SELECT so.*, c.name as customer_name, c.phone as customer_phone,
             d.type as device_type, d.brand as device_brand, d.model as device_model,
             COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.service_order_id = so.id), 0) as paid_amount
      FROM service_orders so
      JOIN customers c ON c.id = so.customer_id
      JOIN devices d ON d.id = so.device_id
      ORDER BY so.created_at DESC, so.id DESC
    `)
    .all();

  const openStatuses = new Set([
    'Recebido',
    'Em análise',
    'Aguardando aprovação',
    'Aguardando peças',
    'Em manutenção',
  ]);
  const inProgressStatuses = new Set(['Em análise', 'Aguardando peças', 'Em manutenção']);
  const completedStatuses = new Set(['Concluído', 'Pronto para retirada']);

  let abertas = 0;
  let em_andamento = 0;
  let aguardando_aprovacao = 0;
  let concluidas = 0;
  let entregues = 0;
  let canceladas = 0;
  let faturamento_total = 0;

  const statusCounts = {};
  for (const s of OS_STATUSES) {
    statusCounts[s] = 0;
  }

  for (const os of allOrders) {
    statusCounts[os.status] = (statusCounts[os.status] || 0) + 1;
    if (openStatuses.has(os.status)) abertas++;
    if (inProgressStatuses.has(os.status)) em_andamento++;
    if (os.status === 'Aguardando aprovação') aguardando_aprovacao++;
    if (completedStatuses.has(os.status)) concluidas++;
    if (os.status === 'Entregue') entregues++;
    if (os.status === 'Cancelado') canceladas++;
    if (os.status !== 'Cancelado') {
      faturamento_total += Number(os.total_value || 0);
    }
  }

  const totalRecebido = db
    .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM payments')
    .get().total;

  res.json({
    indicators: {
      total: allOrders.length,
      abertas,
      em_andamento,
      aguardando_aprovacao,
      concluidas,
      entregues,
      canceladas,
      faturamento_total,
      total_recebido: Number(totalRecebido || 0),
    },
    statusCounts,
    recentOrders: allOrders.slice(0, 8),
  });
});

// ==================== TECHNICIANS ====================

app.get('/api/technicians', requireAuth, (req, res) => {
  const rows = db
    .prepare('SELECT id, name, username, role FROM users WHERE active = 1 ORDER BY name ASC')
    .all();
  res.json(rows);
});

// ==================== ORDERS ====================

app.get('/api/orders/next-number', requireAuth, (req, res) => {
  res.json({ os_number: generateNextOsNumber() });
});

app.get('/api/orders', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '').trim();
  const canViewCpf = Boolean(req.user.permissions.can_view_full_cpf);

  const rows = db
    .prepare(`
      SELECT so.*,
             c.name as customer_name, c.phone as customer_phone, c.cpf_encrypted, c.cpf_hash, c.anonymized as customer_anonymized,
             d.type as device_type, d.brand as device_brand, d.model as device_model, d.serial_number,
             COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.service_order_id = so.id), 0) as paid_amount
      FROM service_orders so
      JOIN customers c ON c.id = so.customer_id
      JOIN devices d ON d.id = so.device_id
      ORDER BY so.id DESC
    `)
    .all();

  const qLower = q.toLowerCase();
  const qDigits = normalizeDigits(q);
  const qCpfHash = qDigits.length === 11 ? hashCpfForLookup(qDigits) : '';

  const filtered = rows
    .filter((r) => {
      if (status && status !== 'Todos' && r.status !== status) return false;
      if (!q) return true;

      const customerObj = formatCustomerForUser(
        {
          id: r.customer_id,
          name: r.customer_name,
          phone: r.customer_phone,
          cpf_encrypted: r.cpf_encrypted,
          anonymized: r.customer_anonymized,
        },
        true
      );
      const plainCpfDigits = normalizeDigits(customerObj?.cpf || '');
      const phoneDigits = normalizeDigits(r.customer_phone || '');

      return (
        r.os_number.toLowerCase().includes(qLower) ||
        r.customer_name.toLowerCase().includes(qLower) ||
        r.device_brand.toLowerCase().includes(qLower) ||
        r.device_model.toLowerCase().includes(qLower) ||
        r.device_type.toLowerCase().includes(qLower) ||
        (qDigits && phoneDigits.includes(qDigits)) ||
        (qDigits && plainCpfDigits.includes(qDigits)) ||
        (qCpfHash && r.cpf_hash === qCpfHash)
      );
    })
    .map((r) => {
      const custFormatted = formatCustomerForUser(
        {
          id: r.customer_id,
          name: r.customer_name,
          phone: r.customer_phone,
          cpf_encrypted: r.cpf_encrypted,
          anonymized: r.customer_anonymized,
        },
        canViewCpf
      );
      return {
        ...r,
        customer_cpf: custFormatted.cpf,
        customer_cpf_masked: custFormatted.cpf_masked,
        paid_amount: Number(r.paid_amount || 0),
        pending_amount: Math.max(0, Number(r.total_value || 0) - Number(r.paid_amount || 0)),
      };
    });

  res.json(filtered);
});

app.get('/api/orders/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const row = db
    .prepare(`
      SELECT so.*,
             d.type as device_type, d.brand as device_brand, d.model as device_model,
             d.serial_number, d.accessories, d.physical_condition
      FROM service_orders so
      JOIN devices d ON d.id = so.device_id
      WHERE so.id = ?
    `)
    .get(id);

  if (!row) {
    return res.status(404).json({ error: 'Ordem de Serviço não encontrada.' });
  }

  const customerRow = db.prepare('SELECT * FROM customers WHERE id = ?').get(row.customer_id);
  const customer = formatCustomerForUser(customerRow, req.user.permissions.can_view_full_cpf);

  const payments = db
    .prepare('SELECT * FROM payments WHERE service_order_id = ? ORDER BY payment_date DESC, id DESC')
    .all(id);
  const paidAmount = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const history = db
    .prepare('SELECT * FROM os_history WHERE service_order_id = ? ORDER BY created_at DESC, id DESC')
    .all(id);

  const diagnostics = db
    .prepare('SELECT * FROM diagnostics WHERE service_order_id = ? ORDER BY created_at DESC, id DESC')
    .all(id);

  res.json({
    ...row,
    customer,
    device: {
      id: row.device_id,
      type: row.device_type,
      brand: row.device_brand,
      model: row.device_model,
      serial_number: row.serial_number,
      accessories: row.accessories,
      physical_condition: row.physical_condition,
    },
    payments,
    paid_amount: paidAmount,
    pending_amount: Math.max(0, Number(row.total_value || 0) - paidAmount),
    history,
    diagnostics,
  });
});

app.post('/api/orders', requireAuth, requirePermission('can_create_os'), (req, res) => {
  const { customer, device, service, admin } = req.body || {};

  if (!customer?.name?.trim() || !customer?.phone?.trim()) {
    return res.status(400).json({ error: 'Nome completo e telefone do cliente são obrigatórios.' });
  }
  if (!device?.type?.trim() || !device?.brand?.trim() || !device?.model?.trim()) {
    return res.status(400).json({ error: 'Tipo, marca e modelo do aparelho são obrigatórios.' });
  }
  if (!service?.defect_description?.trim()) {
    return res.status(400).json({ error: 'A descrição do defeito apresentado é obrigatória.' });
  }

  const status = OS_STATUSES.includes(admin?.status) ? admin.status : 'Recebido';
  const serviceValue = Number(service?.service_value || 0);
  const partsValue = Number(service?.parts_value || 0);
  const totalValue =
    service?.total_value !== undefined && service?.total_value !== ''
      ? Number(service.total_value)
      : serviceValue + partsValue;

  try {
    db.exec('BEGIN');

    let customerId = customer.id ? Number(customer.id) : null;
    const cpfDigits = normalizeDigits(customer.cpf || '');
    const cpfHash = cpfDigits ? hashCpfForLookup(cpfDigits) : '';

    if (!customerId && cpfHash) {
      const existingByCpf = db
        .prepare('SELECT id FROM customers WHERE cpf_hash = ? AND anonymized = 0')
        .get(cpfHash);
      if (existingByCpf) {
        customerId = existingByCpf.id;
      }
    }

    if (customerId) {
      db.prepare(`
        UPDATE customers
        SET name = ?, phone = ?, address = ?, email = ?, updated_at = datetime('now', 'localtime')
        WHERE id = ?
      `).run(
        customer.name.trim(),
        customer.phone.trim(),
        customer.address?.trim() || '',
        customer.email?.trim() || '',
        customerId
      );
      if (cpfDigits) {
        db.prepare(`
          UPDATE customers SET cpf_encrypted = ?, cpf_hash = ? WHERE id = ?
        `).run(encryptSensitive(formatCpf(cpfDigits)), cpfHash, customerId);
      }
    } else {
      customerId = db
        .prepare(`
          INSERT INTO customers (name, phone, cpf_encrypted, cpf_hash, address, email, lgpd_consent)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          customer.name.trim(),
          customer.phone.trim(),
          cpfDigits ? encryptSensitive(formatCpf(cpfDigits)) : '',
          cpfHash,
          customer.address?.trim() || '',
          customer.email?.trim() || '',
          customer.lgpd_consent === false ? 0 : 1
        ).lastInsertRowid;
    }

    const deviceId = db
      .prepare(`
        INSERT INTO devices (customer_id, type, brand, model, serial_number, accessories, physical_condition)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        customerId,
        device.type.trim(),
        device.brand.trim(),
        device.model.trim(),
        device.serial_number?.trim() || '',
        device.accessories?.trim() || '',
        device.physical_condition?.trim() || ''
      ).lastInsertRowid;

    const osNumber = generateNextOsNumber();
    const entryDate = admin?.entry_date || new Date().toISOString().slice(0, 16);

    let technicianId = admin?.technician_id ? Number(admin.technician_id) : null;
    let technicianName = admin?.technician_name?.trim() || '';
    if (technicianId && !technicianName) {
      const tech = db.prepare('SELECT name FROM users WHERE id = ?').get(technicianId);
      technicianName = tech?.name || '';
    }

    const orderId = db
      .prepare(`
        INSERT INTO service_orders (
          os_number, customer_id, device_id, defect_description, technical_diagnosis,
          service_to_perform, required_parts, service_value, parts_value, total_value,
          additional_notes, entry_date, delivery_forecast, technician_id, technician_name,
          status, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        osNumber,
        customerId,
        deviceId,
        service.defect_description.trim(),
        service.technical_diagnosis?.trim() || '',
        service.service_to_perform?.trim() || '',
        service.required_parts?.trim() || '',
        serviceValue,
        partsValue,
        totalValue,
        service.additional_notes?.trim() || '',
        entryDate,
        admin?.delivery_forecast || '',
        technicianId,
        technicianName,
        status,
        req.user.id
      ).lastInsertRowid;

    if (service.technical_diagnosis?.trim()) {
      db.prepare(`
        INSERT INTO diagnostics (service_order_id, technician_id, technician_name, diagnosis_text, service_plan, required_parts)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        orderId,
        technicianId || req.user.id,
        technicianName || req.user.name,
        service.technical_diagnosis.trim(),
        service.service_to_perform?.trim() || '',
        service.required_parts?.trim() || ''
      );
    }

    db.prepare(`
      INSERT INTO os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(orderId, req.user.id, req.user.name, 'OS Cadastrada', 'status', '', status);

    db.exec('COMMIT');

    logAudit(req.user, 'CREATE_OS', 'service_order', orderId, `Criada OS ${osNumber}`);
    res.status(201).json({ id: Number(orderId), os_number: osNumber });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: `Erro ao cadastrar Ordem de Serviço: ${err.message}` });
  }
});

app.put('/api/orders/:id', requireAuth, requirePermission('can_edit_os'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM service_orders WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Ordem de Serviço não encontrada.' });
  }

  const body = req.body || {};
  const canEditDiagnosis = Boolean(req.user.permissions.can_edit_diagnosis);

  const nextStatus =
    body.status && OS_STATUSES.includes(body.status) ? body.status : existing.status;
  const nextDiagnosis =
    canEditDiagnosis && body.technical_diagnosis !== undefined
      ? String(body.technical_diagnosis)
      : existing.technical_diagnosis;

  const serviceValue =
    body.service_value !== undefined ? Number(body.service_value) : existing.service_value;
  const partsValue =
    body.parts_value !== undefined ? Number(body.parts_value) : existing.parts_value;
  const totalValue =
    body.total_value !== undefined && body.total_value !== ''
      ? Number(body.total_value)
      : serviceValue + partsValue;

  let technicianId =
    body.technician_id !== undefined
      ? body.technician_id
        ? Number(body.technician_id)
        : null
      : existing.technician_id;
  let technicianName =
    body.technician_name !== undefined ? String(body.technician_name) : existing.technician_name;

  if (technicianId && body.technician_id !== undefined) {
    const tech = db.prepare('SELECT name FROM users WHERE id = ?').get(technicianId);
    if (tech) technicianName = tech.name;
  }

  try {
    db.exec('BEGIN');

    if (body.customer) {
      const cust = body.customer;
      db.prepare(`
        UPDATE customers
        SET name = COALESCE(?, name),
            phone = COALESCE(?, phone),
            address = COALESCE(?, address),
            email = COALESCE(?, email),
            updated_at = datetime('now', 'localtime')
        WHERE id = ?
      `).run(
        cust.name?.trim() || null,
        cust.phone?.trim() || null,
        cust.address !== undefined ? cust.address : null,
        cust.email !== undefined ? cust.email : null,
        existing.customer_id
      );

      if (cust.cpf !== undefined && !String(cust.cpf).includes('*')) {
        const cpfDigits = normalizeDigits(cust.cpf);
        if (cpfDigits) {
          db.prepare('UPDATE customers SET cpf_encrypted = ?, cpf_hash = ? WHERE id = ?').run(
            encryptSensitive(formatCpf(cpfDigits)),
            hashCpfForLookup(cpfDigits),
            existing.customer_id
          );
        }
      }
    }

    if (body.device) {
      const dev = body.device;
      db.prepare(`
        UPDATE devices
        SET type = COALESCE(?, type),
            brand = COALESCE(?, brand),
            model = COALESCE(?, model),
            serial_number = COALESCE(?, serial_number),
            accessories = COALESCE(?, accessories),
            physical_condition = COALESCE(?, physical_condition)
        WHERE id = ?
      `).run(
        dev.type?.trim() || null,
        dev.brand?.trim() || null,
        dev.model?.trim() || null,
        dev.serial_number !== undefined ? dev.serial_number : null,
        dev.accessories !== undefined ? dev.accessories : null,
        dev.physical_condition !== undefined ? dev.physical_condition : null,
        existing.device_id
      );
    }

    db.prepare(`
      UPDATE service_orders
      SET defect_description = ?,
          technical_diagnosis = ?,
          service_to_perform = ?,
          required_parts = ?,
          service_value = ?,
          parts_value = ?,
          total_value = ?,
          additional_notes = ?,
          entry_date = ?,
          delivery_forecast = ?,
          technician_id = ?,
          technician_name = ?,
          status = ?,
          updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `).run(
      body.defect_description !== undefined
        ? String(body.defect_description)
        : existing.defect_description,
      nextDiagnosis,
      body.service_to_perform !== undefined
        ? String(body.service_to_perform)
        : existing.service_to_perform,
      body.required_parts !== undefined ? String(body.required_parts) : existing.required_parts,
      serviceValue,
      partsValue,
      totalValue,
      body.additional_notes !== undefined
        ? String(body.additional_notes)
        : existing.additional_notes,
      body.entry_date !== undefined ? String(body.entry_date) : existing.entry_date,
      body.delivery_forecast !== undefined
        ? String(body.delivery_forecast)
        : existing.delivery_forecast,
      technicianId,
      technicianName,
      nextStatus,
      id
    );

    const insertHist = db.prepare(`
      INSERT INTO os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    if (nextStatus !== existing.status) {
      insertHist.run(
        id,
        req.user.id,
        req.user.name,
        'Alteração de Status',
        'status',
        existing.status,
        nextStatus
      );
    }

    if (nextDiagnosis !== existing.technical_diagnosis) {
      insertHist.run(
        id,
        req.user.id,
        req.user.name,
        'Atualização de Diagnóstico',
        'technical_diagnosis',
        existing.technical_diagnosis || '(vazio)',
        nextDiagnosis
      );
      if (nextDiagnosis.trim()) {
        db.prepare(`
          INSERT INTO diagnostics (service_order_id, technician_id, technician_name, diagnosis_text, service_plan, required_parts)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(
          id,
          req.user.id,
          req.user.name,
          nextDiagnosis.trim(),
          body.service_to_perform ?? existing.service_to_perform,
          body.required_parts ?? existing.required_parts
        );
      }
    }

    if (Number(totalValue) !== Number(existing.total_value)) {
      insertHist.run(
        id,
        req.user.id,
        req.user.name,
        'Atualização de Valores',
        'total_value',
        `R$ ${Number(existing.total_value).toFixed(2)}`,
        `R$ ${Number(totalValue).toFixed(2)}`
      );
    }

    if (
      nextStatus === existing.status &&
      nextDiagnosis === existing.technical_diagnosis &&
      Number(totalValue) === Number(existing.total_value)
    ) {
      insertHist.run(
        id,
        req.user.id,
        req.user.name,
        'Dados da OS atualizados',
        'geral',
        '',
        'Informações editadas'
      );
    }

    db.exec('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: `Erro ao atualizar OS: ${err.message}` });
  }
});

app.patch('/api/orders/:id/status', requireAuth, requirePermission('can_change_status'), (req, res) => {
  const id = Number(req.params.id);
  const { status, note } = req.body || {};
  if (!OS_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Status inválido.' });
  }
  const existing = db.prepare('SELECT id, status, os_number FROM service_orders WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Ordem de Serviço não encontrada.' });
  }

  db.prepare(`
    UPDATE service_orders SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?
  `).run(status, id);

  db.prepare(`
    INSERT INTO os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.user.id,
    req.user.name,
    note ? `Alteração de Status (${note})` : 'Alteração de Status',
    'status',
    existing.status,
    status
  );

  res.json({ ok: true, status });
});

app.post('/api/orders/:id/notes', requireAuth, requirePermission('can_edit_os'), (req, res) => {
  const id = Number(req.params.id);
  const { note } = req.body || {};
  if (!note?.trim()) {
    return res.status(400).json({ error: 'Digite uma observação.' });
  }
  const existing = db.prepare('SELECT id, additional_notes FROM service_orders WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'OS não encontrada.' });
  }

  const stamp = new Date().toLocaleString('pt-BR');
  const line = `[${stamp} - ${req.user.name}] ${note.trim()}`;
  const updatedNotes = existing.additional_notes ? `${existing.additional_notes}\n${line}` : line;

  db.prepare(`
    UPDATE service_orders SET additional_notes = ?, updated_at = datetime('now', 'localtime') WHERE id = ?
  `).run(updatedNotes, id);

  db.prepare(`
    INSERT INTO os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user.id, req.user.name, 'Observação Adicionada', 'additional_notes', '', note.trim());

  res.json({ ok: true, additional_notes: updatedNotes });
});

app.post('/api/orders/:id/payments', requireAuth, requirePermission('can_register_payments'), (req, res) => {
  const id = Number(req.params.id);
  const { amount, payment_method, payment_date, notes } = req.body || {};
  const numericAmount = Number(amount);

  if (!numericAmount || numericAmount <= 0) {
    return res.status(400).json({ error: 'Informe um valor de pagamento válido maior que zero.' });
  }
  if (!payment_method) {
    return res.status(400).json({ error: 'Selecione a forma de pagamento.' });
  }

  const order = db.prepare('SELECT id, os_number, total_value FROM service_orders WHERE id = ?').get(id);
  if (!order) {
    return res.status(404).json({ error: 'OS não encontrada.' });
  }

  const alreadyPaid = getOrderPaymentsSummary(id);
  const isPartial = alreadyPaid + numericAmount < Number(order.total_value || 0) ? 1 : 0;
  const dateStr = payment_date || new Date().toISOString().slice(0, 10);

  db.prepare(`
    INSERT INTO payments (service_order_id, amount, payment_method, payment_date, is_partial, notes, created_by, created_by_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    numericAmount,
    payment_method,
    dateStr,
    isPartial,
    notes?.trim() || '',
    req.user.id,
    req.user.name
  );

  db.prepare(`
    INSERT INTO os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.user.id,
    req.user.name,
    'Pagamento Registrado',
    'payments',
    '',
    `R$ ${numericAmount.toFixed(2)} via ${payment_method}${isPartial ? ' (Parcial)' : ' (Quitado)'}`
  );

  logAudit(req.user, 'REGISTER_PAYMENT', 'service_order', id, `R$ ${numericAmount.toFixed(2)} (${payment_method})`);
  res.status(201).json({ ok: true });
});

app.delete('/api/orders/:id', requireAuth, requirePermission('can_delete_os'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, os_number FROM service_orders WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'OS não encontrada.' });
  }
  db.prepare('DELETE FROM service_orders WHERE id = ?').run(id);
  logAudit(req.user, 'DELETE_OS', 'service_order', id, `Excluída ${existing.os_number}`);
  res.json({ ok: true });
});

// ==================== CUSTOMERS ====================

app.get('/api/customers', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  const canViewCpf = Boolean(req.user.permissions.can_view_full_cpf);

  const rows = db
    .prepare(`
      SELECT c.*,
             COUNT(DISTINCT so.id) as os_count,
             COALESCE(SUM(CASE WHEN so.status != 'Cancelado' THEN so.total_value ELSE 0 END), 0) as total_billed
      FROM customers c
      LEFT JOIN service_orders so ON so.customer_id = c.id
      GROUP BY c.id
      ORDER BY c.name ASC
    `)
    .all();

  const qLower = q.toLowerCase();
  const qDigits = normalizeDigits(q);
  const qCpfHash = qDigits.length === 11 ? hashCpfForLookup(qDigits) : '';

  const result = rows
    .filter((row) => {
      if (!q) return true;
      const fullObj = formatCustomerForUser(row, true);
      const cpfDigits = normalizeDigits(fullObj.cpf);
      const phoneDigits = normalizeDigits(row.phone);
      return (
        row.name.toLowerCase().includes(qLower) ||
        (row.email || '').toLowerCase().includes(qLower) ||
        (qDigits && phoneDigits.includes(qDigits)) ||
        (qDigits && cpfDigits.includes(qDigits)) ||
        (qCpfHash && row.cpf_hash === qCpfHash)
      );
    })
    .map((row) => ({
      ...formatCustomerForUser(row, canViewCpf),
      os_count: Number(row.os_count || 0),
      total_billed: Number(row.total_billed || 0),
    }));

  res.json(result);
});

app.get('/api/customers/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!row) {
    return res.status(404).json({ error: 'Cliente não encontrado.' });
  }

  const orders = db
    .prepare(`
      SELECT so.*, d.type as device_type, d.brand as device_brand, d.model as device_model,
             COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.service_order_id = so.id), 0) as paid_amount
      FROM service_orders so
      JOIN devices d ON d.id = so.device_id
      WHERE so.customer_id = ?
      ORDER BY so.id DESC
    `)
    .all(id);

  const devices = db.prepare('SELECT * FROM devices WHERE customer_id = ? ORDER BY id DESC').all(id);

  res.json({
    customer: formatCustomerForUser(row, req.user.permissions.can_view_full_cpf),
    orders,
    devices,
  });
});

app.post('/api/customers', requireAuth, requirePermission('can_manage_customers'), (req, res) => {
  const { name, phone, cpf, address, email, lgpd_consent, notes } = req.body || {};
  if (!name?.trim() || !phone?.trim()) {
    return res.status(400).json({ error: 'Nome e telefone são obrigatórios.' });
  }

  const cpfDigits = normalizeDigits(cpf || '');
  const cpfHash = cpfDigits ? hashCpfForLookup(cpfDigits) : '';

  if (cpfHash) {
    const duplicate = db
      .prepare('SELECT id FROM customers WHERE cpf_hash = ? AND anonymized = 0')
      .get(cpfHash);
    if (duplicate) {
      return res.status(409).json({ error: 'Já existe um cliente cadastrado com este CPF.' });
    }
  }

  const id = db
    .prepare(`
      INSERT INTO customers (name, phone, cpf_encrypted, cpf_hash, address, email, lgpd_consent, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      name.trim(),
      phone.trim(),
      cpfDigits ? encryptSensitive(formatCpf(cpfDigits)) : '',
      cpfHash,
      address?.trim() || '',
      email?.trim() || '',
      lgpd_consent === false ? 0 : 1,
      notes?.trim() || ''
    ).lastInsertRowid;

  logAudit(req.user, 'CREATE_CUSTOMER', 'customer', id, `Cliente cadastrado: ${name.trim()}`);
  res.status(201).json({ id: Number(id) });
});

app.put('/api/customers/:id', requireAuth, requirePermission('can_manage_customers'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Cliente não encontrado.' });
  }

  const { name, phone, cpf, address, email, lgpd_consent, notes } = req.body || {};
  if (!name?.trim() || !phone?.trim()) {
    return res.status(400).json({ error: 'Nome e telefone são obrigatórios.' });
  }

  db.prepare(`
    UPDATE customers
    SET name = ?, phone = ?, address = ?, email = ?, lgpd_consent = ?, notes = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    name.trim(),
    phone.trim(),
    address?.trim() || '',
    email?.trim() || '',
    lgpd_consent === false ? 0 : 1,
    notes?.trim() || '',
    id
  );

  if (cpf !== undefined && !String(cpf).includes('*')) {
    const cpfDigits = normalizeDigits(cpf);
    db.prepare('UPDATE customers SET cpf_encrypted = ?, cpf_hash = ? WHERE id = ?').run(
      cpfDigits ? encryptSensitive(formatCpf(cpfDigits)) : '',
      cpfDigits ? hashCpfForLookup(cpfDigits) : '',
      id
    );
  }

  logAudit(req.user, 'UPDATE_CUSTOMER', 'customer', id, `Cliente atualizado: ${name.trim()}`);
  res.json({ ok: true });
});

app.post('/api/customers/:id/anonymize', requireAuth, requirePermission('can_anonymize_lgpd'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, name FROM customers WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Cliente não encontrado.' });
  }

  db.prepare(`
    UPDATE customers
    SET name = ?,
        phone = '(00) 00000-0000',
        cpf_encrypted = '',
        cpf_hash = '',
        address = 'Dados removidos conforme LGPD',
        email = '',
        notes = 'Titular anonimizado via solicitação LGPD',
        anonymized = 1,
        updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(`Titular Anonimizado #${id}`, id);

  logAudit(req.user, 'LGPD_ANONYMIZE', 'customer', id, `Dados pessoais anonimizados (antigo: ${existing.name})`);
  res.json({ ok: true });
});

// ==================== FINANCIAL ====================

app.get('/api/financial', requireAuth, requirePermission('can_view_financial'), (req, res) => {
  const startDate = String(req.query.startDate || '').trim();
  const endDate = String(req.query.endDate || '').trim();
  const paymentMethod = String(req.query.paymentMethod || '').trim();

  const orders = db
    .prepare(`
      SELECT so.id, so.os_number, so.status, so.service_value, so.parts_value, so.total_value, so.entry_date,
             c.name as customer_name, c.phone as customer_phone,
             d.brand as device_brand, d.model as device_model,
             COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.service_order_id = so.id), 0) as paid_amount
      FROM service_orders so
      JOIN customers c ON c.id = so.customer_id
      JOIN devices d ON d.id = so.device_id
      WHERE so.status != 'Cancelado'
      ORDER BY so.entry_date DESC
    `)
    .all();

  const filteredOrders = orders.filter((o) => {
    const d = (o.entry_date || '').slice(0, 10);
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    return true;
  });

  const payments = db
    .prepare(`
      SELECT p.*, so.os_number, so.total_value as os_total, c.name as customer_name
      FROM payments p
      JOIN service_orders so ON so.id = p.service_order_id
      JOIN customers c ON c.id = so.customer_id
      ORDER BY p.payment_date DESC, p.id DESC
    `)
    .all();

  const filteredPayments = payments.filter((p) => {
    const d = (p.payment_date || '').slice(0, 10);
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    if (paymentMethod && paymentMethod !== 'Todos' && p.payment_method !== paymentMethod) return false;
    return true;
  });

  const totalServicesValue = filteredOrders.reduce((s, o) => s + Number(o.total_value || 0), 0);
  const totalReceived = filteredPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
  const totalPending = filteredOrders.reduce(
    (s, o) => s + Math.max(0, Number(o.total_value || 0) - Number(o.paid_amount || 0)),
    0
  );

  const partialOrders = filteredOrders
    .filter((o) => Number(o.paid_amount) > 0 && Number(o.paid_amount) < Number(o.total_value))
    .map((o) => ({
      ...o,
      pending_amount: Math.max(0, Number(o.total_value) - Number(o.paid_amount)),
    }));

  const pendingOrders = filteredOrders
    .filter((o) => Number(o.paid_amount) < Number(o.total_value))
    .map((o) => ({
      ...o,
      pending_amount: Math.max(0, Number(o.total_value) - Number(o.paid_amount)),
    }));

  const methodTotals = {
    Pix: 0,
    Dinheiro: 0,
    'Cartão de Crédito': 0,
    'Cartão de Débito': 0,
    Outros: 0,
  };
  for (const p of filteredPayments) {
    const key = methodTotals[p.payment_method] !== undefined ? p.payment_method : 'Outros';
    methodTotals[key] += Number(p.amount || 0);
  }

  const byPeriodMap = new Map();
  for (const p of filteredPayments) {
    const dateKey = (p.payment_date || '').slice(0, 10);
    byPeriodMap.set(dateKey, (byPeriodMap.get(dateKey) || 0) + Number(p.amount || 0));
  }
  const revenueByDate = Array.from(byPeriodMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, amount]) => ({ date, amount }));

  const completedServicesCount = filteredOrders.filter((o) =>
    ['Concluído', 'Pronto para retirada', 'Entregue'].includes(o.status)
  ).length;

  res.json({
    summary: {
      total_orders: filteredOrders.length,
      completed_services_count: completedServicesCount,
      total_services_value: totalServicesValue,
      total_received: totalReceived,
      total_pending: totalPending,
      partial_count: partialOrders.length,
    },
    methodTotals,
    partialOrders,
    pendingOrders,
    payments: filteredPayments,
    revenueByDate,
  });
});

// ==================== SETTINGS & USERS ====================

app.get('/api/settings', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  res.json(row || {});
});

app.put('/api/settings', requireAuth, requirePermission('can_manage_settings'), (req, res) => {
  const {
    company_name,
    company_document,
    company_phone,
    company_address,
    company_email,
    logo_data_url,
    warranty_terms,
    pdf_footer_notes,
    default_payment_conditions,
    lgpd_dpo_contact,
  } = req.body || {};

  if (!company_name?.trim()) {
    return res.status(400).json({ error: 'O nome da assistência técnica é obrigatório.' });
  }

  db.prepare(`
    UPDATE settings
    SET company_name = ?,
        company_document = ?,
        company_phone = ?,
        company_address = ?,
        company_email = ?,
        logo_data_url = ?,
        warranty_terms = ?,
        pdf_footer_notes = ?,
        default_payment_conditions = ?,
        lgpd_dpo_contact = ?,
        updated_at = datetime('now', 'localtime')
    WHERE id = 1
  `).run(
    company_name.trim(),
    company_document?.trim() || '',
    company_phone?.trim() || '',
    company_address?.trim() || '',
    company_email?.trim() || '',
    logo_data_url || '',
    warranty_terms || '',
    pdf_footer_notes || '',
    default_payment_conditions || '',
    lgpd_dpo_contact?.trim() || ''
  );

  logAudit(req.user, 'UPDATE_SETTINGS', 'settings', 1, 'Configurações da empresa atualizadas');
  res.json({ ok: true });
});

app.get('/api/users', requireAuth, requirePermission('can_manage_users'), (req, res) => {
  const rows = db.prepare('SELECT * FROM users ORDER BY id ASC').all();
  res.json({
    users: rows.map(sanitizeUser),
    rolePresets: ROLE_PRESETS,
  });
});

app.post('/api/users', requireAuth, requirePermission('can_manage_users'), (req, res) => {
  const { name, username, email, password, role, permissions, active } = req.body || {};
  if (!name?.trim() || !username?.trim() || !password) {
    return res.status(400).json({ error: 'Nome, usuário e senha são obrigatórios.' });
  }
  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)')
    .get(username.trim());
  if (existing) {
    return res.status(409).json({ error: 'Este nome de usuário já está em uso.' });
  }

  const validRole = ROLE_PRESETS[role] ? role : 'atendente';
  const permObj = permissions || ROLE_PRESETS[validRole].permissions;

  const id = db
    .prepare(`
      INSERT INTO users (name, username, email, password_hash, role, permissions_json, active)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      name.trim(),
      username.trim().toLowerCase(),
      email?.trim() || '',
      hashPassword(password),
      validRole,
      JSON.stringify(permObj),
      active === false ? 0 : 1
    ).lastInsertRowid;

  logAudit(req.user, 'CREATE_USER', 'user', id, `Criado usuário ${username.trim()} (${validRole})`);
  res.status(201).json({ id: Number(id) });
});

app.put('/api/users/:id', requireAuth, requirePermission('can_manage_users'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Usuário não encontrado.' });
  }

  const { name, email, password, role, permissions, active } = req.body || {};
  const validRole = ROLE_PRESETS[role] ? role : existing.role;
  const permJson = permissions ? JSON.stringify(permissions) : existing.permissions_json;

  db.prepare(`
    UPDATE users
    SET name = ?, email = ?, role = ?, permissions_json = ?, active = ?
    WHERE id = ?
  `).run(
    name?.trim() || existing.name,
    email !== undefined ? email.trim() : existing.email,
    validRole,
    permJson,
    active === undefined ? existing.active : active ? 1 : 0,
    id
  );

  if (password && password.trim()) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
  }

  logAudit(req.user, 'UPDATE_USER', 'user', id, `Atualizado usuário ${existing.username}`);
  res.json({ ok: true });
});

app.get('/api/audit-logs', requireAuth, requirePermission('can_manage_settings'), (req, res) => {
  const rows = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 60').all();
  res.json(rows);
});

// Serve built frontend in production if dist exists
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`TechOS Pro API rodando em http://localhost:${PORT}`);
});
