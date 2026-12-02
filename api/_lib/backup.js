// Backup completo, restauração e medição de armazenamento do banco (Supabase).
// Tudo roda no servidor com a service_role (nunca no navegador).
import { getSupabaseEnv, sendEmail, isEmailConfigured, createAdminNotification } from './notifications.js';

/** E-mails da equipe técnica (administradores com papel 'tecnico'); se não houver, usa BACKUP_EMAIL. */
export async function getTechEmails() {
  const { supabaseUrl } = getSupabaseEnv();
  try {
    const r = await fetch(`${supabaseUrl}/rest/v1/admin_users?role=eq.tecnico&select=email`, { headers: headers() });
    const rows = r.ok ? await r.json() : [];
    const emails = (Array.isArray(rows) ? rows : []).map((x) => x.email).filter(Boolean);
    if (emails.length) return emails;
  } catch (e) {
    console.error('Erro ao buscar e-mails da equipe técnica:', e);
  }
  return String(process.env.BACKUP_EMAIL || '').split(',').map((e) => e.trim()).filter(Boolean);
}

/** Aviso só para a equipe técnica: sininho da conta técnica + e-mail técnico. */
export async function notifyTech(title, message) {
  await createAdminNotification({ title, message, type: 'system', audience: 'tecnico' });
  if (!isEmailConfigured()) return;
  for (const to of await getTechEmails()) {
    await sendEmail({
      to,
      subject: `${title} · Chácara Santa Fé`,
      html: `<div style="font-family:Arial,sans-serif;color:#0F2A1F"><h2 style="margin:0 0 8px">${title}</h2><p style="line-height:1.6">${message}</p>
             <p style="color:#777;font-size:12px">Aviso automático para a equipe técnica (Painel &gt; Sistema &amp; Backup).</p></div>`
    }).catch((e) => console.error('Erro ao enviar aviso técnico:', e));
  }
}

// Tabelas incluídas no backup e a coluna usada para identificar cada linha na restauração
export const TABLES = [
  { name: 'booking_requests', key: 'id' },
  { name: 'blocked_dates', key: 'date' },
  { name: 'pending_dates', key: 'date' },
  { name: 'discount_coupons', key: 'id' },
  { name: 'system_settings', key: 'id' },
  { name: 'admin_notifications', key: 'id' },
  { name: 'admin_users', key: 'email' }
];

const PAGE = 1000;           // o Supabase devolve no máximo 1000 linhas por consulta
const RESTORE_BATCH = 500;
const DEFAULT_LIMIT_MB = 500; // plano gratuito do Supabase

function headers(extra = {}) {
  const { supabaseKey } = getSupabaseEnv();
  return { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, 'Content-Type': 'application/json', ...extra };
}

