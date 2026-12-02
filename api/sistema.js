import { getAdminInfo } from './_lib/auth.js';
import {
  buildBackup, backupFilename, restoreBackup, getUsage, logBackup, listBackupLog,
  runCloudBackup, alertIfStorageHigh, isDriveConfigured, getAutoBackupState, setAutoBackupPaused
} from './_lib/backup.js';
import { isEmailConfigured } from './_lib/notifications.js';
import { rescheduleBooking } from './_lib/confirm-booking.js';

// Rota da página técnica "Sistema & Backup" e do backup automático da madrugada.
//   GET  /api/sistema?acao=uso         -> armazenamento + histórico (técnico)
//   GET  /api/sistema?acao=baixar      -> baixa o backup completo em JSON (técnico)
//   POST /api/sistema?acao=enviar      -> envia um backup para a nuvem agora (técnico)
//   POST /api/sistema?acao=restaurar   -> restaura um backup enviado no corpo (técnico)
//   POST /api/sistema?acao=pausar      -> pausa o backup automático (técnico)
//   POST /api/sistema?acao=retomar     -> retoma o backup automático (técnico)
//   POST /api/sistema?acao=remarcar    -> remarca uma reserva para outra data (qualquer administrador)
//   GET  /api/sistema                  -> agendamento diário (Vercel Cron, com CRON_SECRET)
export default async function handler(req, res) {
  const acao = String(req.query?.acao || '');

  try {
    // ---- Agendamento da madrugada ----
    if (!acao) {
      const secret = process.env.CRON_SECRET;
      const auth = String(req.headers?.authorization || '');
      if (!secret || auth !== `Bearer ${secret}`) {
        return res.status(401).json({ error: 'Não autorizado' });
      }
      const usage = await alertIfStorageHigh();
      const state = await getAutoBackupState();
      if (state.paused) {
        return res.status(200).json({ skipped: true, reason: 'backup automático pausado', storage_percent: usage?.percent ?? null });
      }
      const result = await runCloudBackup('automatico');
      return res.status(200).json({ ...result, storage_percent: usage?.percent ?? null });
    }

    const admin = await getAdminInfo(req);

    // ---- Remarcar reserva: proprietário, gerente ou equipe técnica ----
    if (acao === 'remarcar' && req.method === 'POST') {
      if (!admin) return res.status(403).json({ error: 'Faça login novamente no painel.' });
      let body = req.body || {};
      if (typeof body === 'string') body = JSON.parse(body);
      try {
        return res.status(200).json(await rescheduleBooking(body.bookingId, body.newDate, admin.email));
      } catch (e) {
        return res.status(400).json({ ok: false, error: e.message });
      }
    }

    // ---- Demais ações: somente a equipe técnica ----
    if (admin?.role !== 'tecnico') {
      return res.status(403).json({ error: 'Acesso restrito à equipe técnica da plataforma.' });
    }

    if ((acao === 'pausar' || acao === 'retomar') && req.method === 'POST') {
      return res.status(200).json(await setAutoBackupPaused(acao === 'pausar', admin.email));
    }

    if (acao === 'uso' && req.method === 'GET') {
      const [usage, log, auto] = await Promise.all([getUsage(), listBackupLog(15), getAutoBackupState()]);
      return res.status(200).json({
        usage,
        log,
        config: {
          email: isEmailConfigured(),
          drive: isDriveConfigured(),
          cron: Boolean(process.env.CRON_SECRET),
          auto,
          recipients: String(process.env.BACKUP_EMAIL || process.env.GMAIL_USER || '')
            .split(',').map((e) => e.trim()).filter(Boolean)
        }
      });
    }

    if (acao === 'baixar' && req.method === 'GET') {
      const backup = await buildBackup();
      const content = JSON.stringify(backup, null, 1);
      await logBackup({
        kind: 'manual', ok: true, total_rows: backup.total_rows,
        size_bytes: Buffer.byteLength(content), destinations: 'download', details: null
      });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${backupFilename()}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(content);
    }

    if (acao === 'enviar' && req.method === 'POST') {
      return res.status(200).json(await runCloudBackup('manual'));
    }

    if (acao === 'restaurar' && req.method === 'POST') {
      let backup = req.body;
      if (typeof backup === 'string') backup = JSON.parse(backup);
      try {
        const restored = await restoreBackup(backup);
        const total = Object.values(restored).reduce((a, b) => a + b, 0);
        await logBackup({
          kind: 'restauracao', ok: true, total_rows: total, size_bytes: null, destinations: null,
          details: `Backup de ${backup.created_at}`
        });
        return res.status(200).json({ ok: true, restored, total });
      } catch (e) {
        await logBackup({ kind: 'restauracao', ok: false, total_rows: null, size_bytes: null, destinations: null, details: e.message });
        return res.status(400).json({ ok: false, error: e.message });
      }
    }

    return res.status(400).json({ error: 'Ação desconhecida.' });
  } catch (err) {
    console.error('Erro em /api/sistema:', err);
    return res.status(500).json({ error: err.message });
  }
}
