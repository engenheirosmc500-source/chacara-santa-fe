import React, { useState, useEffect } from "react";
import { ptBR } from "date-fns/locale";
import { format } from "date-fns";
import {
  Calendar as CalendarIcon,
  Check,
  X,
  Trash2,
  Lock,
  Unlock,
  AlertCircle,
  MessageCircle,
  ShieldCheck,
  LogOut,
  RefreshCw,
  PlusCircle,
  ArrowLeft,
  UserCheck,
  Moon,
  Sun,
  Search,
  Copy,
  Clock,
  Receipt,
  Hash,
  Bell,
  Tag,
  DollarSign,
  Settings,
  Users,
  Percent,
  Mail,
  Send,
  Sparkles,
  ExternalLink,
  CheckCircle2,
  HelpCircle,
  BarChart3
} from "lucide-react";
import { AdminRelatorios } from "@/components/AdminRelatorios";
import { AdminSistema } from "@/components/AdminSistema";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import {
  getPricingConfig,
  savePricingConfig,
  getCoupons,
  saveCoupon,
  deleteCoupon,
  toggleCouponActive,
  SUGGESTED_COUPONS,
  getContactsConfig,
  saveContactsConfig,
  getNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  createNotification,
  PricingConfig,
  DiscountCoupon,
  AdminNotification,
  ContactsConfig,
  DEFAULT_PRICING,
  DEFAULT_CONTACTS
} from "@/lib/settings";

interface BookingRequest {
  id: string;
  name: string;
  whatsapp: string;
  date: string;
  event_type: string;
  guests: string;
  status: "pending" | "confirmed" | "rejected";
  payment_id?: string;
  payment_status?: string;
  amount?: number;
  original_amount?: number;
  discount_amount?: number;
  coupon_code?: string;
  created_at: string;
}