async function fetchAll(table, key) {
  const { supabaseUrl } = getSupabaseEnv();
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const r = await fetch(
      `${supabaseUrl}/rest/v1/${table}?select=*&order=${key}.asc&limit=${PAGE}&offset=${offset}`,
      { headers: headers() }
    );
    if (!r.ok) throw new Error(`Falha ao ler ${table}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    const page = await r.json();
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

/** Gera o backup completo (objeto JSON) com todas as tabelas. */
export async function buildBackup() {
  const data = {};
  const counts = {};
  for (const t of TABLES) {
    data[t.name] = await fetchAll(t.name, t.key);
    counts[t.name] = data[t.name].length;
  }
  return {
    format: 'chacara-santa-fe-backup',
    version: 1,
    created_at: new Date().toISOString(),
    counts,
    total_rows: Object.values(counts).reduce((a, b) => a + b, 0),
    data
  };
}

export function backupFilename(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  // horário de Brasília (UTC-3) para o nome do arquivo
  const d = new Date(date.getTime() - 3 * 3600 * 1000);
  return `backup-chacara-santa-fe-${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}_${p(d.getUTCHours())}h${p(d.getUTCMinutes())}.json`;
}

/**
 * Restaura um backup: insere de volta as linhas que faltam e atualiza as existentes
 * (não apaga dados que foram criados depois do backup).
 */
export async function restoreBackup(backup) {
  if (!backup || backup.format !== 'chacara-santa-fe-backup' || typeof backup.data !== 'object') {
    throw new Error('Arquivo inválido: não é um backup da plataforma Chácara Santa Fé.');
  }
  const { supabaseUrl } = getSupabaseEnv();
  const result = {};
  for (const t of TABLES) {
    const rows = Array.isArray(backup.data[t.name]) ? backup.data[t.name] : [];
    let done = 0;
    for (let i = 0; i < rows.length; i += RESTORE_BATCH) {
      const batch = rows.slice(i, i + RESTORE_BATCH);
      const r = await fetch(`${supabaseUrl}/rest/v1/${t.name}?on_conflict=${t.key}`, {
        method: 'POST',
        headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(batch)
      });
      if (!r.ok) {
        throw new Error(`Falha ao restaurar ${t.name} (restaurado ${done} de ${rows.length}): ${(await r.text()).slice(0, 300)}`);
      }
      done += batch.length;
    }
    result[t.name] = done;
  }
  return result;
}

/** Tamanho do banco e de cada tabela, com o número de linhas. */
export async function getUsage() {
  const { supabaseUrl } = getSupabaseEnv();
  const r = await fetch(`${supabaseUrl}/rest/v1/rpc/db_usage`, { method: 'POST', headers: headers(), body: '{}' });
  if (!r.ok) throw new Error(`Falha ao medir o banco (rode o arquivo supabase/sistema-backup.sql): ${(await r.text()).slice(0, 200)}`);
  const usage = await r.json();

  const rows = {};
  for (const t of TABLES) {
    const c = await fetch(`${supabaseUrl}/rest/v1/${t.name}?select=${t.key}&limit=1`, {
      headers: headers({ Prefer: 'count=exact' })
    });
    const range = c.headers.get('content-range') || '';
    rows[t.name] = Number(range.split('/')[1]) || 0;
  }

  const limitMb = Number(process.env.DB_LIMIT_MB) || DEFAULT_LIMIT_MB;
  const limitBytes = limitMb * 1024 * 1024;
  return {
    used_bytes: usage.database_bytes,
    limit_bytes: limitBytes,
    percent: Math.round((usage.database_bytes / limitBytes) * 1000) / 10,
    tables: (usage.tables || []).map((t) => ({ ...t, rows: rows[t.table] ?? null })),
    measured_at: new Date().toISOString()
  };
}

export async function logBackup(entry) {
  const { supabaseUrl } = getSupabaseEnv();
  await fetch(`${supabaseUrl}/rest/v1/backup_log`, {
    method: 'POST',
    headers: headers({ Prefer: 'return=minimal' }),
    body: JSON.stringify(entry)
  }).catch((e) => console.error('Erro ao registrar backup:', e));
}

export async function listBackupLog(limit = 15) {
  const { supabaseUrl } = getSupabaseEnv();
  const r = await fetch(`${supabaseUrl}/rest/v1/backup_log?select=*&order=created_at.desc&limit=${limit}`, { headers: headers() });
  return r.ok ? r.json() : [];
}

// ---------- Pausa do backup automático ----------
// O estado é o último evento "pausado"/"retomado" do histórico (não precisa de tabela nova).

export async function getAutoBackupState() {
  const { supabaseUrl } = getSupabaseEnv();
  const r = await fetch(
    `${supabaseUrl}/rest/v1/backup_log?kind=in.(pausado,retomado)&select=kind,created_at,details&order=created_at.desc&limit=1`,
    { headers: headers() }
  );
  const rows = r.ok ? await r.json().catch(() => []) : [];
  const last = Array.isArray(rows) ? rows[0] : null;
  return { paused: last?.kind === 'pausado', since: last?.created_at || null, by: last?.details || null };
}

export async function setAutoBackupPaused(paused, byEmail) {
  await logBackup({
    kind: paused ? 'pausado' : 'retomado',
    ok: true,
    total_rows: null,
    size_bytes: null,
    destinations: null,
    details: byEmail ? `por ${byEmail}` : null
  });
  return getAutoBackupState();
}

// ---------- Google Drive (opcional; ativa quando as variáveis existirem) ----------

export function isDriveConfigured() {
  return Boolean(process.env.GDRIVE_CLIENT_ID && process.env.GDRIVE_CLIENT_SECRET && process.env.GDRIVE_REFRESH_TOKEN);
}

async function uploadToDrive(filename, content) {
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GDRIVE_CLIENT_ID,
      client_secret: process.env.GDRIVE_CLIENT_SECRET,
      refresh_token: process.env.GDRIVE_REFRESH_TOKEN,
      grant_type: 'refresh_token'
    })
  });
  if (!tokenRes.ok) throw new Error(`Google recusou o acesso: ${(await tokenRes.text()).slice(0, 200)}`);
  const { access_token } = await tokenRes.json();

  const boundary = 'santafe' + Date.now();
  const meta = { name: filename, mimeType: 'application/json' };
  if (process.env.GDRIVE_FOLDER_ID) meta.parents = [process.env.GDRIVE_FOLDER_ID];
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`;
  const up = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
    method: 'POST',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body
  });
  if (!up.ok) throw new Error(`Falha no envio ao Google Drive: ${(await up.text()).slice(0, 200)}`);
}

