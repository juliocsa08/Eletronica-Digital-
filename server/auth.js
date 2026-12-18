import crypto from 'node:crypto';

export const ROLE_PRESETS = {
  admin: {
    label: 'Administrador',
    permissions: {
      can_view_dashboard: true,
      can_create_os: true,
      can_edit_os: true,
      can_delete_os: true,
      can_edit_diagnosis: true,
      can_change_status: true,
      can_manage_customers: true,
      can_view_full_cpf: true,
      can_anonymize_lgpd: true,
      can_view_financial: true,
      can_register_payments: true,
      can_manage_settings: true,
      can_manage_users: true,
    },
  },
  tecnico: {
    label: 'Técnico',
    permissions: {
      can_view_dashboard: true,
      can_create_os: true,
      can_edit_os: true,
      can_delete_os: false,
      can_edit_diagnosis: true,
      can_change_status: true,
      can_manage_customers: true,
      can_view_full_cpf: false,
      can_anonymize_lgpd: false,
      can_view_financial: false,
      can_register_payments: false,
      can_manage_settings: false,
      can_manage_users: false,
    },
  },
  atendente: {
    label: 'Atendente',
    permissions: {
      can_view_dashboard: true,
      can_create_os: true,
      can_edit_os: true,
      can_delete_os: false,
      can_edit_diagnosis: false,
      can_change_status: true,
      can_manage_customers: true,
      can_view_full_cpf: true,
      can_anonymize_lgpd: false,
      can_view_financial: true,
      can_register_payments: true,
      can_manage_settings: false,
      can_manage_users: false,
    },
  },
};

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(String(password), salt, 64);
  if (keyBuffer.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derived);
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function parseUserPermissions(userRow) {
  const preset = ROLE_PRESETS[userRow.role]?.permissions || ROLE_PRESETS.atendente.permissions;
  try {
    const custom = userRow.permissions_json ? JSON.parse(userRow.permissions_json) : {};
    return { ...preset, ...custom };
  } catch {
    return { ...preset };
  }
}

export function sanitizeUser(userRow) {
  if (!userRow) return null;
  return {
    id: userRow.id,
    name: userRow.name,
    username: userRow.username,
    email: userRow.email || '',
    role: userRow.role,
    role_label: ROLE_PRESETS[userRow.role]?.label || userRow.role,
    permissions: parseUserPermissions(userRow),
    active: Boolean(userRow.active),
    created_at: userRow.created_at,
  };
}

export function createAuthMiddleware(db) {
  return function requireAuth(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Sessão não autenticada. Faça login.' });
    }

    const session = db
      .prepare(
        `SELECT s.token, s.expires_at, u.*
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ?`
      )
      .get(token);

    if (!session) {
      return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    }

    if (new Date(session.expires_at).getTime() < Date.now()) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return res.status(401).json({ error: 'Sessão expirada. Faça login novamente.' });
    }

    if (!session.active) {
      return res.status(403).json({ error: 'Usuário desativado pelo administrador.' });
    }

    req.user = sanitizeUser(session);
    req.authToken = token;
    next();
  };
}

export function requirePermission(permissionKey) {
  return function (req, res, next) {
    if (!req.user?.permissions?.[permissionKey]) {
      return res.status(403).json({
        error: 'Você não tem permissão para realizar esta operação.',
      });
    }
    next();
  };
}