export function AdminPage() {
  const [loginEmail, setLoginEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [isTech, setIsTech] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState("");

  // Modo Escuro
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("admin-theme") === "dark";
    }
    return false;
  });

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      localStorage.setItem("admin-theme", next ? "dark" : "light");
      return next;
    });
  };

  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [blockedDates, setBlockedDates] = useState<string[]>([]);
  const [pendingDates, setPendingDates] = useState<string[]>([]);
  const [requests, setRequests] = useState<BookingRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "confirmed" | "rejected">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Navegação por Abas (suporta acesso direto via /admin/relatorios)
  const [activeTab, setActiveTab] = useState<"agenda" | "reports" | "pricing" | "coupons" | "notifications" | "system">(() => {
    if (typeof window !== "undefined" && window.location.pathname.includes("/relatorios")) {
      return "reports";
    }
    return "agenda";
  });

  const handleTabChange = (tab: "agenda" | "reports" | "pricing" | "coupons" | "notifications" | "system") => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      const targetPath = tab === "reports" ? "/admin/relatorios" : "/admin";
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(null, "", targetPath);
      }
    }
  };

  // Configuração Dinâmica de Preços
  const [pricingConfig, setPricingConfig] = useState<PricingConfig>(DEFAULT_PRICING);
  const [isSavingPricing, setIsSavingPricing] = useState(false);

  // Cupons de Desconto
  const [coupons, setCoupons] = useState<DiscountCoupon[]>([]);
  const [newCouponCode, setNewCouponCode] = useState("");
  const [newCouponDesc, setNewCouponDesc] = useState("");
  const [newCouponType, setNewCouponType] = useState<"percentage" | "fixed">("percentage");
  const [newCouponValue, setNewCouponValue] = useState<number>(10);
  const [newCouponMin, setNewCouponMin] = useState<number>(0);
  const [newCouponMaxUses, setNewCouponMaxUses] = useState<string>("");
  const [isCreatingCoupon, setIsCreatingCoupon] = useState(false);

  // Notificações e Contatos
  const [contactsConfig, setContactsConfig] = useState<ContactsConfig>(DEFAULT_CONTACTS);
  const [isSavingContacts, setIsSavingContacts] = useState(false);
  const [isTestingChannels, setIsTestingChannels] = useState(false);
  const [remarcarReq, setRemarcarReq] = useState<BookingRequest | null>(null);
  const [remarcarDate, setRemarcarDate] = useState("");
  const [isRemarcando, setIsRemarcando] = useState(false);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  // Bloqueio Manual com Preço Customizado
  const [manualClientName, setManualClientName] = useState("");
  const [manualWhatsapp, setManualWhatsapp] = useState("");
  const [manualEventType, setManualEventType] = useState("Casamento");
  const [manualGuests, setManualGuests] = useState("50 a 100");
  const [manualAmount, setManualAmount] = useState("1500");
  const [isLoading, setIsLoading] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Login do painel via Supabase Auth: a senha é conferida no servidor do Supabase
  // e só e-mails cadastrados na tabela admin_users têm acesso aos dados.
  const checkIsAdmin = async (): Promise<boolean> => {
    const { data, error } = await supabase.rpc("is_admin");
    const ok = !error && data === true;
    if (ok) {
      // Equipe técnica vê a aba "Sistema & Backup"
      const { data: role } = await supabase.rpc("admin_role");
      setIsTech(role === "tecnico");
    }
    return ok;
  };

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session && (await checkIsAdmin())) {
        if (active) setIsAuthenticated(true);
      }
      if (active) setAuthChecked(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") setIsAuthenticated(false);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    setIsLoggingIn(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password
      });
      if (error) {
        setLoginError("E-mail ou senha incorretos.");
        return;
      }
      if (!(await checkIsAdmin())) {
        await supabase.auth.signOut();
        setLoginError("Este e-mail não tem permissão de administrador.");
        return;
      }
      setPassword("");
      setIsAuthenticated(true);
    } catch {
      setLoginError("Não foi possível conectar. Verifique sua internet e tente novamente.");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setIsAuthenticated(false);
    setIsTech(false);
  };

  // Carrega todas as informações
  // includeSettings: carrega preços e contatos (formulários editáveis) apenas na abertura do painel,
  // para que a atualização automática não apague o que o administrador está digitando.
  const loadData = async (includeSettings = false) => {
    setIsLoading(true);

    try {
      const [loadedCoupons, loadedNotifs] = await Promise.all([getCoupons(), getNotifications()]);
      setCoupons(loadedCoupons);
      setNotifications(loadedNotifs);

      if (includeSettings) {
        const [pricing, contacts] = await Promise.all([getPricingConfig(), getContactsConfig()]);
        setPricingConfig(pricing);
        setContactsConfig(contacts);
      }

      if (!isSupabaseConfigured) {
        const savedBlocked = localStorage.getItem("santafe_mock_blocked");
        const savedPending = localStorage.getItem("santafe_mock_pending");
        const savedRequests = localStorage.getItem("santafe_mock_requests");
        if (savedBlocked) setBlockedDates(JSON.parse(savedBlocked));
        if (savedPending) setPendingDates(JSON.parse(savedPending));
        if (savedRequests) setRequests(JSON.parse(savedRequests));
        setIsLoading(false);
        return;
      }

      // Sincroniza pagamentos aprovados do Mercado Pago
      await fetch('/api/mercadopago/sync').catch(() => {});

      const [resBlocked, resPending, resReqs] = await Promise.all([
        supabase.from("blocked_dates").select("*").order("date", { ascending: true }),
        supabase.from("pending_dates").select("*").order("date", { ascending: true }),
        supabase.from("booking_requests").select("*").order("created_at", { ascending: false })
      ]);

      setBlockedDates((resBlocked.data || []).map((b: any) => b.date?.trim()).filter(Boolean));
      setPendingDates((resPending.data || []).map((p: any) => p.date?.trim()).filter(Boolean));
      setRequests((resReqs.data || []) as BookingRequest[]);
    } catch (err: any) {
      console.error("Erro ao carregar dados do admin:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      loadData(true);

      // Atualização periódica a cada 8 segundos
      const interval = setInterval(() => {
        loadData();
      }, 8000);

      // Canal em tempo real do Supabase
      let channel: any = null;
      if (isSupabaseConfigured) {
        try {
          channel = supabase
            .channel("realtime-admin-dashboard")
            .on("postgres_changes", { event: "*", schema: "public", table: "booking_requests" }, () => loadData())
            .on("postgres_changes", { event: "*", schema: "public", table: "blocked_dates" }, () => loadData())
            .on("postgres_changes", { event: "*", schema: "public", table: "pending_dates" }, () => loadData())
            .on("postgres_changes", { event: "*", schema: "public", table: "admin_notifications" }, () => {
              getNotifications().then(setNotifications);
            })
            .on("postgres_changes", { event: "*", schema: "public", table: "discount_coupons" }, () => {
              getCoupons().then(setCoupons);
            })
            .subscribe();
        } catch (e) {
          console.warn("Realtime admin fallback to interval");
        }
      }

      return () => {
        clearInterval(interval);
        if (channel) supabase.removeChannel(channel);
      };
    }
  }, [isAuthenticated]);

  const showFeedback = (text: string, type: "success" | "error" = "success") => {
    setStatusFeedback({ text, type });
    setTimeout(() => setStatusFeedback(null), 4000);
  };

  const formatDateToStr = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const formatPurchaseDate = (dateStr?: string): string => {
    if (!dateStr) return "N/D";
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return "N/D";
      return format(d, "dd/MM/yyyy 'às' HH:mm", { locale: ptBR });
    } catch {
      return "N/D";
    }
  };

  const formatEventDate = (dateStr?: string): string => {
    if (!dateStr) return "N/D";
    try {
      const parts = dateStr.split("-");
      if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
      return dateStr;
    } catch {
      return dateStr;
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(text);
    showFeedback(`Código ${text} copiado!`);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const handleSelectBookingOnCalendar = (dateStr: string) => {
    try {
      const parts = dateStr.split("-").map(Number);
      if (parts.length === 3) {
        setSelectedDate(new Date(parts[0], parts[1] - 1, parts[2]));
      }
      const el = document.getElementById("gerenciamento-calendario");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Handlers de Preços
  const handleSavePricing = async () => {
    setIsSavingPricing(true);
    const success = await savePricingConfig(pricingConfig);
    setIsSavingPricing(false);
    if (success) {
      showFeedback("Tabela de preços salva com sucesso!");
    } else {
      showFeedback("Erro ao salvar preços.", "error");
    }
  };

  const handleResetPricing = () => {
    if (window.confirm("Deseja restaurar a tabela de preços padrão?")) {
      setPricingConfig(DEFAULT_PRICING);
      savePricingConfig(DEFAULT_PRICING);
      showFeedback("Preços restaurados para o padrão inicial.");
    }
  };

  // Handlers de Cupons
  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCouponCode.trim()) {
      showFeedback("Digite o código do cupom", "error");
      return;
    }
    setIsCreatingCoupon(true);
    const success = await saveCoupon({
      code: newCouponCode.trim().toUpperCase(),
      description: newCouponDesc.trim() || `Desconto de ${newCouponValue}${newCouponType === "percentage" ? "%" : " reais"}`,
      discount_type: newCouponType,
      discount_value: Number(newCouponValue),
      min_amount: Number(newCouponMin) || 0,
      max_uses: newCouponMaxUses ? Number(newCouponMaxUses) : null,
      is_active: true
    });
    setIsCreatingCoupon(false);
    if (success) {
      showFeedback(`Cupom ${newCouponCode.toUpperCase()} criado com sucesso!`);
      setNewCouponCode("");
      setNewCouponDesc("");
      setNewCouponValue(10);
      setNewCouponMin(0);
      setNewCouponMaxUses("");
      const updated = await getCoupons();
      setCoupons(updated);
    } else {
      showFeedback("Erro ao criar cupom. Código já existe?", "error");
    }
  };

  const handleActivateSuggestedCoupon = async (sug: typeof SUGGESTED_COUPONS[0]) => {
    const success = await saveCoupon({
      ...sug,
      used_count: 0
    });
    if (success) {
      showFeedback(`Cupom sugerido ${sug.code} ativado com sucesso!`);
      const updated = await getCoupons();
      setCoupons(updated);
    } else {
      showFeedback("Erro ao ativar cupom sugerido.", "error");
    }
  };

  const handleToggleCoupon = async (id: string, currentState: boolean) => {
    const success = await toggleCouponActive(id, !currentState);
    if (success) {
      setCoupons(coupons.map((c) => (c.id === id ? { ...c, is_active: !currentState } : c)));
      showFeedback(`Cupom ${!currentState ? "ativado" : "desativado"} com sucesso!`);
    }
  };

  const handleDeleteCoupon = async (id: string, code: string) => {
    if (!window.confirm(`Deseja realmente excluir o cupom ${code}?`)) return;
    const success = await deleteCoupon(id);
    if (success) {
      setCoupons(coupons.filter((c) => c.id !== id));
      showFeedback(`Cupom ${code} excluído com sucesso.`);
    }
  };

  // Handlers de Notificações
  const handleMarkAllAsRead = async () => {
    await markAllNotificationsAsRead();
    setNotifications(notifications.map((n) => ({ ...n, is_read: true })));
    showFeedback("Todas as notificações foram marcadas como lidas.");
  };

  const handleNotificationClick = async (notif: AdminNotification) => {
    if (!notif.is_read) {
      await markNotificationAsRead(notif.id);
      setNotifications(notifications.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n)));
    }
    setIsNotificationsOpen(false);
    handleTabChange("agenda");
    if (notif.booking_id) {
      setSearchQuery(notif.booking_id);
    }
  };

  const handleSimulateNotification = async () => {
    await createNotification({
      title: "🎉 Teste de Notificação Aprovada!",
      message: `Simulação: Wellington confirmou a reserva de Casamento para o dia 20/03/2027 com sucesso.`,
      type: "booking_confirmed"
    });
    const updated = await getNotifications();
    setNotifications(updated);
    showFeedback("Notificação de teste criada no sininho!");
  };

  // Envia um e-mail de teste real para o proprietário e a gerente (usa os contatos já salvos)
  const handleTestExternalChannels = async () => {
    setIsTestingChannels(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const res = await fetch("/api/notifications/test", {
        method: "POST",
        headers: { Authorization: `Bearer ${sessionData.session?.access_token || ""}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showFeedback(data.error || "Erro ao testar o e-mail. Esta função só funciona no site publicado (Vercel).", "error");
        return;
      }
      if (!data.emailConfigured) {
        showFeedback("E-mail não configurado. Adicione GMAIL_USER e GMAIL_APP_PASSWORD na Vercel e faça Redeploy.", "error");
      } else if (data.failures?.length) {
        showFeedback(`Falha no envio: ${data.failures.join(" | ")}`, "error");
      } else if (data.attempted === 0) {
        showFeedback("Nenhum e-mail enviado. Preencha e salve os e-mails do proprietário e da gerente.", "error");
      } else {
        showFeedback(`E-mail de teste enviado com sucesso para ${data.sent} destinatário(s)!`);
      }
    } catch {
      showFeedback("Não foi possível chamar o teste. Ele só funciona no site publicado (Vercel).", "error");
    } finally {
      setIsTestingChannels(false);
    }
  };

  // Remarcar reserva para outra data (validado no servidor e com e-mail ao cliente)
  const handleRemarcar = async () => {
    if (!remarcarReq || !remarcarDate) return;
    setIsRemarcando(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const res = await fetch("/api/sistema?acao=remarcar", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionData.session?.access_token || ""}` },
        body: JSON.stringify({ bookingId: remarcarReq.id, newDate: remarcarDate })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Não foi possível remarcar.");
      showFeedback(`Reserva de ${remarcarReq.name} remarcada para ${formatEventDate(remarcarDate)}. O cliente foi avisado por e-mail.`);
      setRemarcarReq(null);
      setRemarcarDate("");
      loadData();
    } catch (e: any) {
      showFeedback(e.message, "error");
    } finally {
      setIsRemarcando(false);
    }
  };

  // Handlers de Contatos
  const handleSaveContacts = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingContacts(true);
    const success = await saveContactsConfig(contactsConfig);
    setIsSavingContacts(false);
    if (success) {
      showFeedback("Contatos e canais salvos com sucesso!");
    } else {
      showFeedback("Erro ao salvar contatos.", "error");
    }
  };

  // 1. Bloquear Data Selecionada com Valor Personalizado
  const handleBlockDate = async () => {
    if (!selectedDate) return;
    const dateStr = formatDateToStr(selectedDate);

    try {
      const customPrice = Number(manualAmount) || Number(pricingConfig.eventPrices[manualEventType]) || 1500;
      if (isSupabaseConfigured) {
        await supabase.from("blocked_dates").upsert({ date: dateStr });
        await supabase.from("pending_dates").delete().eq("date", dateStr);

        if (manualClientName.trim()) {
          const { data: newB } = await supabase.from("booking_requests").insert({
            name: manualClientName,
            whatsapp: manualWhatsapp.trim() || "Reserva Manual / Balcão",
            date: dateStr,
            event_type: manualEventType,
            guests: manualGuests || "Informado no balcão",
            amount: customPrice,
            status: "confirmed"
          }).select("id").single();

          if (newB?.id) {
            createNotification({
              title: "🔒 Reserva Manual Confirmada",
              message: `Administrador reservou o dia ${format(selectedDate, "dd/MM/yyyy")} para ${manualClientName} no valor de R$ ${customPrice.toLocaleString("pt-BR")}.`,
              type: "booking_confirmed",
              booking_id: newB.id
            }).catch(() => {});
          }
        }
      } else {
        const nextBlocked = Array.from(new Set([...blockedDates, dateStr]));
        const nextPending = pendingDates.filter((d) => d !== dateStr);
        setBlockedDates(nextBlocked);
        setPendingDates(nextPending);
        localStorage.setItem("santafe_mock_blocked", JSON.stringify(nextBlocked));
        localStorage.setItem("santafe_mock_pending", JSON.stringify(nextPending));
      }

      showFeedback(`Data ${format(selectedDate, "dd/MM/yyyy")} bloqueada com valor R$ ${customPrice.toLocaleString("pt-BR")}!`);
      setManualClientName("");
      setManualWhatsapp("");
      loadData();
    } catch (err: any) {
      showFeedback("Erro ao bloquear data: " + err.message, "error");
    }
  };

  // 2. Liberar Data
  const handleFreeDate = async () => {
    if (!selectedDate) return;
    const dateStr = formatDateToStr(selectedDate);

    try {
      if (isSupabaseConfigured) {
        await supabase.from("blocked_dates").delete().eq("date", dateStr);
        await supabase.from("pending_dates").delete().eq("date", dateStr);
      } else {
        const nextBlocked = blockedDates.filter((d) => d !== dateStr);
        const nextPending = pendingDates.filter((d) => d !== dateStr);
        setBlockedDates(nextBlocked);
        setPendingDates(nextPending);
        localStorage.setItem("santafe_mock_blocked", JSON.stringify(nextBlocked));
        localStorage.setItem("santafe_mock_pending", JSON.stringify(nextPending));
      }

      showFeedback(`Data ${format(selectedDate, "dd/MM/yyyy")} liberada com sucesso!`);
      loadData();
    } catch (err: any) {
      showFeedback("Erro ao liberar data: " + err.message, "error");
    }
  };

  // 3. Aprovar Solicitação
  const handleApproveRequest = async (req: BookingRequest) => {
    const otherConfirmed = requests.some((r) => r.id !== req.id && r.date === req.date && r.status === "confirmed");
    if (otherConfirmed || (blockedDates.includes(req.date) && req.status !== "confirmed")) {
      showFeedback("Esta data já está ocupada. Use o botão Remarcar para escolher outra data com o cliente.", "error");
      return;
    }
    try {
      if (isSupabaseConfigured) {
        const { error: approveErr } = await supabase.from("booking_requests").update({ status: "confirmed" }).eq("id", req.id);
        if (approveErr) {
          showFeedback("Não foi possível confirmar: esta data já tem outra reserva confirmada.", "error");
          return;
        }
        await supabase.from("blocked_dates").upsert({ date: req.date });
        await supabase.from("pending_dates").delete().eq("date", req.date);
      } else {
        const updated = requests.map((r) =>
          r.id === req.id ? { ...r, status: "confirmed" as const } : r
        );
        setRequests(updated);
        localStorage.setItem("santafe_mock_requests", JSON.stringify(updated));
      }
      showFeedback(`Reserva de ${req.name} confirmada!`);
      loadData();
    } catch (err: any) {
      showFeedback("Erro ao aprovar: " + err.message, "error");
    }
  };

  // 4. Recusar Solicitação
  const handleRejectRequest = async (req: BookingRequest) => {
    try {
      if (isSupabaseConfigured) {
        await supabase.from("booking_requests").update({ status: "rejected" }).eq("id", req.id);
        await supabase.from("pending_dates").delete().eq("date", req.date);
        await supabase.from("blocked_dates").delete().eq("date", req.date);
      } else {
        const updated = requests.map((r) =>
          r.id === req.id ? { ...r, status: "rejected" as const } : r
        );
        setRequests(updated);
        localStorage.setItem("santafe_mock_requests", JSON.stringify(updated));
      }
      showFeedback(`Reserva de ${req.name} foi recusada e a data liberada.`);
      loadData();
    } catch (err: any) {
      showFeedback("Erro ao recusar: " + err.message, "error");
    }
  };

  // 5. Excluir Solicitação
  const handleDeleteRequest = async (id: string) => {
    if (!window.confirm("Deseja realmente excluir este registro?")) return;
    try {
      if (isSupabaseConfigured) {
        await supabase.from("booking_requests").delete().eq("id", id);
      } else {
        const updated = requests.filter((r) => r.id !== id);
        setRequests(updated);
        localStorage.setItem("santafe_mock_requests", JSON.stringify(updated));
      }
      showFeedback("Registro excluído.");
      loadData();
    } catch (err: any) {
      showFeedback("Erro ao excluir: " + err.message, "error");
    }
  };

  // Tela de Login
  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#07150F] flex items-center justify-center">
        <RefreshCw className="w-6 h-6 text-[#D4A72C] animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#07150F] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[#0F2A1F] border border-white/10 rounded-3xl p-8 shadow-2xl text-white">
          <div className="text-center mb-8">
            <img src="/img/logo-256.png" alt="Logo" className="w-16 h-16 rounded-full mx-auto mb-4 shadow-md" />
            <span className="text-xs uppercase tracking-[0.25em] font-bold text-[#F0DFA8]">
              CHÁCARA SANTA FÉ
            </span>
            <h1 className="font-display text-2xl font-bold mt-1">
              Painel do Proprietário
            </h1>
            <p className="text-white/60 text-xs mt-2">
              Entre com o e-mail e a senha de administrador
            </p>
          </div>

          {loginError && (
            <div className="mb-6 p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs uppercase font-semibold text-white/70 mb-1.5">
                E-mail
              </label>
              <input
                type="email"
                required
                autoComplete="username"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="seu@email.com"
                className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-[#D4A72C] transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs uppercase font-semibold text-white/70 mb-1.5">
                Senha
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Digite sua senha..."
                className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-[#D4A72C] transition-colors"
              />
            </div>

            <Button type="submit" variant="gold" disabled={isLoggingIn} className="w-full mt-2 cursor-pointer">
              {isLoggingIn ? "Entrando..." : "Acessar Painel"}
            </Button>
          </form>

          <div className="mt-8 pt-6 border-t border-white/10 text-center">
            <a href="/" className="text-xs text-white/60 hover:text-white flex items-center justify-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar para o site público
            </a>
          </div>
        </div>
      </div>
    );
  }

  const selectedDateStr = selectedDate ? formatDateToStr(selectedDate) : "";
  const isSelectedBlocked = blockedDates.includes(selectedDateStr);
  const isSelectedPending = pendingDates.includes(selectedDateStr);
  const requestsOnSelectedDate = requests.filter((r) => r.date === selectedDateStr);

  const searchResults = searchQuery.trim()
    ? requests.filter((r) => {
        const q = searchQuery.toLowerCase().trim();
        const cleanQ = q.replace(/\D/g, "");
        const matchPaymentId = (r.payment_id || "").toLowerCase().includes(q);
        const matchId = (r.id || "").toLowerCase().includes(q);
        const matchName = (r.name || "").toLowerCase().includes(q);
        const matchWhatsapp =
          (cleanQ && (r.whatsapp || "").replace(/\D/g, "").includes(cleanQ)) ||
          (r.whatsapp || "").toLowerCase().includes(q);
        const matchDate = (r.date || "").includes(q);
        const matchEventType = (r.event_type || "").toLowerCase().includes(q);
        return matchPaymentId || matchId || matchName || matchWhatsapp || matchDate || matchEventType;
      })
    : [];

  const filteredRequests = requests.filter((r) => {
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const cleanQ = q.replace(/\D/g, "");
      const matchPaymentId = (r.payment_id || "").toLowerCase().includes(q);
      const matchId = (r.id || "").toLowerCase().includes(q);
      const matchName = (r.name || "").toLowerCase().includes(q);
      const matchWhatsapp =
        (cleanQ && (r.whatsapp || "").replace(/\D/g, "").includes(cleanQ)) ||
        (r.whatsapp || "").toLowerCase().includes(q);
      const matchDate = (r.date || "").includes(q);
      const matchEventType = (r.event_type || "").toLowerCase().includes(q);
      return matchPaymentId || matchId || matchName || matchWhatsapp || matchDate || matchEventType;
    }
    return true;
  });

  return (
    <div
      className={`min-h-screen transition-colors duration-300 ${
        isDarkMode ? "bg-[#07150F] text-white" : "bg-[#F6F8F3] text-[#13201A]"
      }`}
    >
      {/* Top Header Admin */}
      <header
        className={`py-4 px-6 sticky top-0 z-40 shadow-md transition-colors duration-300 ${
          isDarkMode ? "bg-[#0A1F16] border-b border-white/10 text-white" : "bg-[#0F2A1F] text-white"
        }`}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/img/logo-256.png" alt="Logo" className="w-10 h-10 rounded-full" />
            <div>
              <span className="font-display font-bold text-lg leading-tight block">
                Painel Administrativo
              </span>
              <span className="text-[11px] text-[#F0DFA8] block">
                Chácara Santa Fé · Gestão de Reservas
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Botão de Modo Escuro / Claro */}
            <button
              onClick={toggleDarkMode}
              title={isDarkMode ? "Mudar para Modo Claro" : "Mudar para Modo Escuro"}
              className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            >
              {isDarkMode ? (
                <>
                  <Sun className="w-4 h-4 text-[#D4A72C]" />
                  <span className="hidden sm:inline">Modo Claro</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-blue-300" />
                  <span className="hidden sm:inline">Modo Escuro</span>
                </>
              )}
            </button>

            {/* Sininho de Notificações do Sistema */}
            <div className="relative">
              <button
                onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                className="relative p-2 text-white/80 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                title="Notificações do Sistema"
              >
                <Bell className="w-4 h-4" />
                {notifications.filter((n) => !n.is_read).length > 0 && (
                  <span className="absolute 1 top-1 right-1 w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse ring-2 ring-[#0F2A1F]" />
                )}
              </button>

              {/* Dropdown do Sininho */}
              {isNotificationsOpen && (
                <div
                  className={`absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border shadow-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${
                    isDarkMode ? "bg-[#0F2A1F] border-white/15 text-white" : "bg-white border-[#0F2A1F]/15 text-[#0F2A1F]"
                  }`}
                >
                  <div className={`p-3.5 border-b flex items-center justify-between ${isDarkMode ? "border-white/10" : "border-[#0F2A1F]/10"}`}>
                    <div className="flex items-center gap-2">
                      <Bell className="w-4 h-4 text-[#D4A72C]" />
                      <strong className="text-sm font-display">Notificações</strong>
                      {notifications.filter((n) => !n.is_read).length > 0 && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 font-bold border border-red-500/30">
                          {notifications.filter((n) => !n.is_read).length} novas
                        </span>
                      )}
                    </div>
                    {notifications.filter((n) => !n.is_read).length > 0 && (
                      <button
                        onClick={handleMarkAllAsRead}
                        className="text-[11px] text-[#D4A72C] hover:underline cursor-pointer"
                      >
                        Marcar lidas
                      </button>
                    )}
                  </div>

                  <div className={`max-h-80 overflow-y-auto divide-y ${isDarkMode ? "divide-white/10" : "divide-[#0F2A1F]/10"}`}>
                    {notifications.length === 0 ? (
                      <div className="py-8 text-center text-xs text-white/50">
                        Nenhuma notificação registrada.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => handleNotificationClick(n)}
                          className={`p-3 text-xs transition-colors cursor-pointer ${
                            !n.is_read
                              ? isDarkMode ? "bg-white/5 hover:bg-white/10" : "bg-amber-50/70 hover:bg-amber-50"
                              : isDarkMode ? "hover:bg-white/5 opacity-70" : "hover:bg-gray-50 opacity-70"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 mb-1">
                            <span className="font-semibold block">{n.title}</span>
                            {!n.is_read && <span className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0 mt-1" />}
                          </div>
                          <p className="text-[11px] opacity-80 leading-relaxed mb-1">{n.message}</p>
                          <span className="text-[10px] opacity-50 block">
                            {formatPurchaseDate(n.created_at)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <a
              href="/"
              target="_blank"
              rel="noreferrer"
              className="text-xs text-white/80 hover:text-white px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 transition-colors hidden sm:inline-flex"
            >
              Ver Site Público
            </a>
            <button
              onClick={loadData}
              disabled={isLoading}
              title="Atualizar dados"
              className="p-2 text-white/80 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
            </button>
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-red-600/80 hover:bg-red-600 text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </div>
      </header>

      {/* Barra de Abas do Administrador */}
      <div
        className={`border-b sticky top-[69px] z-30 transition-colors ${
          isDarkMode ? "bg-[#0A1F16]/95 border-white/10 backdrop-blur-md" : "bg-white border-[#0F2A1F]/10 shadow-xs backdrop-blur-md"
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-2 overflow-x-auto py-2.5">
          <button
            onClick={() => handleTabChange("agenda")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === "agenda"
                ? isDarkMode ? "bg-[#D4A72C] text-[#0F2A1F] shadow-md font-bold" : "bg-[#0F2A1F] text-white shadow-md font-bold"
                : isDarkMode ? "text-white/70 hover:text-white hover:bg-white/5" : "text-[#58695F] hover:text-[#0F2A1F] hover:bg-black/5"
            }`}
          >
            <CalendarIcon className="w-4 h-4" />
            Agenda & Reservas
          </button>

          <button
            onClick={() => handleTabChange("reports")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === "reports"
                ? isDarkMode ? "bg-[#D4A72C] text-[#0F2A1F] shadow-md font-bold" : "bg-[#0F2A1F] text-white shadow-md font-bold"
                : isDarkMode ? "text-white/70 hover:text-white hover:bg-white/5" : "text-[#58695F] hover:text-[#0F2A1F] hover:bg-black/5"
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            Relatórios & Eventos
          </button>

          <button
            onClick={() => handleTabChange("pricing")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === "pricing"
                ? isDarkMode ? "bg-[#D4A72C] text-[#0F2A1F] shadow-md font-bold" : "bg-[#0F2A1F] text-white shadow-md font-bold"
                : isDarkMode ? "text-white/70 hover:text-white hover:bg-white/5" : "text-[#58695F] hover:text-[#0F2A1F] hover:bg-black/5"
            }`}
          >
            <DollarSign className="w-4 h-4" />
            Valores & Eventos
          </button>

          <button
            onClick={() => handleTabChange("coupons")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === "coupons"
                ? isDarkMode ? "bg-[#D4A72C] text-[#0F2A1F] shadow-md font-bold" : "bg-[#0F2A1F] text-white shadow-md font-bold"
                : isDarkMode ? "text-white/70 hover:text-white hover:bg-white/5" : "text-[#58695F] hover:text-[#0F2A1F] hover:bg-black/5"
            }`}
          >
            <Tag className="w-4 h-4" />
            Cupons de Desconto
            {coupons.filter((c) => c.is_active).length > 0 && (
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                activeTab === "coupons" ? "bg-black/20 text-current" : "bg-[#D4A72C]/20 text-[#D4A72C]"
              }`}>
                {coupons.filter((c) => c.is_active).length}
              </span>
            )}
          </button>

          <button
            onClick={() => handleTabChange("notifications")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === "notifications"
                ? isDarkMode ? "bg-[#D4A72C] text-[#0F2A1F] shadow-md font-bold" : "bg-[#0F2A1F] text-white shadow-md font-bold"
                : isDarkMode ? "text-white/70 hover:text-white hover:bg-white/5" : "text-[#58695F] hover:text-[#0F2A1F] hover:bg-black/5"
            }`}
          >
            <Bell className="w-4 h-4" />
            Notificações & Contatos
          </button>

          {isTech && (
            <button
              onClick={() => handleTabChange("system")}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                activeTab === "system"
                  ? isDarkMode ? "bg-[#D4A72C] text-[#0F2A1F] shadow-md font-bold" : "bg-[#0F2A1F] text-white shadow-md font-bold"
                  : isDarkMode ? "text-white/70 hover:text-white hover:bg-white/5" : "text-[#58695F] hover:text-[#0F2A1F] hover:bg-black/5"
              }`}
            >
              <Settings className="w-4 h-4" />
              Sistema & Backup
            </button>
          )}
        </div>
      </div>

      {/* Feedback Toast */}
      {statusFeedback && (
        <div className="fixed top-20 right-6 z-50 animate-bounce">
          <div
            className={`px-5 py-3 rounded-xl shadow-2xl text-xs sm:text-sm font-semibold flex items-center gap-2 ${
              statusFeedback.type === "success"
                ? "bg-[#0F2A1F] text-[#F0DFA8] border border-[#D4A72C]"
                : "bg-red-900 text-white border border-red-500"
            }`}
          >
            {statusFeedback.type === "success" ? (
              <Check className="w-4 h-4 text-[#D4A72C]" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-300" />
            )}
            {statusFeedback.text}
          </div>
        </div>
      )}

      {/* Janela de Remarcar */}
      {remarcarReq && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => !isRemarcando && setRemarcarReq(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl ${isDarkMode ? "bg-[#0F2A1F] border-white/15 text-white" : "bg-white border-[#0F2A1F]/10 text-[#0F2A1F]"}`}
          >
            <h3 className="font-display font-bold text-lg flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-[#D4A72C]" />
              Remarcar reserva
            </h3>
            <p className={`text-sm mt-2 ${isDarkMode ? "text-white/70" : "text-[#58695F]"}`}>
              <strong>{remarcarReq.name}</strong> · {remarcarReq.event_type}
              <br />
              Data atual: <strong>{formatEventDate(remarcarReq.date)}</strong>
              {remarcarReq.payment_status === "approved_conflict" && <span className="text-red-400"> (já ocupada por outra reserva)</span>}
            </p>
            <label className="block text-xs font-semibold mt-5 mb-1.5 opacity-80">Nova data combinada com o cliente</label>
            <input
              type="date"
              value={remarcarDate}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setRemarcarDate(e.target.value)}
              className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${isDarkMode ? "bg-white/10 border border-white/15 text-white [color-scheme:dark]" : "bg-white border border-[#0F2A1F]/15"}`}
            />
            <p className={`text-xs mt-2 ${isDarkMode ? "text-white/50" : "text-[#58695F]"}`}>
              O sistema confere se a data está livre, confirma a reserva na nova data e envia um e-mail ao cliente.
            </p>
            <div className="flex justify-end gap-2 mt-6">
              <Button onClick={() => setRemarcarReq(null)} disabled={isRemarcando} variant="ghost" size="sm" className={`cursor-pointer ${isDarkMode ? "text-white" : ""}`}>
                Cancelar
              </Button>
              <Button onClick={handleRemarcar} disabled={!remarcarDate || isRemarcando} variant="gold" size="sm" className="font-bold flex items-center gap-1.5 cursor-pointer">
                {isRemarcando ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Confirmar nova data
              </Button>
            </div>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-8">
        {activeTab === "system" && isTech && (
          <AdminSistema isDarkMode={isDarkMode} showFeedback={showFeedback} />
        )}
        {activeTab === "reports" && (
          <AdminRelatorios
            requests={requests}
            isDarkMode={isDarkMode}
            formatEventDate={formatEventDate}
            formatPurchaseDate={formatPurchaseDate}
            onSelectDateInAgenda={(dateStr) => {
              handleTabChange("agenda");
              setTimeout(() => handleSelectBookingOnCalendar(dateStr), 80);
            }}
          />
        )}

        {activeTab === "agenda" && (
          <>
            {/* Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div
            className={`rounded-2xl p-6 border shadow-sm flex items-center gap-4 transition-colors ${
              isDarkMode
                ? "bg-[#0F2A1F] border-white/10 text-white"
                : "bg-white border-[#0F2A1F]/10 text-[#0F2A1F]"
            }`}
          >
            <div className="w-12 h-12 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
              <CalendarIcon className="w-6 h-6" />
            </div>
            <div>
              <span className={`text-xs uppercase font-bold ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
                Solicitações Pendentes
              </span>
              <h3 className="font-display text-2xl font-bold">
                {requests.filter((r) => r.status === "pending").length}
              </h3>
            </div>
          </div>

          <div
            className={`rounded-2xl p-6 border shadow-sm flex items-center gap-4 transition-colors ${
              isDarkMode
                ? "bg-[#0F2A1F] border-white/10 text-white"
                : "bg-white border-[#0F2A1F]/10 text-[#0F2A1F]"
            }`}
          >
            <div className="w-12 h-12 rounded-xl bg-green-500/20 text-green-400 flex items-center justify-center font-bold">
              <UserCheck className="w-6 h-6" />
            </div>
            <div>
              <span className={`text-xs uppercase font-bold ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
                Reservas Confirmadas
              </span>
              <h3 className="font-display text-2xl font-bold">
                {requests.filter((r) => r.status === "confirmed").length}
              </h3>
            </div>
          </div>

          <div
            className={`rounded-2xl p-6 border shadow-sm flex items-center gap-4 transition-colors ${
              isDarkMode
                ? "bg-[#0F2A1F] border-white/10 text-white"
                : "bg-white border-[#0F2A1F]/10 text-[#0F2A1F]"
            }`}
          >
            <div className="w-12 h-12 rounded-xl bg-red-500/20 text-red-400 flex items-center justify-center font-bold">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <span className={`text-xs uppercase font-bold ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
                Datas Bloqueadas
              </span>
              <h3 className="font-display text-2xl font-bold">{blockedDates.length}</h3>
            </div>
          </div>
        </div>

        {/* Section: Barra de Busca de Compras / Código Mercado Pago */}
        <div
          className={`rounded-3xl p-6 border shadow-sm transition-colors ${
            isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <Receipt className="w-5 h-5 text-[#D4A72C]" />
                Buscar Reserva por Código da Compra
              </h2>
              <p className={`text-xs mt-0.5 ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
                Localize rapidamente pelo <strong>Nº da transação do Mercado Pago</strong> (ex: do comprovante), ID da reserva, nome do cliente, data ou WhatsApp
              </p>
            </div>
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="text-xs text-[#D4A72C] hover:underline flex items-center gap-1 self-start sm:self-auto cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Limpar busca
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#D4A72C]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Digite o código da compra do comprovante MP (ex: 190394...), nome, telefone ou data..."
              className={`w-full rounded-2xl pl-11 pr-10 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#D4A72C] transition-all ${
                isDarkMode
                  ? "bg-white/5 border border-white/15 text-white placeholder-white/40 focus:bg-white/10"
                  : "bg-[#F6F8F3] border border-[#0F2A1F]/15 text-[#0F2A1F] placeholder-[#58695F]"
              }`}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full hover:bg-white/10 text-white/50 hover:text-white cursor-pointer"
                title="Limpar busca"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Resultados Rápidos da Busca */}
          {searchQuery.trim() && (
            <div className="mt-4 pt-4 border-t border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F0DFA8]">
                  {searchResults.length} {searchResults.length === 1 ? "reserva encontrada" : "reservas encontradas"} para "{searchQuery}":
                </span>
              </div>

              {searchResults.length === 0 ? (
                <div className="text-center py-6 text-xs text-white/50">
                  Nenhuma reserva encontrada com o termo informado. Verifique se o código ou nome foi digitado corretamente.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {searchResults.map((r) => {
                    const cleanPhone = (r.whatsapp || "").replace(/\D/g, "");
                    const zapUrl = `https://wa.me/55${cleanPhone}`;
                    return (
                      <div
                        key={r.id}
                        className={`p-4 rounded-2xl border transition-all ${
                          isDarkMode
                            ? "bg-[#132E22] border-white/10 hover:border-[#D4A72C]/50"
                            : "bg-[#F6F8F3] border-[#0F2A1F]/10 hover:border-[#D4A72C]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div>
                            <strong className="text-sm block">{r.name}</strong>
                            <span className="text-[11px] text-[#58695F] dark:text-white/60 block">
                              {r.event_type} ({r.guests})
                            </span>
                          </div>
                          <span
                            className={`text-[11px] px-2 py-0.5 rounded-full font-semibold border ${
                              r.status === "confirmed"
                                ? "bg-green-500/20 text-green-300 border-green-500/30"
                                : r.status === "pending"
                                ? "bg-amber-500/20 text-amber-300 border-amber-500/30"
                                : "bg-red-500/20 text-red-300 border-red-500/30"
                            }`}
                          >
                            {r.status === "confirmed" ? "Confirmada" : r.status === "pending" ? "Pendente" : "Recusada"}
                          </span>
                        </div>

                        <div className="space-y-1.5 text-xs mb-3">
                          <div className="flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-[#D4A72C] flex-shrink-0" />
                            <span className="text-white/70">Data da Compra:</span>
                            <strong className="text-white">{formatPurchaseDate(r.created_at)}</strong>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <CalendarIcon className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
                            <span className="text-white/70">Data do Evento:</span>
                            <strong className="text-white">{formatEventDate(r.date)}</strong>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                            <span className="text-white/60">Código MP:</span>
                            {r.payment_id ? (
                              <button
                                onClick={() => handleCopy(r.payment_id!)}
                                title="Clique para copiar o código"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[11px] font-mono font-bold text-[#F0DFA8] border border-[#D4A72C]/30 cursor-pointer"
                              >
                                #{r.payment_id}
                                {copiedId === r.payment_id ? (
                                  <Check className="w-3 h-3 text-green-400" />
                                ) : (
                                  <Copy className="w-3 h-3 text-white/40" />
                                )}
                              </button>
                            ) : (
                              <span className="text-white/40 italic">Sem código</span>
                            )}
                          </div>
                        </div>

                        <div className="flex gap-2 pt-2 border-t border-white/10">
                          <button
                            onClick={() => handleSelectBookingOnCalendar(r.date)}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-[#D4A72C]/20 hover:bg-[#D4A72C]/30 text-[#F0DFA8] text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <CalendarIcon className="w-3.5 h-3.5" />
                            Ver na Agenda
                          </button>
                          {cleanPhone && (
                            <a
                              href={zapUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="py-1.5 px-3 rounded-lg bg-green-500/20 hover:bg-green-500/30 text-green-300 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              WhatsApp
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Section: Calendário de Controle Rápido */}
        <div
          id="gerenciamento-calendario"
          className={`rounded-3xl p-6 sm:p-8 border shadow-sm transition-colors ${
            isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"
          }`}
        >
          <h2 className="font-display text-xl font-bold mb-2 flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-[#D4A72C]" />
            Gerenciamento Direto do Calendário
          </h2>
          <p className={`text-xs sm:text-sm mb-6 ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
            Clique em qualquer dia para ver o status, bloquear manualmente (com ou sem nome de cliente) ou liberar uma data.
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 flex justify-center text-[#0F2A1F]">
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={setSelectedDate}
                locale={ptBR}
                modifiers={{
                  blocked: (date) => blockedDates.includes(formatDateToStr(date)),
                  pending: (date) => pendingDates.includes(formatDateToStr(date)),
                }}
                modifiersClassNames={{
                  blocked: "!bg-red-500 !text-white font-bold",
                  pending: "!bg-amber-400 !text-black font-bold",
                }}
              />
            </div>

            <div
              className={`lg:col-span-5 rounded-2xl p-6 border transition-colors ${
                isDarkMode ? "bg-[#132E22] border-white/10" : "bg-[#F6F8F3] border-[#0F2A1F]/10"
              }`}
            >
              <h3 className="font-display font-bold text-base mb-3">
                Ações para a Data Selecionada
              </h3>

              {selectedDate ? (
                <div className="space-y-4">
                  <div
                    className={`p-3 rounded-xl border ${
                      isDarkMode ? "bg-white/5 border-white/10" : "bg-white border-[#0F2A1F]/10"
                    }`}
                  >
                    <span className={`text-xs block ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
                      Data:
                    </span>
                    <strong className="text-base capitalize">
                      {format(selectedDate, "EEEE, dd 'de' MMMM 'de' yyyy", { locale: ptBR })}
                    </strong>
                    <div className="mt-2 flex items-center gap-2">
                      <span className="text-xs">Status:</span>
                      {isSelectedBlocked ? (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 font-semibold border border-red-500/30">
                          Bloqueada / Ocupada
                        </span>
                      ) : isSelectedPending ? (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/30">
                          Pendente
                        </span>
                      ) : (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-green-500/20 text-green-300 font-semibold border border-green-500/30">
                          Disponível (Livre)
                        </span>
                      )}
                    </div>

                    {/* Detalhes de Reservas Vinculadas a esta data */}
                    {requestsOnSelectedDate.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-white/10 space-y-2">
                        <span className="text-[11px] font-semibold text-[#F0DFA8] block">
                          Reserva(s) cadastrada(s) para este dia:
                        </span>
                        {requestsOnSelectedDate.map((r) => (
                          <div
                            key={r.id}
                            className={`p-2.5 rounded-xl text-xs space-y-1.5 ${
                              isDarkMode
                                ? "bg-white/5 border border-white/10"
                                : "bg-white border border-[#0F2A1F]/10 shadow-xs"
                            }`}
                          >
                            <div className="flex items-center justify-between font-bold">
                              <span>{r.name}</span>
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                                  r.status === "confirmed"
                                    ? "bg-green-500/20 text-green-300"
                                    : r.status === "pending"
                                    ? "bg-amber-500/20 text-amber-300"
                                    : "bg-red-500/20 text-red-300"
                                }`}
                              >
                                {r.status === "confirmed" ? "Confirmada" : r.status === "pending" ? "Pendente" : "Recusada"}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 text-[11px] text-white/70">
                              <Clock className="w-3 h-3 text-[#D4A72C]" />
                              <span>Compra em: <strong className="text-white">{formatPurchaseDate(r.created_at)}</strong></span>
                            </div>

                            {r.payment_id && (
                              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/10">
                                <span className="text-white/60">Código MP:</span>
                                <button
                                  onClick={() => handleCopy(r.payment_id!)}
                                  className="font-mono text-[#F0DFA8] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                  title="Clique para copiar"
                                >
                                  #{r.payment_id}
                                  <Copy className="w-3 h-3 text-white/40" />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Formulário para Bloqueio Manual com Preço Customizado */}
                  <div className="space-y-3 pt-2">
                    <div>
                      <label
                        className={`block text-xs font-semibold mb-1 ${
                          isDarkMode ? "text-white/70" : "text-[#58695F]"
                        }`}
                      >
                        Nome do Cliente / Motivo
                      </label>
                      <input
                        type="text"
                        value={manualClientName}
                        onChange={(e) => setManualClientName(e.target.value)}
                        placeholder="Ex: Wellington Santos ou Manutenção"
                        className={`w-full rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-[#D4A72C] ${
                          isDarkMode
                            ? "bg-white/10 border border-white/20 text-white placeholder-white/40"
                            : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                        }`}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          className={`block text-xs font-semibold mb-1 ${
                            isDarkMode ? "text-white/70" : "text-[#58695F]"
                          }`}
                        >
                          WhatsApp / Telefone
                        </label>
                        <input
                          type="text"
                          value={manualWhatsapp}
                          onChange={(e) => setManualWhatsapp(e.target.value)}
                          placeholder="(62) 99999-9999"
                          className={`w-full rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-[#D4A72C] ${
                            isDarkMode
                              ? "bg-white/10 border border-white/20 text-white placeholder-white/40"
                              : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                          }`}
                        />
                      </div>

                      <div>
                        <label
                          className={`block text-xs font-semibold mb-1 ${
                            isDarkMode ? "text-white/70" : "text-[#58695F]"
                          }`}
                        >
                          Valor da Reserva (R$)
                        </label>
                        <input
                          type="number"
                          value={manualAmount}
                          onChange={(e) => setManualAmount(e.target.value)}
                          placeholder="Ex: 1500"
                          className={`w-full rounded-xl px-3 py-2 text-xs font-bold text-[#F0DFA8] focus:outline-none focus:border-[#D4A72C] ${
                            isDarkMode
                              ? "bg-white/10 border border-white/20 placeholder-white/40"
                              : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                          }`}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          className={`block text-xs font-semibold mb-1 ${
                            isDarkMode ? "text-white/70" : "text-[#58695F]"
                          }`}
                        >
                          Tipo de Evento
                        </label>
                        <select
                          value={manualEventType}
                          onChange={(e) => setManualEventType(e.target.value)}
                          className={`w-full rounded-xl px-2.5 py-2 text-xs focus:outline-none focus:border-[#D4A72C] ${
                            isDarkMode
                              ? "bg-[#132E22] border border-white/20 text-white"
                              : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                          }`}
                        >
                          <option value="Casamento">Casamento</option>
                          <option value="Festa Infantil">Festa Infantil</option>
                          <option value="Aniversário Adulto">Aniversário Adulto</option>
                          <option value="Estadia / Pernoite">Estadia / Pernoite</option>
                          <option value="Confraternização">Confraternização</option>
                          <option value="Outro">Outro</option>
                        </select>
                      </div>

                      <div>
                        <label
                          className={`block text-xs font-semibold mb-1 ${
                            isDarkMode ? "text-white/70" : "text-[#58695F]"
                          }`}
                        >
                          Convidados
                        </label>
                        <select
                          value={manualGuests}
                          onChange={(e) => setManualGuests(e.target.value)}
                          className={`w-full rounded-xl px-2.5 py-2 text-xs focus:outline-none focus:border-[#D4A72C] ${
                            isDarkMode
                              ? "bg-[#132E22] border border-white/20 text-white"
                              : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                          }`}
                        >
                          <option value="Até 30">Até 30 pessoas</option>
                          <option value="30 a 50">30 a 50 pessoas</option>
                          <option value="50 a 100">50 a 100 pessoas</option>
                          <option value="100 a 150">100 a 150 pessoas</option>
                          <option value="Mais de 150">Mais de 150 pessoas</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <Button
                        onClick={handleBlockDate}
                        variant="forest"
                        size="sm"
                        className="flex-1 text-xs cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5 mr-1" />
                        Bloquear Data
                      </Button>

                      {(isSelectedBlocked || isSelectedPending) && (
                        <Button
                          onClick={handleFreeDate}
                          variant="outline"
                          size="sm"
                          className="flex-1 text-xs text-red-400 border-red-500/40 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Unlock className="w-3.5 h-3.5 mr-1" />
                          Liberar Data
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className={`text-center py-12 text-xs sm:text-sm ${
                    isDarkMode ? "text-white/50" : "text-[#58695F]"
                  }`}
                >
                  Toque em um dia no calendário ao lado para visualizar e alterar seu status.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Section: Tabela de Pedidos e Solicitações de Reserva */}
        <div
          className={`rounded-3xl p-6 sm:p-8 border shadow-sm transition-colors ${
            isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="font-display text-xl font-bold">Todas as Solicitações de Reserva</h2>
              <p className={`text-xs sm:text-sm ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
                Gerencie clientes que solicitaram via site público ou agendamento online
              </p>
            </div>

            {/* Filtros de Status */}
            <div
              className={`flex items-center gap-1.5 p-1 rounded-xl border text-xs ${
                isDarkMode ? "bg-white/5 border-white/10" : "bg-[#F6F8F3] border-[#0F2A1F]/10"
              }`}
            >
              <button
                onClick={() => setStatusFilter("all")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  statusFilter === "all"
                    ? isDarkMode
                      ? "bg-[#D4A72C] text-[#0F2A1F] font-bold"
                      : "bg-[#0F2A1F] text-white"
                    : isDarkMode
                    ? "text-white/70 hover:text-white"
                    : "text-[#58695F] hover:text-[#0F2A1F]"
                }`}
              >
                Todas ({requests.length})
              </button>
              <button
                onClick={() => setStatusFilter("pending")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  statusFilter === "pending"
                    ? "bg-amber-500 text-white font-bold"
                    : isDarkMode
                    ? "text-white/70 hover:text-white"
                    : "text-[#58695F] hover:text-[#0F2A1F]"
                }`}
              >
                Pendentes
              </button>
              <button
                onClick={() => setStatusFilter("confirmed")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  statusFilter === "confirmed"
                    ? "bg-green-600 text-white font-bold"
                    : isDarkMode
                    ? "text-white/70 hover:text-white"
                    : "text-[#58695F] hover:text-[#0F2A1F]"
                }`}
              >
                Confirmadas
              </button>
              <button
                onClick={() => setStatusFilter("rejected")}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  statusFilter === "rejected"
                    ? "bg-red-600 text-white font-bold"
                    : isDarkMode
                    ? "text-white/70 hover:text-white"
                    : "text-[#58695F] hover:text-[#0F2A1F]"
                }`}
              >
                Recusadas
              </button>
            </div>
          </div>

          {filteredRequests.length === 0 ? (
            <div className={`text-center py-12 text-sm ${isDarkMode ? "text-white/50" : "text-[#58695F]"}`}>
              Nenhuma solicitação encontrada com o filtro selecionado.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr
                    className={`border-b text-xs uppercase tracking-wider ${
                      isDarkMode ? "border-white/10 text-white/60" : "border-[#0F2A1F]/10 text-[#58695F]"
                    }`}
                  >
                    <th className="py-3 px-4">Cliente</th>
                    <th className="py-3 px-4 whitespace-nowrap">Data da Compra</th>
                    <th className="py-3 px-4 whitespace-nowrap">Código / Transação MP</th>
                    <th className="py-3 px-4 whitespace-nowrap">Data do Evento</th>
                    <th className="py-3 px-4">WhatsApp</th>
                    <th className="py-3 px-4">Evento / Convidados</th>
                    <th className="py-3 px-4">Valor</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isDarkMode ? "divide-white/10" : "divide-[#0F2A1F]/10"}`}>
                  {filteredRequests.map((req) => {
                    const cleanPhone = (req.whatsapp || "").replace(/\D/g, "");
                    const zapUrl = `https://wa.me/55${cleanPhone}?text=${encodeURIComponent(
                      `Olá ${req.name}! Vi sua solicitação para a Chácara Santa Fé no dia ${formatEventDate(req.date)} (${req.event_type}). Vamos alinhar os detalhes da sua reserva?`
                    )}`;

                    return (
                      <tr
                        key={req.id}
                        className={`transition-colors ${
                          isDarkMode ? "hover:bg-white/5" : "hover:bg-[#F6F8F3]/60"
                        }`}
                      >
                        <td className="py-4 px-4">
                          <span className="font-semibold block">{req.name}</span>
                          <span className="text-[10px] text-white/50 block font-mono">
                            ID: {req.id ? req.id.slice(0, 8) : "N/A"}
                          </span>
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 font-medium text-xs">
                            <Clock className="w-3.5 h-3.5 text-[#D4A72C] flex-shrink-0" />
                            <span>{formatPurchaseDate(req.created_at)}</span>
                          </div>
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          {req.payment_id ? (
                            <button
                              onClick={() => handleCopy(req.payment_id!)}
                              title="Clique para copiar o Nº da transação do Mercado Pago"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-mono font-bold text-[#F0DFA8] border border-[#D4A72C]/30 transition-colors cursor-pointer"
                            >
                              <Receipt className="w-3.5 h-3.5 text-[#D4A72C]" />
                              #{req.payment_id}
                              {copiedId === req.payment_id ? (
                                <Check className="w-3 h-3 text-green-400" />
                              ) : (
                                <Copy className="w-3 h-3 text-white/40" />
                              )}
                            </button>
                          ) : (
                            <span className="text-xs text-white/40 italic">Sem transação</span>
                          )}
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          <button
                            onClick={() => handleSelectBookingOnCalendar(req.date)}
                            title="Ver data no calendário"
                            className="font-medium hover:text-[#D4A72C] transition-colors inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CalendarIcon className="w-3.5 h-3.5 text-blue-400" />
                            {formatEventDate(req.date)}
                          </button>
                        </td>
                        <td className="py-4 px-4 text-xs">
                          <span className="font-medium block">{req.event_type}</span>
                          <span className={isDarkMode ? "text-white/60" : "text-[#58695F]"}>{req.guests}</span>
                        </td>
                        <td className="py-4 px-4 font-bold text-[#F0DFA8]">
                          {req.amount ? `R$ ${Number(req.amount).toLocaleString("pt-BR")},00` : "A combinar"}
                        </td>
                        <td className="py-4 px-4">
                          {req.status === "pending" && req.payment_status === "approved_conflict" ? (
                            <span title="Pagamento aprovado, mas a data já estava ocupada. Combine nova data com o cliente e use Remarcar." className="px-2.5 py-1 rounded-full text-xs font-semibold bg-red-500/20 text-red-300 border border-red-500/40 whitespace-nowrap">
                              Pago · data ocupada
                            </span>
                          ) : req.status === "pending" && req.payment_status === "approved_underpaid" ? (
                            <span title="Pagamento aprovado com valor menor que o da reserva. Confira no Mercado Pago." className="px-2.5 py-1 rounded-full text-xs font-semibold bg-orange-500/20 text-orange-300 border border-orange-500/40 whitespace-nowrap">
                              Pago a menor
                            </span>
                          ) : req.status === "confirmed" ? (
                            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-green-500/20 text-green-300 border border-green-500/30">
                              Confirmada
                            </span>
                          ) : req.status === "pending" ? (
                            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              Pendente
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-red-500/20 text-red-300 border border-red-500/30">
                              Recusada
                            </span>
                          )}
                        </td>
                        <td className="py-4 px-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            {/* WhatsApp Button */}
                            <a
                              href={zapUrl}
                              target="_blank"
                              rel="noreferrer"
                              title="Conversar no WhatsApp"
                              className={`p-2 rounded-lg transition-colors ${
                                isDarkMode
                                  ? "bg-green-500/20 text-green-300 hover:bg-green-500/30"
                                  : "bg-green-50 text-green-700 hover:bg-green-100"
                              }`}
                            >
                              <MessageCircle className="w-4 h-4" />
                            </a>

                            {/* Remarcar Button */}
                            {(req.status === "confirmed" || req.payment_status === "approved_conflict") && (
                              <button
                                onClick={() => {
                                  setRemarcarReq(req);
                                  setRemarcarDate("");
                                }}
                                title="Remarcar para outra data"
                                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                                  req.payment_status === "approved_conflict"
                                    ? "bg-red-500/30 text-red-200 hover:bg-red-500/40 ring-1 ring-red-400/60"
                                    : isDarkMode ? "bg-purple-500/20 text-purple-300 hover:bg-purple-500/30" : "bg-purple-50 text-purple-700 hover:bg-purple-100"
                                }`}
                              >
                                <CalendarIcon className="w-4 h-4" />
                              </button>
                            )}

                            {/* Aprovar Button */}
                            {req.status !== "confirmed" && req.payment_status !== "approved_conflict" && (
                              <button
                                onClick={() => handleApproveRequest(req)}
                                title="Aprovar e Confirmar Data"
                                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                                  isDarkMode
                                    ? "bg-blue-500/20 text-blue-300 hover:bg-blue-500/30"
                                    : "bg-blue-50 text-blue-700 hover:bg-blue-100"
                                }`}
                              >
                                <Check className="w-4 h-4" />
                              </button>
                            )}

                            {/* Recusar Button */}
                            {req.status !== "rejected" && (
                              <button
                                onClick={() => handleRejectRequest(req)}
                                title="Recusar Reserva"
                                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                                  isDarkMode
                                    ? "bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
                                    : "bg-amber-50 text-amber-700 hover:bg-amber-100"
                                }`}
                              >
                                <X className="w-4 h-4" />
                              </button>
                            )}

                            {/* Excluir Button */}
                            <button
                              onClick={() => handleDeleteRequest(req.id)}
                              title="Excluir Registro"
                              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                                isDarkMode
                                  ? "bg-red-500/20 text-red-300 hover:bg-red-500/30"
                                  : "bg-red-50 text-red-700 hover:bg-red-100"
                              }`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </>
    )}

    {/* ABA 2: VALORES & EVENTOS */}
    {activeTab === "pricing" && (
      <div className="space-y-8 animate-in fade-in duration-200">
        {/* Header da Aba */}
        <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold font-display flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-[#D4A72C]" />
                Tabela de Valores dos Eventos
              </h2>
              <p className={`text-xs sm:text-sm mt-1 ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
                Configure os valores cobrados por cada modalidade de evento e os acréscimos por quantidade de convidados. Os valores alterados atualizam instantaneamente no site público.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                onClick={handleResetPricing}
                variant="outline"
                size="sm"
                className="text-xs cursor-pointer border-white/20"
              >
                Restaurar Padrão
              </Button>
              <Button
                onClick={handleSavePricing}
                disabled={isSavingPricing}
                variant="gold"
                size="sm"
                className="text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {isSavingPricing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Salvar Preços
              </Button>
            </div>
          </div>
        </div>

        {/* 1. Valores Base por Tipo de Celebração */}
        <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"}`}>
          <h3 className="font-display font-bold text-lg mb-1 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#D4A72C]" />
            1. Valores Base por Tipo de Celebração
          </h3>
          <p className={`text-xs mb-6 ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
            Defina o valor base inicial de locação para cada modalidade de evento.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.entries(pricingConfig.eventPrices).map(([eventType, price]) => (
              <div
                key={eventType}
                className={`p-4 rounded-2xl border transition-all ${
                  isDarkMode ? "bg-[#132E22] border-white/10 hover:border-[#D4A72C]/40" : "bg-[#F6F8F3] border-[#0F2A1F]/10 hover:border-[#D4A72C]"
                }`}
              >
                <label className="block text-xs font-bold uppercase tracking-wider mb-2">
                  {eventType}
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[#D4A72C]">
                    R$
                  </span>
                  <input
                    type="number"
                    min="1"
                    step="50"
                    value={price}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setPricingConfig((prev) => ({
                        ...prev,
                        eventPrices: { ...prev.eventPrices, [eventType]: val }
                      }));
                    }}
                    className={`w-full pl-11 pr-3 py-2.5 rounded-xl text-base font-bold text-[#F0DFA8] focus:outline-none focus:border-[#D4A72C] ${
                      isDarkMode ? "bg-white/10 border border-white/15" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 2. Acréscimos por Faixa de Convidados */}
        <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"}`}>
          <h3 className="font-display font-bold text-lg mb-1 flex items-center gap-2">
            <Users className="w-4 h-4 text-[#D4A72C]" />
            2. Adicional por Quantidade de Pessoas
          </h3>
          <p className={`text-xs mb-6 ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
            Acréscimo somado ao valor base conforme a quantidade de convidados selecionada pelo cliente.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.entries(pricingConfig.guestSurcharges).map(([tier, surcharge]) => (
              <div
                key={tier}
                className={`p-4 rounded-2xl border transition-all ${
                  isDarkMode ? "bg-[#132E22] border-white/10 hover:border-[#D4A72C]/40" : "bg-[#F6F8F3] border-[#0F2A1F]/10 hover:border-[#D4A72C]"
                }`}
              >
                <label className="block text-xs font-bold uppercase tracking-wider mb-2">
                  {tier} {tier === "Até 30" ? "(Sem taxa adicional)" : "pessoas"}
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[#D4A72C]">
                    + R$
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={surcharge}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setPricingConfig((prev) => ({
                        ...prev,
                        guestSurcharges: { ...prev.guestSurcharges, [tier]: val }
                      }));
                    }}
                    className={`w-full pl-14 pr-3 py-2.5 rounded-xl text-base font-bold text-[#F0DFA8] focus:outline-none focus:border-[#D4A72C] ${
                      isDarkMode ? "bg-white/10 border border-white/15" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 pt-6 border-t border-white/10 flex justify-end">
            <Button
              onClick={handleSavePricing}
              disabled={isSavingPricing}
              variant="gold"
              size="lg"
              className="px-8 font-bold flex items-center gap-2 cursor-pointer shadow-lg"
            >
              {isSavingPricing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
              Salvar Todas as Alterações de Preços
            </Button>
          </div>
        </div>
      </div>
    )}

    {/* ABA 3: CUPONS DE DESCONTO */}
    {activeTab === "coupons" && (
      <div className="space-y-8 animate-in fade-in duration-200">
        {/* Bloco de Sugestões Prontas de Cupons */}
        <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"}`}>
          <div className="mb-6">
            <span className="text-xs uppercase font-bold text-[#D4A72C] tracking-wider block">
              Recomendados para a Chácara Santa Fé
            </span>
            <h3 className="font-display font-bold text-xl mt-0.5">
              Sugestões Oficiais de Cupons de Desconto
            </h3>
            <p className={`text-xs sm:text-sm mt-1 ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
              Ative qualquer uma dessas estratégias promocionais prontas com apenas um clique.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {SUGGESTED_COUPONS.map((sug) => {
              const alreadyExists = coupons.some((c) => c.code === sug.code);
              return (
                <div
                  key={sug.code}
                  className={`p-4 rounded-2xl border flex flex-col justify-between transition-all ${
                    isDarkMode ? "bg-[#132E22] border-white/10 hover:border-[#D4A72C]/40" : "bg-[#F6F8F3] border-[#0F2A1F]/10 hover:border-[#D4A72C]"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="px-2.5 py-1 rounded-lg bg-[#D4A72C]/20 text-[#F0DFA8] font-mono font-bold text-xs border border-[#D4A72C]/30">
                        {sug.code}
                      </span>
                      <span className="text-xs font-bold text-green-400">
                        {sug.discount_type === "percentage" ? `${sug.discount_value}% OFF` : `R$ ${sug.discount_value} OFF`}
                      </span>
                    </div>
                    <p className={`text-xs mb-3 leading-relaxed ${isDarkMode ? "text-white/80" : "text-[#58695F]"}`}>
                      {sug.description}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-white/10 flex items-center justify-between">
                    <span className="text-[11px] opacity-60">
                      Mínimo: R$ {sug.min_amount}
                    </span>
                    <Button
                      onClick={() => handleActivateSuggestedCoupon(sug)}
                      disabled={alreadyExists}
                      variant={alreadyExists ? "outline" : "gold"}
                      size="sm"
                      className="text-xs cursor-pointer font-semibold"
                    >
                      {alreadyExists ? "Já Ativado" : "Ativar Cupom"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Criar Novo Cupom Personalizado */}
        <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"}`}>
          <h3 className="font-display font-bold text-lg mb-1 flex items-center gap-2">
            <PlusCircle className="w-5 h-5 text-[#D4A72C]" />
            Criar Cupom de Desconto Personalizado
          </h3>
          <p className={`text-xs mb-6 ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
            Crie um código exclusivo para um cliente específico ou campanha promocional.
          </p>

          <form onSubmit={handleCreateCoupon} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 opacity-80">
                  Código do Cupom *
                </label>
                <input
                  type="text"
                  required
                  value={newCouponCode}
                  onChange={(e) => setNewCouponCode(e.target.value.toUpperCase())}
                  placeholder="Ex: CLIENTE10"
                  className={`w-full px-4 py-2.5 rounded-xl font-mono text-sm uppercase font-bold focus:outline-none focus:border-[#D4A72C] ${
                    isDarkMode ? "bg-white/10 border border-white/20 text-white placeholder-white/30" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 opacity-80">
                  Tipo de Desconto
                </label>
                <select
                  value={newCouponType}
                  onChange={(e) => setNewCouponType(e.target.value as any)}
                  className={`w-full px-4 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${
                    isDarkMode ? "bg-[#132E22] border border-white/20 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                  }`}
                >
                  <option value="percentage">Porcentagem (%)</option>
                  <option value="fixed">Valor Fixo (R$)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 opacity-80">
                  Valor do Desconto *
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={newCouponValue}
                  onChange={(e) => setNewCouponValue(Number(e.target.value))}
                  placeholder={newCouponType === "percentage" ? "Ex: 10" : "Ex: 200"}
                  className={`w-full px-4 py-2.5 rounded-xl text-sm font-bold text-[#F0DFA8] focus:outline-none focus:border-[#D4A72C] ${
                    isDarkMode ? "bg-white/10 border border-white/20" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                  }`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 opacity-80">
                  Descrição do Cupom
                </label>
                <input
                  type="text"
                  value={newCouponDesc}
                  onChange={(e) => setNewCouponDesc(e.target.value)}
                  placeholder="Ex: Desconto especial noiva"
                  className={`w-full px-4 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${
                    isDarkMode ? "bg-white/10 border border-white/20 text-white placeholder-white/30" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 opacity-80">
                  Valor Mínimo da Reserva (R$)
                </label>
                <input
                  type="number"
                  min="0"
                  value={newCouponMin}
                  onChange={(e) => setNewCouponMin(Number(e.target.value))}
                  placeholder="0 para sem mínimo"
                  className={`w-full px-4 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${
                    isDarkMode ? "bg-white/10 border border-white/20 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider mb-1.5 opacity-80">
                  Limite de Usos (Opcional)
                </label>
                <input
                  type="number"
                  min="1"
                  value={newCouponMaxUses}
                  onChange={(e) => setNewCouponMaxUses(e.target.value)}
                  placeholder="Vazio = ilimitado"
                  className={`w-full px-4 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${
                    isDarkMode ? "bg-white/10 border border-white/20 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                  }`}
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                disabled={isCreatingCoupon}
                variant="gold"
                className="px-6 font-bold flex items-center gap-2 cursor-pointer shadow-md"
              >
                {isCreatingCoupon ? <RefreshCw className="w-4 h-4 animate-spin" /> : <PlusCircle className="w-4 h-4" />}
                Criar e Ativar Cupom
              </Button>
            </div>
          </form>
        </div>

        {/* Tabela de Cupons Cadastrados */}
        <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"}`}>
          <h3 className="font-display font-bold text-lg mb-4 flex items-center gap-2">
            <Tag className="w-5 h-5 text-[#D4A72C]" />
            Cupons Cadastrados no Sistema ({coupons.length})
          </h3>

          {coupons.length === 0 ? (
            <div className="text-center py-8 text-xs opacity-60">
              Nenhum cupom cadastrado ainda. Use os cupons sugeridos acima para começar.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className={`border-b text-xs uppercase tracking-wider ${isDarkMode ? "border-white/10 text-white/60" : "border-[#0F2A1F]/10 text-[#58695F]"}`}>
                    <th className="py-3 px-4">Código</th>
                    <th className="py-3 px-4">Desconto</th>
                    <th className="py-3 px-4">Descrição</th>
                    <th className="py-3 px-4">Mínimo</th>
                    <th className="py-3 px-4">Usos</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isDarkMode ? "divide-white/10" : "divide-[#0F2A1F]/10"}`}>
                  {coupons.map((c) => (
                    <tr key={c.id || c.code} className={`transition-colors ${isDarkMode ? "hover:bg-white/5" : "hover:bg-[#F6F8F3]/60"}`}>
                      <td className="py-4 px-4 font-mono font-bold text-[#F0DFA8] text-base">
                        {c.code}
                      </td>
                      <td className="py-4 px-4 font-bold text-green-400">
                        {c.discount_type === "percentage" ? `${c.discount_value}% OFF` : `R$ ${Number(c.discount_value).toLocaleString("pt-BR", { minimumFractionDigits: 2 })} OFF`}
                      </td>
                      <td className="py-4 px-4 text-xs opacity-80">
                        {c.description || "-"}
                      </td>
                      <td className="py-4 px-4 text-xs">
                        {c.min_amount ? `R$ ${Number(c.min_amount).toLocaleString("pt-BR")}` : "Sem mínimo"}
                      </td>
                      <td className="py-4 px-4 text-xs">
                        <span className="font-bold">{c.used_count || 0}</span>
                        {c.max_uses ? ` / ${c.max_uses}` : " (ilimitado)"}
                      </td>
                      <td className="py-4 px-4">
                        <button
                          onClick={() => handleToggleCoupon(c.id, c.is_active)}
                          className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                            c.is_active
                              ? "bg-green-500/20 text-green-300 border-green-500/30 hover:bg-green-500/30"
                              : "bg-red-500/20 text-red-300 border-red-500/30 hover:bg-red-500/30"
                          }`}
                        >
                          {c.is_active ? "Ativo" : "Inativo"}
                        </button>
                      </td>
                      <td className="py-4 px-4 text-right">
                        <button
                          onClick={() => handleDeleteCoupon(c.id, c.code)}
                          title="Excluir Cupom"
                          className="p-2 rounded-lg bg-red-500/10 text-red-300 hover:bg-red-500/20 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    )}

    {/* ABA 4: NOTIFICAÇÕES & CONTATOS */}
    {activeTab === "notifications" && (
      <div className="space-y-8 animate-in fade-in duration-200">
        {/* Header da Aba */}
        <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold font-display flex items-center gap-2">
                <Bell className="w-5 h-5 text-[#D4A72C]" />
                Central de Notificações & Contatos da Chácara
              </h2>
              <p className={`text-xs sm:text-sm mt-1 ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
                Configure os canais de recebimento de avisos de novas reservas para o <strong>Proprietário</strong> e a <strong>Gerente Comercial</strong>.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 self-start sm:self-auto">
            <Button
              onClick={handleSimulateNotification}
              variant="gold"
              size="sm"
              className="text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
            >
              <Sparkles className="w-4 h-4" />
              Testar Alerta no Sininho
            </Button>
            <Button
              onClick={handleTestExternalChannels}
              disabled={isTestingChannels}
              variant="gold"
              size="sm"
              className="text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {isTestingChannels ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
              Testar Envio de E-mail
            </Button>
            </div>
          </div>
        </div>

        {/* Configuração de Contatos */}
        <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"}`}>
          <h3 className="font-display font-bold text-lg mb-1 flex items-center gap-2">
            <Users className="w-4 h-4 text-[#D4A72C]" />
            Contatos do Proprietário e Gerente Comercial
          </h3>
          <p className={`text-xs mb-6 ${isDarkMode ? "text-white/60" : "text-[#58695F]"}`}>
            Estes dados são utilizados para o envio das confirmações de pagamento e alertas.
          </p>

          <form onSubmit={handleSaveContacts} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Bloco Proprietário */}
              <div className={`p-5 rounded-2xl border space-y-4 ${isDarkMode ? "bg-[#132E22] border-white/10" : "bg-[#F6F8F3] border-[#0F2A1F]/10"}`}>
                <div className="flex items-center gap-2 pb-2 border-b border-white/10">
                  <ShieldCheck className="w-4 h-4 text-[#D4A72C]" />
                  <strong className="text-sm">Dados do Proprietário</strong>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1 opacity-80">Nome Completo</label>
                  <input
                    type="text"
                    value={contactsConfig.ownerName}
                    onChange={(e) => setContactsConfig({ ...contactsConfig, ownerName: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${
                      isDarkMode ? "bg-white/10 border border-white/15 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1 opacity-80">E-mail para Receber Notificações</label>
                  <input
                    type="email"
                    value={contactsConfig.ownerEmail}
                    onChange={(e) => setContactsConfig({ ...contactsConfig, ownerEmail: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${
                      isDarkMode ? "bg-white/10 border border-white/15 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1 opacity-80">WhatsApp de Contato com DDD (aparece no e-mail do cliente)</label>
                  <input
                    type="tel"
                    value={contactsConfig.ownerWhatsapp}
                    onChange={(e) => setContactsConfig({ ...contactsConfig, ownerWhatsapp: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${
                      isDarkMode ? "bg-white/10 border border-white/15 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                    }`}
                  />
                </div>
              </div>

              {/* Bloco Gerente Comercial */}
              <div className={`p-5 rounded-2xl border space-y-4 ${isDarkMode ? "bg-[#132E22] border-white/10" : "bg-[#F6F8F3] border-[#0F2A1F]/10"}`}>
                <div className="flex items-center gap-2 pb-2 border-b border-white/10">
                  <UserCheck className="w-4 h-4 text-green-400" />
                  <strong className="text-sm">Dados da Gerente Comercial</strong>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1 opacity-80">Nome Completo</label>
                  <input
                    type="text"
                    value={contactsConfig.managerName}
                    onChange={(e) => setContactsConfig({ ...contactsConfig, managerName: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${
                      isDarkMode ? "bg-white/10 border border-white/15 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1 opacity-80">E-mail para Receber Notificações</label>
                  <input
                    type="email"
                    value={contactsConfig.managerEmail}
                    onChange={(e) => setContactsConfig({ ...contactsConfig, managerEmail: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${
                      isDarkMode ? "bg-white/10 border border-white/15 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                    }`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1 opacity-80">WhatsApp de Contato com DDD (aparece no e-mail do cliente)</label>
                  <input
                    type="tel"
                    value={contactsConfig.managerWhatsapp}
                    onChange={(e) => setContactsConfig({ ...contactsConfig, managerWhatsapp: e.target.value })}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm focus:outline-none focus:border-[#D4A72C] ${
                      isDarkMode ? "bg-white/10 border border-white/15 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
                    }`}
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                disabled={isSavingContacts}
                variant="gold"
                size="lg"
                className="px-8 font-bold flex items-center gap-2 cursor-pointer shadow-md"
              >
                {isSavingContacts ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
                Salvar Dados de Contato
              </Button>
            </div>
          </form>
        </div>

        {/* Painel Explicativo dos Canais de Notificação */}
        <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${isDarkMode ? "bg-[#0F2A1F] border-white/10" : "bg-white border-[#0F2A1F]/10"}`}>
          <h3 className="font-display font-bold text-lg mb-4 flex items-center gap-2">
            <Send className="w-4 h-4 text-[#D4A72C]" />
            Como Funcionam as Notificações de Pagamento Aprovado
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className={`p-5 rounded-2xl border space-y-3 ${isDarkMode ? "bg-white/5 border-white/10" : "bg-[#F6F8F3] border-[#0F2A1F]/10"}`}>
              <div className="w-10 h-10 rounded-xl bg-[#D4A72C]/20 text-[#D4A72C] flex items-center justify-center font-bold">
                <Bell className="w-5 h-5" />
              </div>
              <strong className="text-sm block">1. Sininho do Painel (Ativo)</strong>
              <p className="text-xs opacity-75 leading-relaxed">
                Sempre que um cliente faz uma reserva ou o Mercado Pago confirma o pagamento, o sino no topo do painel acende com badge vermelho e registra o evento em tempo real.
              </p>
            </div>

            <div className={`p-5 rounded-2xl border space-y-3 ${isDarkMode ? "bg-white/5 border-white/10" : "bg-[#F6F8F3] border-[#0F2A1F]/10"}`}>
              <div className="w-10 h-10 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center font-bold">
                <Mail className="w-5 h-5" />
              </div>
              <strong className="text-sm block">2. Notificações por E-mail (automático)</strong>
              <p className="text-xs opacity-75 leading-relaxed">
                O cliente recebe o e-mail oficial "Sua data está confirmada" com os dados da reserva, e o proprietário e a gerente recebem o resumo do pagamento (via Gmail da Chácara).
              </p>
            </div>
          </div>
        </div>
      </div>
    )}
      </main>
    </div>
  );
}