function backupRecipients() {
  return String(process.env.BACKUP_EMAIL || process.env.GMAIL_USER || '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
}

/**
 * Backup completo enviado para a nuvem (e-mail e, se configurado, Google Drive).
 * Usado pelo agendamento da madrugada e pelo botão "Enviar backup agora".
 */
export async function runCloudBackup(kind = 'automatico') {
  const backup = await buildBackup();
  const content = JSON.stringify(backup);
  const filename = backupFilename();
  const sent = [];
  const errors = [];

  if (isEmailConfigured()) {
    for (const to of backupRecipients()) {
      try {
        await sendEmail({
          to,
          subject: `Backup ${kind === 'automatico' ? 'diário' : 'manual'} · Chácara Santa Fé · ${filename.slice('backup-chacara-santa-fe-'.length, 'backup-chacara-santa-fe-'.length + 10)}`,
          html: `<p>Backup completo da plataforma Chácara Santa Fé em anexo (${backup.total_rows} registros).</p>
                 <p>Para restaurar: Painel &gt; Sistema &amp; Backup &gt; Restaurar backup, e selecione este arquivo.</p>
                 <p style="color:#777;font-size:12px">Guarde este e-mail. Ele contém dados de clientes; não encaminhe para terceiros.</p>`,
          attachments: [{ filename, content, contentType: 'application/json' }]
        });
        sent.push(`e-mail (${to})`);
      } catch (e) {
        errors.push(`e-mail ${to}: ${e.message}`);
      }
    }
  } else {
    errors.push('e-mail não configurado');
  }

  if (isDriveConfigured()) {
    try {
      await uploadToDrive(filename, content);
      sent.push('google-drive');
    } catch (e) {
      errors.push(`google-drive: ${e.message}`);
    }
  }

  const ok = sent.length > 0;
  await logBackup({
    kind,
    ok,
    total_rows: backup.total_rows,
    size_bytes: Buffer.byteLength(content),
    destinations: sent.join(', ') || null,
    details: errors.join(' | ') || null
  });

  if (!ok) {
    await notifyTech('⚠️ Backup automático falhou', `O backup da plataforma não foi enviado. ${errors.join(' | ')}`);
  }
  return { ok, sent, errors, total_rows: backup.total_rows, size_bytes: Buffer.byteLength(content), filename };
}

/** Avisa a equipe técnica (sininho técnico + e-mail) quando o banco passar de 80% do limite (uma vez por dia, pelo agendamento). */
export async function alertIfStorageHigh() {
  try {
    const u = await getUsage();
    if (u.percent >= 80) {
      await notifyTech(
        '⚠️ Armazenamento do banco quase cheio',
        `O banco de dados está com ${u.percent}% do limite usado (${(u.used_bytes / 1048576).toFixed(1)} MB de ${(u.limit_bytes / 1048576).toFixed(0)} MB). Avalie arquivar dados antigos ou migrar para o plano pago do Supabase.`
      );
    }
    return u;
  } catch (e) {
    console.error('Erro ao verificar armazenamento:', e);
    return null;
  }
}
