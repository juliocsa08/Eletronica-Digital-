import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, ROLE_PRESETS } from './auth.js';
import { encryptSensitive, hashCpfForLookup, formatCpf } from './lgpd.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, 'database.sqlite');
const DEFAULT_LOGO_PATH = path.join(__dirname, '..', 'public', 'logo-service.jpg');

function getDefaultLogoDataUrl() {
  try {
    if (fs.existsSync(DEFAULT_LOGO_PATH)) {
      const b64 = fs.readFileSync(DEFAULT_LOGO_PATH).toString('base64');
      return `data:image/jpeg;base64,${b64}`;
    }
  } catch {
    // ignore
  }
  return '';
}

export const OS_STATUSES = [
  'Recebido',
  'Em análise',
  'Aguardando aprovação',
  'Aguardando peças',
  'Em manutenção',
  'Concluído',
  'Pronto para retirada',
  'Entregue',
  'Cancelado',
];

export function initDatabase() {
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'atendente',
      permissions_json TEXT DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      cpf_encrypted TEXT DEFAULT '',
      cpf_hash TEXT DEFAULT '',
      address TEXT DEFAULT '',
      email TEXT DEFAULT '',
      lgpd_consent INTEGER NOT NULL DEFAULT 1,
      lgpd_consent_at TEXT DEFAULT (datetime('now', 'localtime')),
      anonymized INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_customers_cpf_hash ON customers(cpf_hash);
    CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);

    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      brand TEXT NOT NULL,
      model TEXT NOT NULL,
      serial_number TEXT DEFAULT '',
      accessories TEXT DEFAULT '',
      physical_condition TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS service_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      os_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL,
      device_id INTEGER NOT NULL,
      defect_description TEXT NOT NULL,
      technical_diagnosis TEXT DEFAULT '',
      service_to_perform TEXT DEFAULT '',
      required_parts TEXT DEFAULT '',
      service_value REAL NOT NULL DEFAULT 0,
      parts_value REAL NOT NULL DEFAULT 0,
      total_value REAL NOT NULL DEFAULT 0,
      additional_notes TEXT DEFAULT '',
      entry_date TEXT NOT NULL,
      delivery_forecast TEXT DEFAULT '',
      technician_id INTEGER,
      technician_name TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Recebido',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
      FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE RESTRICT,
      FOREIGN KEY (technician_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_os_number ON service_orders(os_number);
    CREATE INDEX IF NOT EXISTS idx_os_status ON service_orders(status);

    CREATE TABLE IF NOT EXISTS diagnostics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_order_id INTEGER NOT NULL,
      technician_id INTEGER,
      technician_name TEXT DEFAULT '',
      diagnosis_text TEXT NOT NULL,
      service_plan TEXT DEFAULT '',
      required_parts TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (service_order_id) REFERENCES service_orders(id) ON DELETE CASCADE,
      FOREIGN KEY (technician_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_order_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL,
      payment_date TEXT NOT NULL,
      is_partial INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_by INTEGER,
      created_by_name TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (service_order_id) REFERENCES service_orders(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS os_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_order_id INTEGER NOT NULL,
      user_id INTEGER,
      user_name TEXT NOT NULL,
      action TEXT NOT NULL,
      field_name TEXT DEFAULT '',
      old_value TEXT DEFAULT '',
      new_value TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (service_order_id) REFERENCES service_orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      company_name TEXT NOT NULL,
      company_document TEXT DEFAULT '',
      company_phone TEXT DEFAULT '',
      company_address TEXT DEFAULT '',
      company_email TEXT DEFAULT '',
      logo_data_url TEXT DEFAULT '',
      warranty_terms TEXT DEFAULT '',
      pdf_footer_notes TEXT DEFAULT '',
      default_payment_conditions TEXT DEFAULT '',
      lgpd_dpo_contact TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_name TEXT DEFAULT '',
      event_type TEXT NOT NULL,
      target_type TEXT DEFAULT '',
      target_id TEXT DEFAULT '',
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );
  `);

  seedInitialData(db);
  return db;
}

function seedInitialData(db) {
  const settingsCount = db.prepare('SELECT COUNT(*) as total FROM settings').get().total;
  if (settingsCount === 0) {
    db.prepare(`
      INSERT INTO settings (
        id, company_name, company_document, company_phone, company_address,
        company_email, logo_data_url, warranty_terms, pdf_footer_notes,
        default_payment_conditions, lgpd_dpo_contact
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'Eletrônica Digital',
      '42.815.930/0001-64',
      '(11) 99420-8810',
      'Av. Paulista, 1450 - Loja 12, Bela Vista, São Paulo - SP',
      'contato@eletronicadigital.com.br',
      getDefaultLogoDataUrl(),
      '1. Garantia de 90 (noventa) dias sobre o serviço executado e peças substituídas, conforme Art. 26 do CDC, não cobrindo mau uso, quedas, líquidos ou violação do lacre.\n2. Aparelhos não retirados em até 90 dias após a notificação de conclusão poderão ter cobrança de taxa de guarda ou destinação legal.\n3. O orçamento tem validade de 15 dias corridos.',
      'Eletrônica Digital — Acompanhe o status do seu aparelho apresentando o número desta OS. Protegemos seus dados conforme a LGPD (Lei nº 13.709/2018).',
      'Pix, Dinheiro, Cartão de Débito ou Cartão de Crédito em até 3x sem juros.',
      'privacidade@eletronicadigital.com.br'
    );
  }

  const usersCount = db.prepare('SELECT COUNT(*) as total FROM users').get().total;
  if (usersCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (name, username, email, password_hash, role, permissions_json, active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `);
    insertUser.run(
      'Carlos Eduardo (Admin)',
      'admin',
      'admin@eletronicadigital.com.br',
      hashPassword('admin123'),
      'admin',
      JSON.stringify(ROLE_PRESETS.admin.permissions)
    );
    insertUser.run(
      'Rafael Mendes (Técnico)',
      'tecnico',
      'rafael@eletronicadigital.com.br',
      hashPassword('tec123'),
      'tecnico',
      JSON.stringify(ROLE_PRESETS.tecnico.permissions)
    );
    insertUser.run(
      'Juliana Costa (Atendente)',
      'atendente',
      'juliana@eletronicadigital.com.br',
      hashPassword('atend123'),
      'atendente',
      JSON.stringify(ROLE_PRESETS.atendente.permissions)
    );
  }

  const ordersCount = db.prepare('SELECT COUNT(*) as total FROM service_orders').get().total;
  if (ordersCount === 0) {
    const techUser = db.prepare('SELECT id, name FROM users WHERE username = ?').get('tecnico');
    const adminUser = db.prepare('SELECT id, name FROM users WHERE username = ?').get('admin');

    const insertCustomer = db.prepare(`
      INSERT INTO customers (name, phone, cpf_encrypted, cpf_hash, address, email, lgpd_consent, notes)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?)
    `);

    const c1 = insertCustomer.run(
      'Mariana Almeida Silva',
      '(11) 98765-4321',
      encryptSensitive(formatCpf('39148275012')),
      hashCpfForLookup('39148275012'),
      'Rua Vergueiro, 840, Apto 42 - Liberdade, São Paulo - SP',
      'mariana.silva@email.com',
      'Cliente preferencial, contato via WhatsApp.'
    ).lastInsertRowid;

    const c2 = insertCustomer.run(
      'Lucas Ferreira Santos',
      '(11) 97123-9080',
      encryptSensitive(formatCpf('48291034822')),
      hashCpfForLookup('48291034822'),
      'Rua Augusta, 2100 - Cerqueira César, São Paulo - SP',
      'lucas.ferreira@email.com',
      ''
    ).lastInsertRowid;

    const c3 = insertCustomer.run(
      'Fernanda Oliveira Rocha',
      '(11) 99541-2211',
      encryptSensitive(formatCpf('12938475600')),
      hashCpfForLookup('12938475600'),
      'Alameda Santos, 510 - Jardim Paulista, São Paulo - SP',
      'fernanda.rocha@email.com',
      'Solicitou nota fiscal.'
    ).lastInsertRowid;

    const c4 = insertCustomer.run(
      'Roberto Souza Lima',
      '(11) 96332-1199',
      encryptSensitive(formatCpf('74582910344')),
      hashCpfForLookup('74582910344'),
      'Rua da Consolação, 1290 - Consolação, São Paulo - SP',
      '',
      ''
    ).lastInsertRowid;

    const insertDevice = db.prepare(`
      INSERT INTO devices (customer_id, type, brand, model, serial_number, accessories, physical_condition)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const d1 = insertDevice.run(
      c1,
      'notebook',
      'Dell',
      'Inspiron 15 3520',
      'DL98234XBR',
      'Carregador original 65W, capa neoprene',
      'Pequenos riscos na tampa superior, dobradiça esquerda frouxa.'
    ).lastInsertRowid;

    const d2 = insertDevice.run(
      c2,
      'celular',
      'Apple',
      'iPhone 14 Pro',
      'F2LZN981Q6',
      'Sem acessórios, sem chip SIM',
      'Tela trincada no canto inferior direito, traseira íntegra.'
    ).lastInsertRowid;

    const d3 = insertDevice.run(
      c3,
      'videogame',
      'Sony',
      'PlayStation 5 Slim',
      'PS5SL991204',
      '1 Controle DualSense branco, cabo HDMI, cabo de força',
      'Sem marcas de queda, leve poeira nas entradas de ar.'
    ).lastInsertRowid;

    const d4 = insertDevice.run(
      c4,
      'televisão',
      'Samsung',
      'Smart TV 55" QLED Q60C',
      'SM55Q60C8821',
      'Controle remoto solar, cabo de alimentação',
      'Sem riscos na tela, base intacta.'
    ).lastInsertRowid;

    const insertOs = db.prepare(`
      INSERT INTO service_orders (
        os_number, customer_id, device_id, defect_description, technical_diagnosis,
        service_to_perform, required_parts, service_value, parts_value, total_value,
        additional_notes, entry_date, delivery_forecast, technician_id, technician_name,
        status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const os1 = insertOs.run(
      'OS-2026-0001',
      c1,
      d1,
      'Notebook não carrega a bateria e desliga ao desconectar da tomada. Dobradiça fazendo estalos.',
      'Conector DC Jack oxidado e bateria com células degradadas (saúde em 28%). Reforço necessário na bucha da dobradiça.',
      'Substituição da bateria, limpeza/troca do DC Jack e reparo estrutural da dobradiça.',
      'Bateria Dell 41Wh Original + Conector DC Jack',
      220,
      340,
      560,
      'Cliente autorizou backup preventivo se necessário.',
      '2026-12-12T10:15',
      '2026-12-19',
      techUser?.id || null,
      techUser?.name || 'Rafael Mendes',
      'Em manutenção',
      adminUser?.id || null
    ).lastInsertRowid;

    const os2 = insertOs.run(
      'OS-2026-0002',
      c2,
      d2,
      'Display sem imagem após queda, apenas vibra ao receber notificações.',
      'Módulo OLED danificado internamente. Face ID e placa lógica testados e funcionando normalmente.',
      'Troca do conjunto frontal OLED original e transferência do flex auricular.',
      'Tela OLED iPhone 14 Pro + Vedação IP68',
      280,
      1150,
      1430,
      'Orçamento enviado via WhatsApp em 15/12.',
      '2026-12-15T14:30',
      '2026-12-20',
      techUser?.id || null,
      techUser?.name || 'Rafael Mendes',
      'Aguardando aprovação',
      adminUser?.id || null
    ).lastInsertRowid;

    const os3 = insertOs.run(
      'OS-2026-0003',
      c3,
      d3,
      'Porta HDMI sem sinal na TV após tempestade, cabo fica frouxo.',
      'Pinos internos do conector HDMI amassados e CI retimer HDMI em curto.',
      'Dessoldagem e troca da porta HDMI + substituição do CI Panasonic.',
      'Conector HDMI PS5 + CI Retimer',
      350,
      140,
      490,
      'Testado por 2 horas em 4K 60Hz após reparo.',
      '2026-12-10T09:40',
      '2026-12-16',
      techUser?.id || null,
      techUser?.name || 'Rafael Mendes',
      'Entregue',
      adminUser?.id || null
    ).lastInsertRowid;

    const os4 = insertOs.run(
      'OS-2026-0004',
      c4,
      d4,
      'TV liga, sai som normalmente, mas a imagem fica completamente escura.',
      'Barramento de LEDs do backlight queimado no canal esquerdo.',
      'Substituição completa do kit de barras de LED e calibração da fonte.',
      'Kit Barras LED Samsung 55" Q60C',
      320,
      290,
      610,
      'Aguardando confirmação de pagamento do sinal.',
      '2026-12-17T16:05',
      '2026-12-22',
      techUser?.id || null,
      techUser?.name || 'Rafael Mendes',
      'Pronto para retirada',
      adminUser?.id || null
    ).lastInsertRowid;

    const insertDiag = db.prepare(`
      INSERT INTO diagnostics (service_order_id, technician_id, technician_name, diagnosis_text, service_plan, required_parts)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insertDiag.run(os1, techUser?.id || null, techUser?.name || 'Rafael Mendes', 'Conector DC Jack oxidado e bateria com células degradadas (saúde em 28%).', 'Substituição da bateria e DC Jack', 'Bateria Dell 41Wh + Conector DC Jack');
    insertDiag.run(os2, techUser?.id || null, techUser?.name || 'Rafael Mendes', 'Módulo OLED danificado internamente. Placa lógica íntegra.', 'Troca do conjunto frontal OLED', 'Tela OLED iPhone 14 Pro');
    insertDiag.run(os3, techUser?.id || null, techUser?.name || 'Rafael Mendes', 'Porta HDMI danificada e CI retimer em curto.', 'Troca da porta HDMI e CI Retimer', 'Conector HDMI + CI');
    insertDiag.run(os4, techUser?.id || null, techUser?.name || 'Rafael Mendes', 'Barramento de LEDs queimado.', 'Substituição do kit de LEDs', 'Kit Barras LED');

    const insertPayment = db.prepare(`
      INSERT INTO payments (service_order_id, amount, payment_method, payment_date, is_partial, notes, created_by, created_by_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertPayment.run(os1, 200, 'Pix', '2026-12-13', 1, 'Sinal para encomenda de bateria', adminUser?.id || null, adminUser?.name || 'Admin');
    insertPayment.run(os3, 490, 'Cartão de Crédito', '2026-12-16', 0, 'Pagamento integral na retirada (2x)', adminUser?.id || null, adminUser?.name || 'Admin');
    insertPayment.run(os4, 300, 'Dinheiro', '2026-12-17', 1, 'Adiantamento de 50%', adminUser?.id || null, adminUser?.name || 'Admin');

    const insertHistory = db.prepare(`
      INSERT INTO os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertHistory.run(os1, adminUser?.id || null, adminUser?.name || 'Admin', 'OS Cadastrada', 'status', '', 'Recebido');
    insertHistory.run(os1, techUser?.id || null, techUser?.name || 'Rafael Mendes', 'Alteração de Status', 'status', 'Recebido', 'Em manutenção');
    insertHistory.run(os2, adminUser?.id || null, adminUser?.name || 'Admin', 'OS Cadastrada', 'status', '', 'Recebido');
    insertHistory.run(os2, techUser?.id || null, techUser?.name || 'Rafael Mendes', 'Orçamento enviado ao cliente', 'status', 'Em análise', 'Aguardando aprovação');
    insertHistory.run(os3, adminUser?.id || null, adminUser?.name || 'Admin', 'OS Cadastrada', 'status', '', 'Recebido');
    insertHistory.run(os3, adminUser?.id || null, adminUser?.name || 'Admin', 'Entrega ao Cliente', 'status', 'Pronto para retirada', 'Entregue');
    insertHistory.run(os4, adminUser?.id || null, adminUser?.name || 'Admin', 'OS Cadastrada', 'status', '', 'Recebido');
    insertHistory.run(os4, techUser?.id || null, techUser?.name || 'Rafael Mendes', 'Serviço Concluído', 'status', 'Em manutenção', 'Pronto para retirada');
  }
}
