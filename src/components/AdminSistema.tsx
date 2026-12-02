import React, { useEffect, useRef, useState } from "react";
import {
  Database,
  Download,
  UploadCloud,
  CloudUpload,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  HardDrive,
  Mail,
  PauseCircle,
  PlayCircle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";

interface AdminSistemaProps {
  isDarkMode: boolean;
  showFeedback: (text: string, type?: "success" | "error") => void;
}

interface UsageInfo {
  used_bytes: number;
  limit_bytes: number;
  percent: number;
  tables: { table: string; bytes: number; rows: number | null }[];
  measured_at: string;
}

interface BackupLogItem {
  id: string;
  created_at: string;
  kind: string;
  ok: boolean;
  total_rows: number | null;
  size_bytes: number | null;
  destinations: string | null;
  details: string | null;
}

interface SistemaData {
  usage: UsageInfo;
  log: BackupLogItem[];
  config: {
    email: boolean;
    drive: boolean;
    cron: boolean;
    recipients: string[];
    auto: { paused: boolean; since: string | null; by: string | null };
  };
}

interface BackupFile {
  format: string;
  created_at: string;
  total_rows: number;
  counts: Record<string, number>;
  data: Record<string, unknown[]>;
}

const TABLE_LABELS: Record<string, string> = {
  booking_requests: "Reservas e solicitações",
  blocked_dates: "Datas bloqueadas",
  pending_dates: "Datas pendentes",
  discount_coupons: "Cupons de desconto",
  system_settings: "Preços e contatos",
  admin_notifications: "Notificações (sininho)",
  admin_users: "Administradores",
  backup_log: "Histórico de backups"
};

const KIND_LABELS: Record<string, string> = {
  automatico: "Automático (madrugada)",
  manual: "Manual",
  restauracao: "Restauração",
  pausado: "Backup automático pausado",
  retomado: "Backup automático retomado"
};

function formatBytes(b: number | null | undefined) {
  if (b === null || b === undefined) return "—";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  return { Authorization: `Bearer ${data.session?.access_token || ""}` };
}

export function AdminSistema({ isDarkMode, showFeedback }: AdminSistemaProps) {
  const [info, setInfo] = useState<SistemaData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isTogglingPause, setIsTogglingPause] = useState(false);
  const [restoreFile, setRestoreFile] = useState<{ name: string; backup: BackupFile } | null>(null);
  const [restoreConfirm, setRestoreConfirm] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const card = `p-6 sm:p-8 rounded-3xl border shadow-sm ${isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"}`;
  const muted = isDarkMode ? "text-white/60" : "text-[#58695F]";
  const inner = isDarkMode ? "bg-white/5 border-white/10" : "bg-[#F6F8F3] border-[#0F2A1F]/10";

  const load = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch("/api/sistema?acao=uso", { headers: await authHeader() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Não foi possível carregar os dados do sistema.");
      setInfo(data);
    } catch (e: any) {
      setLoadError(e.message || "Esta página só funciona no site publicado.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleDownload = async () => {
    setIsDownloading(true);
    try {
      const res = await fetch("/api/sistema?acao=baixar", { headers: await authHeader() });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Falha ao gerar o backup.");
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const name = disposition.match(/filename="([^"]+)"/)?.[1] || "backup-chacara-santa-fe.json";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      showFeedback("Backup baixado com sucesso! Guarde o arquivo em local seguro.");
      load();
    } catch (e: any) {
      showFeedback(e.message, "error");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSendNow = async () => {
    setIsSending(true);
    try {
      const res = await fetch("/api/sistema?acao=enviar", { method: "POST", headers: await authHeader() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Falha ao enviar o backup.");
      if (data.ok) {
        showFeedback(`Backup enviado para: ${data.sent.join(", ")}.`);
      } else {
        showFeedback(`Backup não enviado: ${data.errors.join(" | ")}`, "error");
      }
      load();
    } catch (e: any) {
      showFeedback(e.message, "error");
    } finally {
      setIsSending(false);
    }
  };

  const handleTogglePause = async () => {
    const pause = !info?.config.auto.paused;
    if (pause && !window.confirm("Pausar o backup automático da madrugada? Os backups manuais continuam funcionando.")) return;
    setIsTogglingPause(true);
    try {
      const res = await fetch(`/api/sistema?acao=${pause ? "pausar" : "retomar"}`, { method: "POST", headers: await authHeader() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Não foi possível alterar o backup automático.");
      showFeedback(pause ? "Backup automático pausado." : "Backup automático retomado. Próxima cópia às 03:00.");
      load();
    } catch (e: any) {
      showFeedback(e.message, "error");
    } finally {
      setIsTogglingPause(false);
    }
  };

  const handleFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setRestoreConfirm(false);
    setRestoreFile(null);
    if (!file) return;
    try {
      const backup = JSON.parse(await file.text()) as BackupFile;
      if (backup.format !== "chacara-santa-fe-backup" || !backup.data) {
        throw new Error("Este arquivo não é um backup da plataforma Chácara Santa Fé.");
      }
      setRestoreFile({ name: file.name, backup });
    } catch (err: any) {
      showFeedback(err.message?.startsWith("Este arquivo") ? err.message : "Arquivo inválido ou corrompido.", "error");
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleRestore = async () => {
    if (!restoreFile || !restoreConfirm) return;
    setIsRestoring(true);
    try {
      const res = await fetch("/api/sistema?acao=restaurar", {
        method: "POST",
        headers: { ...(await authHeader()), "Content-Type": "application/json" },
        body: JSON.stringify(restoreFile.backup)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha na restauração.");
      showFeedback(`Restauração concluída: ${data.total} registros restaurados.`);
      setRestoreFile(null);
      setRestoreConfirm(false);
      if (fileRef.current) fileRef.current.value = "";
      load();
    } catch (e: any) {
      showFeedback(e.message, "error");
    } finally {
      setIsRestoring(false);
    }
  };

  const usage = info?.usage;
  const pct = usage ? Math.min(100, usage.percent) : 0;
  const barColor = pct >= 80 ? "bg-red-500" : pct >= 60 ? "bg-[#D4A72C]" : "bg-emerald-500";
  const lastAuto = info?.log.find((l) => l.kind === "automatico");
  const paused = Boolean(info?.config.auto?.paused);

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Cabeçalho */}
      <div className={card}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold font-display flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#D4A72C]" />
              Sistema & Backup · Equipe Técnica
            </h2>
            <p className={`text-xs sm:text-sm mt-1 ${muted}`}>
              Armazenamento do banco de dados, cópias de segurança e restauração da plataforma.
            </p>
          </div>
          <Button onClick={load} disabled={loading} variant="gold" size="sm" className="text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto">
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
        </div>
        {loadError && (
          <div className="mt-4 p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            {loadError}
          </div>
        )}
      </div>

      {/* Armazenamento */}
      <div className={card}>
        <h3 className="font-display font-bold text-lg mb-1 flex items-center gap-2">
          <Database className="w-4 h-4 text-[#D4A72C]" />
          Armazenamento do Banco de Dados
        </h3>
        <p className={`text-xs mb-6 ${muted}`}>
          Limite do plano gratuito do Supabase. Acima de 80%, a equipe técnica recebe um aviso no sininho e por e-mail (o proprietário e a gerente não são avisados).
        </p>

        {usage ? (
          <>
            <div className="flex items-end justify-between mb-2">
              <div>
                <span className="text-3xl font-bold">{formatBytes(usage.used_bytes)}</span>
                <span className={`text-sm ml-2 ${muted}`}>usados de {formatBytes(usage.limit_bytes)}</span>
              </div>
              <span className={`text-lg font-bold ${pct >= 80 ? "text-red-400" : pct >= 60 ? "text-[#D4A72C]" : "text-emerald-400"}`}>
                {usage.percent}%
              </span>
            </div>
            <div className={`w-full h-5 rounded-full overflow-hidden ${isDarkMode ? "bg-white/10" : "bg-[#0F2A1F]/10"}`}>
              <div className={`h-full ${barColor} transition-all duration-700`} style={{ width: `${Math.max(pct, 1)}%` }} />
            </div>
            <div className={`flex justify-between text-xs mt-2 ${muted}`}>
              <span>Usado: {formatBytes(usage.used_bytes)}</span>
              <span>Livre: {formatBytes(Math.max(0, usage.limit_bytes - usage.used_bytes))}</span>
            </div>
            {pct >= 80 && (
              <div className="mt-4 p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                O banco está perto do limite. Avalie migrar para o plano pago do Supabase ou limpar dados antigos (após baixar um backup).
              </div>
            )}

            <div className={`mt-6 rounded-2xl border overflow-hidden ${inner}`}>
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className={`text-left uppercase text-[10px] tracking-wider ${muted}`}>
                    <th className="px-4 py-3">Dados</th>
                    <th className="px-4 py-3 text-right">Registros</th>
                    <th className="px-4 py-3 text-right">Espaço</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.tables.map((t) => (
                    <tr key={t.table} className={`border-t ${isDarkMode ? "border-white/10" : "border-[#0F2A1F]/10"}`}>
                      <td className="px-4 py-2.5">{TABLE_LABELS[t.table] || t.table}</td>
                      <td className="px-4 py-2.5 text-right">{t.rows ?? "—"}</td>
                      <td className="px-4 py-2.5 text-right">{formatBytes(t.bytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={`text-[11px] mt-2 ${muted}`}>
              Medido em {formatDateTime(usage.measured_at)}. O total inclui a estrutura interna do banco.
            </p>
          </>
        ) : (
          <p className={`text-sm ${muted}`}>{loading ? "Carregando..." : "Sem dados de armazenamento."}</p>
        )}
      </div>

      {/* Backup */}
      <div className={card}>
        <h3 className="font-display font-bold text-lg mb-1 flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-[#D4A72C]" />
          Cópias de Segurança (Backup)
        </h3>
        <p className={`text-xs mb-6 ${muted}`}>
          O backup contém todos os dados da plataforma: reservas, datas, cupons, preços, contatos, notificações e administradores.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <div className={`p-4 rounded-2xl border ${inner}`}>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Clock className="w-4 h-4 text-[#D4A72C]" /> Backup automático diário
            </div>
            <p className={`text-xs mt-2 ${muted}`}>Todo dia às 03:00 (Brasília).</p>
            <p className="text-xs mt-1 flex items-center gap-1">
              {!info?.config.cron ? (
                <><XCircle className="w-3.5 h-3.5 text-red-400" /> Falta configurar CRON_SECRET</>
              ) : paused ? (
                <><PauseCircle className="w-3.5 h-3.5 text-[#D4A72C]" /> Pausado</>
              ) : (
                <><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Ativo</>
              )}
            </p>
            {paused && info?.config.auto.since && (
              <p className={`text-xs mt-1 ${muted}`}>
                Desde {formatDateTime(info.config.auto.since)} {info.config.auto.by || ""}
              </p>
            )}
            <p className={`text-xs mt-1 ${muted}`}>
              Último: {lastAuto ? `${formatDateTime(lastAuto.created_at)} ${lastAuto.ok ? "✓" : "✗"}` : "ainda não executado"}
            </p>
            <button
              onClick={handleTogglePause}
              disabled={isTogglingPause || !info}
              className={`mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                paused
                  ? "bg-emerald-600 text-white hover:bg-emerald-500"
                  : isDarkMode ? "bg-white/10 text-white hover:bg-white/20" : "bg-[#0F2A1F]/10 text-[#0F2A1F] hover:bg-[#0F2A1F]/20"
              }`}
            >
              {isTogglingPause ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : paused ? <PlayCircle className="w-3.5 h-3.5" /> : <PauseCircle className="w-3.5 h-3.5" />}
              {paused ? "Retomar backup automático" : "Pausar backup automático"}
            </button>
          </div>
          <div className={`p-4 rounded-2xl border ${inner}`}>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Mail className="w-4 h-4 text-[#D4A72C]" /> Cópia por e-mail
            </div>
            <p className="text-xs mt-2 flex items-center gap-1">
              {info?.config.email ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <XCircle className="w-3.5 h-3.5 text-red-400" />}
              {info?.config.email ? "Ativo" : "E-mail não configurado"}
            </p>
            <p className={`text-xs mt-1 break-all ${muted}`}>{info?.config.recipients.join(", ") || "—"}</p>
          </div>
          <div className={`p-4 rounded-2xl border ${inner}`}>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <CloudUpload className="w-4 h-4 text-[#D4A72C]" /> Google Drive
            </div>
            <p className="text-xs mt-2 flex items-center gap-1">
              {info?.config.drive ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <XCircle className={`w-3.5 h-3.5 ${muted}`} />}
              {info?.config.drive ? "Ativo" : "Não configurado (opcional)"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <Button onClick={handleDownload} disabled={isDownloading} variant="gold" size="lg" className="font-bold flex items-center gap-2 cursor-pointer">
            {isDownloading ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Download className="w-5 h-5" />}
            Baixar Backup Completo
          </Button>
          <Button onClick={handleSendNow} disabled={isSending} variant="outline" size="lg"
            className={`font-bold flex items-center gap-2 cursor-pointer ${isDarkMode ? "border-white/30 text-white hover:bg-white/10" : ""}`}>
            {isSending ? <RefreshCw className="w-5 h-5 animate-spin" /> : <CloudUpload className="w-5 h-5" />}
            Enviar Backup para a Nuvem Agora
          </Button>
        </div>
        <p className={`text-xs mt-3 ${muted}`}>
          O arquivo baixado (.json) fica no seu computador e pode ser importado a qualquer momento em <strong>Restaurar Backup</strong>, logo abaixo.
          Os backups recebidos por e-mail funcionam da mesma forma.
        </p>
      </div>

      {/* Restauração */}
      <div className={card}>
        <h3 className="font-display font-bold text-lg mb-1 flex items-center gap-2">
          <UploadCloud className="w-4 h-4 text-[#D4A72C]" />
          Restaurar Backup
        </h3>
        <p className={`text-xs mb-6 ${muted}`}>
          Selecione um arquivo de backup (baixado aqui ou recebido por e-mail). Os registros do backup voltam para o banco;
          reservas criadas depois do backup são mantidas.
        </p>

        <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleFileChosen}
          className={`block w-full text-sm file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:font-semibold file:bg-[#D4A72C] file:text-[#0F2A1F] file:cursor-pointer ${muted}`} />

        {restoreFile && (
          <div className={`mt-5 p-5 rounded-2xl border ${inner}`}>
            <p className="text-sm font-semibold">{restoreFile.name}</p>
            <p className={`text-xs mt-1 ${muted}`}>
              Backup de {formatDateTime(restoreFile.backup.created_at)} · {restoreFile.backup.total_rows} registros
            </p>
            <ul className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
              {Object.entries(restoreFile.backup.counts || {}).map(([t, n]) => (
                <li key={t} className="flex justify-between">
                  <span className={muted}>{TABLE_LABELS[t] || t}</span>
                  <span className="font-semibold">{n}</span>
                </li>
              ))}
            </ul>
            <label className="flex items-start gap-2 mt-4 text-xs cursor-pointer">
              <input type="checkbox" checked={restoreConfirm} onChange={(e) => setRestoreConfirm(e.target.checked)} className="mt-0.5" />
              <span>
                Entendo que os dados deste backup vão <strong>substituir</strong> os registros atuais com o mesmo identificador.
                Recomendo baixar um backup atual antes de restaurar.
              </span>
            </label>
            <Button onClick={handleRestore} disabled={!restoreConfirm || isRestoring} variant="gold" size="lg" className="mt-4 font-bold flex items-center gap-2 cursor-pointer">
              {isRestoring ? <RefreshCw className="w-5 h-5 animate-spin" /> : <UploadCloud className="w-5 h-5" />}
              Restaurar Este Backup
            </Button>
          </div>
        )}
      </div>

      {/* Histórico */}
      <div className={card}>
        <h3 className="font-display font-bold text-lg mb-4 flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#D4A72C]" />
          Histórico de Backups
        </h3>
        {info?.log.length ? (
          <div className="space-y-2">
            {info.log.map((l) => (
              <div key={l.id} className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 text-xs ${inner}`}>
                <span className="flex items-center gap-1.5 font-semibold sm:w-56">
                  {l.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <XCircle className="w-4 h-4 text-red-400" />}
                  {KIND_LABELS[l.kind] || l.kind}
                </span>
                <span className={`sm:w-36 ${muted}`}>{formatDateTime(l.created_at)}</span>
                <span className={`sm:w-40 ${muted}`}>
                  {l.total_rows ?? "—"} registros · {formatBytes(l.size_bytes)}
                </span>
                <span className={`flex-1 break-all ${muted}`}>{l.destinations || l.details || ""}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className={`text-sm ${muted}`}>Nenhum backup registrado ainda.</p>
        )}
      </div>
    </div>
  );
}
