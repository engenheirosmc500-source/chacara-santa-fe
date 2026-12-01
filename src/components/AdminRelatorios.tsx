import React, { useMemo, useState } from "react";
import {
  BarChart3,
  TrendingUp,
  Calendar as CalendarIcon,
  DollarSign,
  Heart,
  Cake,
  PartyPopper,
  Home,
  Users,
  Sparkles,
  Download,
  CheckCircle2,
  Clock,
  Award,
  Tag,
  MessageCircle,
  Search,
  CreditCard,
  UserCheck,
  X,
  ArrowUpRight
} from "lucide-react";
import { Button } from "@/components/ui/button";

export interface ReportBookingItem {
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

interface AdminRelatoriosProps {
  requests: ReportBookingItem[];
  isDarkMode: boolean;
  formatEventDate: (dateStr?: string) => string;
  formatPurchaseDate: (dateStr?: string) => string;
  onSelectDateInAgenda?: (dateStr: string) => void;
}

interface CategoryStyle {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeClass: string;
  barClass: string;
  accentText: string;
}

const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro"
];

const MONTH_SHORT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

const DEFAULT_EVENT_TYPES = [
  "Casamento",
  "Festa Infantil",
  "Aniversário Adulto",
  "Estadia / Pernoite",
  "Confraternização",
  "Outro"
];

const CATEGORY_STYLES: Record<string, CategoryStyle> = {
  Casamento: {
    label: "Casamentos",
    icon: Heart,
    badgeClass: "bg-rose-500/15 text-rose-400 border-rose-500/30",
    barClass: "bg-gradient-to-r from-rose-500 to-amber-400",
    accentText: "text-rose-400"
  },
  "Festa Infantil": {
    label: "Festas Infantis",
    icon: PartyPopper,
    badgeClass: "bg-sky-500/15 text-sky-400 border-sky-500/30",
    barClass: "bg-gradient-to-r from-sky-500 to-cyan-400",
    accentText: "text-sky-400"
  },
  "Aniversário Adulto": {
    label: "Aniversários Adulto",
    icon: Cake,
    badgeClass: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    barClass: "bg-gradient-to-r from-[#D4A72C] to-amber-300",
    accentText: "text-[#D4A72C]"
  },
  "Estadia / Pernoite": {
    label: "Estadias / Pernoites",
    icon: Home,
    badgeClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    barClass: "bg-gradient-to-r from-emerald-500 to-teal-400",
    accentText: "text-emerald-400"
  },
  Confraternização: {
    label: "Confraternizações",
    icon: Users,
    badgeClass: "bg-purple-500/15 text-purple-400 border-purple-500/30",
    barClass: "bg-gradient-to-r from-purple-500 to-fuchsia-400",
    accentText: "text-purple-400"
  },
  Outro: {
    label: "Outros Eventos",
    icon: Sparkles,
    badgeClass: "bg-slate-500/15 text-slate-300 border-slate-500/30",
    barClass: "bg-gradient-to-r from-slate-400 to-slate-300",
    accentText: "text-slate-300"
  }
};

function getCategoryStyle(eventType: string): CategoryStyle {
  return (
    CATEGORY_STYLES[eventType] || {
      label: eventType || "Outros",
      icon: Sparkles,
      badgeClass: "bg-[#D4A72C]/15 text-[#D4A72C] border-[#D4A72C]/30",
      barClass: "bg-gradient-to-r from-[#D4A72C] to-[#F0DFA8]",
      accentText: "text-[#D4A72C]"
    }
  );
}

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2
  });
}

function getLocalTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function extractYearMonth(
  item: ReportBookingItem,
  basis: "event" | "purchase"
): { year: string; month: string } | null {
  if (basis === "event") {
    if (!item.date || item.date.length < 7) return null;
    const parts = item.date.split("-");
    if (parts.length < 2) return null;
    return { year: parts[0], month: parts[1] };
  }
  if (!item.created_at) return null;
  const parsed = new Date(item.created_at);
  if (isNaN(parsed.getTime())) return null;
  return {
    year: String(parsed.getFullYear()),
    month: String(parsed.getMonth() + 1).padStart(2, "0")
  };
}

function countWeekendDaysInMonth(year: number, monthIndex0: number): number {
  const daysInMonth = new Date(year, monthIndex0 + 1, 0).getDate();
  let weekends = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dayOfWeek = new Date(year, monthIndex0, d).getDay();
    if (dayOfWeek === 5 || dayOfWeek === 6 || dayOfWeek === 0) weekends++;
  }
  return weekends;
}

export function AdminRelatorios({
  requests,
  isDarkMode,
  formatEventDate,
  formatPurchaseDate,
  onSelectDateInAgenda
}: AdminRelatoriosProps) {
  const currentYear = String(new Date().getFullYear());
  const todayStr = useMemo(() => getLocalTodayStr(), []);

  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [selectedMonth, setSelectedMonth] = useState<string>("all");
  const [dateBasis, setDateBasis] = useState<"event" | "purchase">("event");
  const [statusScope, setStatusScope] = useState<"confirmed" | "confirmed_pending" | "all">("confirmed");
  const [realizedFilter, setRealizedFilter] = useState<"all" | "realized" | "upcoming">("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [tableSearch, setTableSearch] = useState<string>("");
  const [chartMetric, setChartMetric] = useState<"revenue" | "count">("revenue");
  const [chartYear, setChartYear] = useState<string>(currentYear);

  // Anos disponíveis nos registros + ano atual
  const availableYears = useMemo(() => {
    const years = new Set<string>([currentYear]);
    requests.forEach((r) => {
      const ym = extractYearMonth(r, dateBasis);
      if (ym?.year && /^\d{4}$/.test(ym.year)) {
        years.add(ym.year);
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [requests, dateBasis, currentYear]);

  // Sincroniza o ano do gráfico quando o usuário escolhe um ano específico
  const activeChartYear = selectedYear !== "all" ? selectedYear : chartYear;

  // Registros filtrados por ano, mês e base de data (antes de filtrar status/categoria para ter contadores globais do período)
  const periodRecords = useMemo(() => {
    return requests.filter((r) => {
      const ym = extractYearMonth(r, dateBasis);
      if (!ym) return false;
      if (selectedYear !== "all" && ym.year !== selectedYear) return false;
      if (selectedMonth !== "all" && ym.month !== selectedMonth) return false;
      return true;
    });
  }, [requests, dateBasis, selectedYear, selectedMonth]);

  // Registros confirmados no período (base principal de faturamento real)
  const confirmedInPeriod = useMemo(
    () => periodRecords.filter((r) => r.status === "confirmed"),
    [periodRecords]
  );

  // Registros conforme escopo de status selecionado
  const scopedRecords = useMemo(() => {
    return periodRecords.filter((r) => {
      if (statusScope === "confirmed") return r.status === "confirmed";
      if (statusScope === "confirmed_pending") return r.status === "confirmed" || r.status === "pending";
      return true;
    });
  }, [periodRecords, statusScope]);

  // Métricas principais (KPIs)
  const kpis = useMemo(() => {
    const confirmedRevenue = confirmedInPeriod.reduce((acc, r) => acc + Number(r.amount || 0), 0);
    const pendingList = periodRecords.filter((r) => r.status === "pending");
    const pendingRevenue = pendingList.reduce((acc, r) => acc + Number(r.amount || 0), 0);
    const rejectedCount = periodRecords.filter((r) => r.status === "rejected").length;
    const totalDiscounts = confirmedInPeriod.reduce((acc, r) => acc + Number(r.discount_amount || 0), 0);

    const realizedEvents = confirmedInPeriod.filter((r) => r.date && r.date <= todayStr);
    const upcomingEvents = confirmedInPeriod.filter((r) => !r.date || r.date > todayStr);

    const avgTicket = confirmedInPeriod.length > 0 ? confirmedRevenue / confirmedInPeriod.length : 0;

    const onlineCount = confirmedInPeriod.filter((r) => Boolean(r.payment_id)).length;
    const manualCount = confirmedInPeriod.length - onlineCount;
    const onlineRevenue = confirmedInPeriod
      .filter((r) => Boolean(r.payment_id))
      .reduce((acc, r) => acc + Number(r.amount || 0), 0);

    const uniqueConfirmedDates = new Set(confirmedInPeriod.map((r) => r.date).filter(Boolean)).size;

    let occupancyLabel = `${uniqueConfirmedDates} dia(s) ocupado(s)`;
    if (selectedYear !== "all" && selectedMonth !== "all") {
      const y = Number(selectedYear);
      const m0 = Number(selectedMonth) - 1;
      const totalDays = new Date(y, m0 + 1, 0).getDate();
      const weekends = countWeekendDaysInMonth(y, m0);
      const pctMonth = Math.round((uniqueConfirmedDates / totalDays) * 100);
      occupancyLabel = `${pctMonth}% do mês (${weekends} dias de Sex–Dom no mês)`;
    }

    return {
      confirmedRevenue,
      confirmedCount: confirmedInPeriod.length,
      pendingCount: pendingList.length,
      pendingRevenue,
      rejectedCount,
      totalDiscounts,
      realizedCount: realizedEvents.length,
      realizedRevenue: realizedEvents.reduce((acc, r) => acc + Number(r.amount || 0), 0),
      upcomingCount: upcomingEvents.length,
      upcomingRevenue: upcomingEvents.reduce((acc, r) => acc + Number(r.amount || 0), 0),
      avgTicket,
      onlineCount,
      manualCount,
      onlineRevenue,
      uniqueConfirmedDates,
      occupancyLabel
    };
  }, [confirmedInPeriod, periodRecords, todayStr, selectedYear, selectedMonth]);

  // Agrupamento por tipo de evento (Casamento, Festa Infantil, Aniversário Adulto, etc.)
  const eventBreakdown = useMemo(() => {
    const typeNames = new Set<string>(DEFAULT_EVENT_TYPES);
    scopedRecords.forEach((r) => {
      if (r.event_type) typeNames.add(r.event_type);
    });

    const totalRevenueScope = scopedRecords.reduce((acc, r) => acc + Number(r.amount || 0), 0);
    const totalCountScope = scopedRecords.length;

    const items = Array.from(typeNames).map((eventType) => {
      const matching = scopedRecords.filter((r) => (r.event_type || "Outro") === eventType);
      const confirmedMatching = matching.filter((r) => r.status === "confirmed");
      const realized = confirmedMatching.filter((r) => r.date && r.date <= todayStr).length;
      const upcoming = confirmedMatching.filter((r) => !r.date || r.date > todayStr).length;
      const revenue = matching.reduce((acc, r) => acc + Number(r.amount || 0), 0);
      const count = matching.length;
      const shareCount = totalCountScope > 0 ? Math.round((count / totalCountScope) * 100) : 0;
      const shareRevenue = totalRevenueScope > 0 ? Math.round((revenue / totalRevenueScope) * 100) : 0;
      const avgTicket = count > 0 ? revenue / count : 0;

      return {
        eventType,
        count,
        realized,
        upcoming,
        revenue,
        shareCount,
        shareRevenue,
        avgTicket
      };
    });

    return items.sort((a, b) => b.count - a.count || b.revenue - a.revenue);
  }, [scopedRecords, todayStr]);

  const topCategory = useMemo(() => {
    const nonEmpty = eventBreakdown.filter((e) => e.count > 0);
    return nonEmpty.length > 0 ? nonEmpty[0] : null;
  }, [eventBreakdown]);

  // Evolução mensal dos 12 meses para o ano do gráfico
  const monthlySeries = useMemo(() => {
    const series = MONTH_SHORT.map((label, idx) => {
      const monthStr = String(idx + 1).padStart(2, "0");
      const inMonth = requests.filter((r) => {
        if (statusScope === "confirmed" && r.status !== "confirmed") return false;
        if (statusScope === "confirmed_pending" && r.status !== "confirmed" && r.status !== "pending") {
          return false;
        }
        const ym = extractYearMonth(r, dateBasis);
        return ym?.year === activeChartYear && ym?.month === monthStr;
      });
      const revenue = inMonth.reduce((acc, r) => acc + Number(r.amount || 0), 0);
      return {
        monthStr,
        label,
        fullName: MONTH_NAMES[idx],
        count: inMonth.length,
        revenue
      };
    });

    const maxRevenue = Math.max(...series.map((s) => s.revenue), 1);
    const maxCount = Math.max(...series.map((s) => s.count), 1);
    const yearTotalRevenue = series.reduce((acc, s) => acc + s.revenue, 0);
    const yearTotalCount = series.reduce((acc, s) => acc + s.count, 0);

    return { series, maxRevenue, maxCount, yearTotalRevenue, yearTotalCount };
  }, [requests, statusScope, dateBasis, activeChartYear]);

  // Perfil por faixa de convidados
  const guestBreakdown = useMemo(() => {
    const map = new Map<string, { guests: string; count: number; revenue: number }>();
    scopedRecords.forEach((r) => {
      const key = r.guests || "Não informado";
      const prev = map.get(key) || { guests: key, count: 0, revenue: 0 };
      prev.count += 1;
      prev.revenue += Number(r.amount || 0);
      map.set(key, prev);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [scopedRecords]);

  // Ranking de cupons usados no período
  const couponBreakdown = useMemo(() => {
    const map = new Map<string, { code: string; uses: number; discountTotal: number; revenueGenerated: number }>();
    scopedRecords.forEach((r) => {
      if (!r.coupon_code) return;
      const code = r.coupon_code.toUpperCase();
      const prev = map.get(code) || { code, uses: 0, discountTotal: 0, revenueGenerated: 0 };
      prev.uses += 1;
      prev.discountTotal += Number(r.discount_amount || 0);
      prev.revenueGenerated += Number(r.amount || 0);
      map.set(code, prev);
    });
    return Array.from(map.values()).sort((a, b) => b.uses - a.uses || b.revenueGenerated - a.revenueGenerated);
  }, [scopedRecords]);

  // Lista detalhada final ("quais eventos foram realizados / agendados")
  const detailedList = useMemo(() => {
    return scopedRecords
      .filter((r) => {
        if (selectedCategory !== "all" && (r.event_type || "Outro") !== selectedCategory) return false;
        if (realizedFilter === "realized" && (!r.date || r.date > todayStr)) return false;
        if (realizedFilter === "upcoming" && r.date && r.date <= todayStr) return false;
        if (tableSearch.trim()) {
          const q = tableSearch.toLowerCase().trim();
          const matchName = (r.name || "").toLowerCase().includes(q);
          const matchEvent = (r.event_type || "").toLowerCase().includes(q);
          const matchCode = (r.payment_id || r.id || "").toLowerCase().includes(q);
          const matchCoupon = (r.coupon_code || "").toLowerCase().includes(q);
          return matchName || matchEvent || matchCode || matchCoupon;
        }
        return true;
      })
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }, [scopedRecords, selectedCategory, realizedFilter, todayStr, tableSearch]);

  // Exportar CSV compatível com Excel Brasil
  const handleExportCsv = () => {
    const headers = [
      "Data do Evento",
      "Situacao Temporal",
      "Status",
      "Cliente",
      "WhatsApp",
      "Tipo de Evento",
      "Convidados",
      "Valor Pago (R$)",
      "Cupom",
      "Desconto (R$)",
      "Origem",
      "Codigo Transacao",
      "Data da Compra"
    ];

    const escapeCsv = (val: unknown) => `"${String(val ?? "").replace(/"/g, '""')}"`;

    const rows = detailedList.map((r) => {
      const isRealized = r.date && r.date <= todayStr;
      const statusLabel =
        r.status === "confirmed" ? "Confirmada" : r.status === "pending" ? "Pendente" : "Recusada";
      const temporalLabel = r.status === "confirmed" ? (isRealized ? "Realizado" : "Agendado") : statusLabel;
      return [
        formatEventDate(r.date),
        temporalLabel,
        statusLabel,
        r.name,
        r.whatsapp,
        r.event_type,
        r.guests,
        Number(r.amount || 0).toFixed(2).replace(".", ","),
        r.coupon_code || "",
        Number(r.discount_amount || 0).toFixed(2).replace(".", ","),
        r.payment_id ? "Online (Mercado Pago)" : "Manual (Admin)",
        r.payment_id || r.id,
        formatPurchaseDate(r.created_at)
      ]
        .map(escapeCsv)
        .join(";");
    });

    const csvContent = "\uFEFF" + [headers.map(escapeCsv).join(";"), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const periodLabel = `${selectedYear === "all" ? "todos-anos" : selectedYear}-${
      selectedMonth === "all" ? "todos-meses" : selectedMonth
    }`;
    link.href = url;
    link.download = `relatorio-chacara-santafe-${periodLabel}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const cardSurface = isDarkMode
    ? "bg-[#0F2A1F] border-white/10 text-white"
    : "bg-white border-[#0F2A1F]/10 text-[#0F2A1F]";
  const innerSurface = isDarkMode
    ? "bg-[#132E22] border-white/10"
    : "bg-[#F6F8F3] border-[#0F2A1F]/10";
  const mutedText = isDarkMode ? "text-white/60" : "text-[#58695F]";

  const periodTitle = `${selectedMonth === "all" ? "Todos os meses" : MONTH_NAMES[Number(selectedMonth) - 1]} · ${
    selectedYear === "all" ? "Todos os anos" : selectedYear
  }`;

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      {/* Cabeçalho & Filtros de Período */}
      <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm space-y-6 ${cardSurface}`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold font-display flex items-center gap-2.5">
              <BarChart3 className="w-6 h-6 text-[#D4A72C]" />
              Relatórios de Eventos & Faturamento
            </h2>
            <p className={`text-xs sm:text-sm mt-1 ${mutedText}`}>
              Acompanhe quantos casamentos, aniversários e festas foram realizados, o total de valor entrado e o desempenho mensal da Chácara Santa Fé.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={handleExportCsv}
              variant="gold"
              size="sm"
              className="text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Download className="w-4 h-4" />
              Exportar CSV (Excel)
            </Button>
          </div>
        </div>

        {/* Barra de Filtros */}
        <div className={`p-4 rounded-2xl border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 ${innerSurface}`}>
          <div>
            <label className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${mutedText}`}>
              Ano
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold focus:outline-none focus:border-[#D4A72C] cursor-pointer ${
                isDarkMode ? "bg-[#0A1F16] border border-white/15 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
              }`}
            >
              <option value="all">Todos os Anos</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  Ano de {y}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${mutedText}`}>
              Mês
            </label>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold focus:outline-none focus:border-[#D4A72C] cursor-pointer ${
                isDarkMode ? "bg-[#0A1F16] border border-white/15 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
              }`}
            >
              <option value="all">Todos os Meses (Anual)</option>
              {MONTH_NAMES.map((name, idx) => {
                const val = String(idx + 1).padStart(2, "0");
                return (
                  <option key={val} value={val}>
                    {name}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${mutedText}`}>
              Filtrar Data Por
            </label>
            <select
              value={dateBasis}
              onChange={(e) => setDateBasis(e.target.value as "event" | "purchase")}
              className={`w-full px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold focus:outline-none focus:border-[#D4A72C] cursor-pointer ${
                isDarkMode ? "bg-[#0A1F16] border border-white/15 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
              }`}
            >
              <option value="event">Data do Evento (Agenda)</option>
              <option value="purchase">Data da Compra / Entrada</option>
            </select>
          </div>

          <div>
            <label className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${mutedText}`}>
              Considerar Reservas
            </label>
            <select
              value={statusScope}
              onChange={(e) => setStatusScope(e.target.value as "confirmed" | "confirmed_pending" | "all")}
              className={`w-full px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold focus:outline-none focus:border-[#D4A72C] cursor-pointer ${
                isDarkMode ? "bg-[#0A1F16] border border-white/15 text-white" : "bg-white border border-[#0F2A1F]/15 text-[#0F2A1F]"
              }`}
            >
              <option value="confirmed">Somente Confirmados / Pagos</option>
              <option value="confirmed_pending">Confirmados + Pendentes</option>
              <option value="all">Todos (Incluindo Recusados)</option>
            </select>
          </div>
        </div>
      </div>

      {/* KPIs Principais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Card 1: Valor Entrado */}
        <div className={`rounded-2xl p-6 border shadow-sm space-y-2 ${cardSurface}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-bold uppercase tracking-wider ${mutedText}`}>
              Valor Entrado (Confirmado)
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
          <p className="font-display text-2xl sm:text-3xl font-bold text-emerald-400">
            {formatBRL(kpis.confirmedRevenue)}
          </p>
          <div className={`text-xs space-y-0.5 ${mutedText}`}>
            <p>Ticket médio: <strong>{formatBRL(kpis.avgTicket)}</strong></p>
            {kpis.pendingCount > 0 && (
              <p className="text-amber-400">
                + {formatBRL(kpis.pendingRevenue)} em {kpis.pendingCount} pendente(s)
              </p>
            )}
          </div>
        </div>

        {/* Card 2: Eventos Confirmados (Realizados vs Agendados) */}
        <div className={`rounded-2xl p-6 border shadow-sm space-y-2 ${cardSurface}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-bold uppercase tracking-wider ${mutedText}`}>
              Eventos no Período
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#D4A72C]/15 text-[#D4A72C] flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
          <p className="font-display text-2xl sm:text-3xl font-bold">
            {kpis.confirmedCount}{" "}
            <span className={`text-sm font-normal ${mutedText}`}>confirmado(s)</span>
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-semibold">
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              {kpis.realizedCount} já realizados
            </span>
            <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400 border border-sky-500/30">
              {kpis.upcomingCount} agendados
            </span>
          </div>
        </div>

        {/* Card 3: Tipo de Evento Mais Procurado */}
        <div className={`rounded-2xl p-6 border shadow-sm space-y-2 ${cardSurface}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-bold uppercase tracking-wider ${mutedText}`}>
              Evento Mais Procurado
            </span>
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center">
              <Award className="w-5 h-5" />
            </div>
          </div>
          {topCategory ? (
            <>
              <p className="font-display text-xl sm:text-2xl font-bold truncate">
                {topCategory.eventType}
              </p>
              <div className={`text-xs space-y-0.5 ${mutedText}`}>
                <p>
                  <strong>{topCategory.count}</strong> evento(s) ({topCategory.shareCount}% do total)
                </p>
                <p>Faturou: <strong className="text-[#D4A72C]">{formatBRL(topCategory.revenue)}</strong></p>
              </div>
            </>
          ) : (
            <p className={`text-sm pt-2 ${mutedText}`}>Sem eventos neste período</p>
          )}
        </div>

        {/* Card 4: Origem & Ocupação */}
        <div className={`rounded-2xl p-6 border shadow-sm space-y-2 ${cardSurface}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-bold uppercase tracking-wider ${mutedText}`}>
              Ocupação & Fechamentos
            </span>
            <div className="w-9 h-9 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>
          <p className="font-display text-xl sm:text-2xl font-bold">
            {kpis.uniqueConfirmedDates} <span className={`text-sm font-normal ${mutedText}`}>data(s)</span>
          </p>
          <div className={`text-xs space-y-0.5 ${mutedText}`}>
            <p>{kpis.occupancyLabel}</p>
            <p className="flex items-center gap-2 pt-0.5">
              <span className="inline-flex items-center gap-1">
                <CreditCard className="w-3 h-3 text-emerald-400" /> {kpis.onlineCount} online
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <UserCheck className="w-3 h-3 text-[#D4A72C]" /> {kpis.manualCount} manual
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Quantidade & Valor por Tipo de Evento */}
      <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${cardSurface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
          <div>
            <h3 className="font-display font-bold text-lg flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#D4A72C]" />
              Quantidade por Tipo de Evento ({periodTitle})
            </h3>
            <p className={`text-xs mt-0.5 ${mutedText}`}>
              Clique em qualquer modalidade abaixo para filtrar a lista de eventos realizados no final da página.
            </p>
          </div>
          {selectedCategory !== "all" && (
            <button
              onClick={() => setSelectedCategory("all")}
              className="text-xs font-semibold text-[#D4A72C] hover:underline flex items-center gap-1 cursor-pointer self-start sm:self-auto"
            >
              <X className="w-3.5 h-3.5" />
              Limpar filtro ({selectedCategory})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {eventBreakdown.map((item) => {
            const style = getCategoryStyle(item.eventType);
            const IconComp = style.icon;
            const isSelected = selectedCategory === item.eventType;

            return (
              <button
                key={item.eventType}
                type="button"
                onClick={() =>
                  setSelectedCategory(isSelected ? "all" : item.eventType)
                }
                className={`text-left p-5 rounded-2xl border transition-all cursor-pointer ${
                  isSelected
                    ? "ring-2 ring-[#D4A72C] border-[#D4A72C] shadow-lg"
                    : innerSurface + " hover:border-[#D4A72C]/50"
                }`}
              >
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${style.badgeClass}`}>
                      <IconComp className="w-5 h-5" />
                    </div>
                    <div>
                      <strong className="text-sm font-display block">{item.eventType}</strong>
                      <span className={`text-[11px] ${mutedText}`}>
                        {item.shareCount}% dos eventos
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-display text-2xl font-bold block leading-none">
                      {item.count}
                    </span>
                    <span className={`text-[10px] uppercase tracking-wider ${mutedText}`}>
                      {item.count === 1 ? "evento" : "eventos"}
                    </span>
                  </div>
                </div>

                {/* Barra proporcional de faturamento */}
                <div className={`w-full h-2 rounded-full overflow-hidden mb-3 ${isDarkMode ? "bg-white/10" : "bg-black/10"}`}>
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${style.barClass}`}
                    style={{ width: `${Math.max(item.shareRevenue, item.count > 0 ? 6 : 0)}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#D4A72C]">{formatBRL(item.revenue)}</span>
                  <span className={`text-[11px] ${mutedText}`}>
                    {item.realized} realiz. · {item.upcoming} agend.
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Evolução Mensal (Jan - Dez) */}
      <div className={`p-6 sm:p-8 rounded-3xl border shadow-sm ${cardSurface}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h3 className="font-display font-bold text-lg flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-[#D4A72C]" />
              Evolução Mês a Mês ({activeChartYear})
            </h3>
            <p className={`text-xs mt-0.5 ${mutedText}`}>
              Total em {activeChartYear}: <strong>{monthlySeries.yearTotalCount} evento(s)</strong> ·{" "}
              <strong className="text-emerald-400">{formatBRL(monthlySeries.yearTotalRevenue)}</strong>. Clique em um mês para filtrá-lo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedYear === "all" && (
              <select
                value={chartYear}
                onChange={(e) => setChartYear(e.target.value)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold focus:outline-none cursor-pointer ${
                  isDarkMode ? "bg-[#132E22] border border-white/15 text-white" : "bg-[#F6F8F3] border border-[#0F2A1F]/15 text-[#0F2A1F]"
                }`}
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    Gráfico {y}
                  </option>
                ))}
              </select>
            )}

            <div className={`inline-flex rounded-xl p-1 border ${innerSurface}`}>
              <button
                type="button"
                onClick={() => setChartMetric("revenue")}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  chartMetric === "revenue"
                    ? "bg-[#D4A72C] text-[#0F2A1F] font-bold"
                    : mutedText
                }`}
              >
                Valor (R$)
              </button>
              <button
                type="button"
                onClick={() => setChartMetric("count")}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  chartMetric === "count"
                    ? "bg-[#D4A72C] text-[#0F2A1F] font-bold"
                    : mutedText
                }`}
              >
                Qtd. Eventos
              </button>
            </div>
          </div>
        </div>

        {/* Gráfico de Barras Responsivo */}
        <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 sm:gap-3 items-end h-56 pt-8 pb-2">
          {monthlySeries.series.map((m) => {
            const val = chartMetric === "revenue" ? m.revenue : m.count;
            const maxVal = chartMetric === "revenue" ? monthlySeries.maxRevenue : monthlySeries.maxCount;
            const heightPct = val > 0 ? Math.max(Math.round((val / maxVal) * 100), 10) : 4;
            const isSelectedMonth = selectedMonth === m.monthStr && (selectedYear === "all" || selectedYear === activeChartYear);

            return (
              <button
                key={m.monthStr}
                type="button"
                onClick={() => {
                  if (selectedYear === "all") setSelectedYear(activeChartYear);
                  setSelectedMonth(isSelectedMonth ? "all" : m.monthStr);
                }}
                title={`${m.fullName}/${activeChartYear}: ${m.count} evento(s) · ${formatBRL(m.revenue)}`}
                className="group flex flex-col items-center justify-end h-full cursor-pointer focus:outline-none"
              >
                <span className={`text-[10px] font-bold mb-1.5 transition-opacity ${
                  val > 0 ? "opacity-90" : "opacity-30"
                }`}>
                  {chartMetric === "revenue"
                    ? val >= 1000
                      ? `${(val / 1000).toFixed(1).replace(".0", "")}k`
                      : val > 0
                        ? `R$${Math.round(val)}`
                        : "0"
                    : val}
                </span>

                <div className={`w-full max-w-[36px] flex-1 flex items-end rounded-t-xl overflow-hidden ${isDarkMode ? "bg-white/5" : "bg-black/5"}`}>
                  <div
                    className={`w-full rounded-t-xl transition-all duration-500 ${
                      isSelectedMonth
                        ? "bg-emerald-400 shadow-[0_0_15px_rgba(52,211,153,0.4)]"
                        : val > 0
                          ? "bg-gradient-to-t from-[#B08416] to-[#F0DFA8] group-hover:brightness-110"
                          : isDarkMode ? "bg-white/10" : "bg-black/10"
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>

                <span
                  className={`text-[11px] mt-2 font-semibold ${
                    isSelectedMonth ? "text-emerald-400 font-bold" : mutedText
                  }`}
                >
                  {m.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Insights Extras: Convidados & Cupons */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Perfil de Convidados */}
        <div className={`p-6 rounded-3xl border shadow-sm ${cardSurface}`}>
          <h3 className="font-display font-bold text-base sm:text-lg mb-1 flex items-center gap-2">
            <Users className="w-5 h-5 text-[#D4A72C]" />
            Público por Quantidade de Convidados
          </h3>
          <p className={`text-xs mb-5 ${mutedText}`}>
            Entenda qual o tamanho de evento que mais gera reservas e receita.
          </p>

          {guestBreakdown.length === 0 ? (
            <div className={`py-8 text-center text-xs ${mutedText}`}>
              Nenhum registro neste período.
            </div>
          ) : (
            <div className="space-y-3">
              {guestBreakdown.map((g) => {
                const pct = scopedRecords.length > 0 ? Math.round((g.count / scopedRecords.length) * 100) : 0;
                return (
                  <div key={g.guests} className={`p-3.5 rounded-2xl border ${innerSurface}`}>
                    <div className="flex items-center justify-between text-xs sm:text-sm font-semibold mb-1.5">
                      <span>{g.guests} convidados</span>
                      <div className="flex items-center gap-3">
                        <span className="text-[#D4A72C]">{formatBRL(g.revenue)}</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full ${isDarkMode ? "bg-white/10" : "bg-black/10"}`}>
                          {g.count} ({pct}%)
                        </span>
                      </div>
                    </div>
                    <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDarkMode ? "bg-white/10" : "bg-black/10"}`}>
                      <div className="h-full bg-[#D4A72C] rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Desempenho de Cupons & Descontos */}
        <div className={`p-6 rounded-3xl border shadow-sm ${cardSurface}`}>
          <h3 className="font-display font-bold text-base sm:text-lg mb-1 flex items-center gap-2">
            <Tag className="w-5 h-5 text-[#D4A72C]" />
            Uso de Cupons & Descontos Concedidos
          </h3>
          <p className={`text-xs mb-5 ${mutedText}`}>
            Total de descontos concedidos em reservas confirmadas: <strong className="text-[#D4A72C]">{formatBRL(kpis.totalDiscounts)}</strong>
          </p>

          {couponBreakdown.length === 0 ? (
            <div className={`p-6 rounded-2xl border text-center text-xs ${innerSurface} ${mutedText}`}>
              Nenhum cupom de desconto foi utilizado no período selecionado.
            </div>
          ) : (
            <div className="space-y-3">
              {couponBreakdown.map((c) => (
                <div key={c.code} className={`p-3.5 rounded-2xl border flex items-center justify-between ${innerSurface}`}>
                  <div>
                    <span className="font-mono font-bold text-sm text-[#D4A72C] block">{c.code}</span>
                    <span className={`text-[11px] ${mutedText}`}>
                      Desconto total dado: {formatBRL(c.discountTotal)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-sm font-bold block text-emerald-400">
                      {formatBRL(c.revenueGenerated)}
                    </span>
                    <span className={`text-[11px] ${mutedText}`}>{c.uses} utilização(ões)</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Lista Detalhada de Eventos do Período ("Quais eventos foram realizados") */}
      <div className={`rounded-3xl border shadow-sm overflow-hidden ${cardSurface}`}>
        <div className={`p-6 border-b space-y-4 ${isDarkMode ? "border-white/10" : "border-[#0F2A1F]/10"}`}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-bold text-lg flex items-center gap-2">
                <Clock className="w-5 h-5 text-[#D4A72C]" />
                Quais Eventos Foram Realizados / Agendados ({detailedList.length})
              </h3>
              <p className={`text-xs mt-0.5 ${mutedText}`}>
                Detalhamento completo de cada evento em <strong>{periodTitle}</strong>
                {selectedCategory !== "all" ? ` · Filtrado por: ${selectedCategory}` : ""}.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(["all", "realized", "upcoming"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setRealizedFilter(f)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    realizedFilter === f
                      ? "bg-[#D4A72C] text-[#0F2A1F] font-bold"
                      : isDarkMode
                        ? "bg-white/10 text-white/70 hover:bg-white/15"
                        : "bg-[#F6F8F3] text-[#58695F] hover:bg-gray-200"
                  }`}
                >
                  {f === "all" ? "Todos" : f === "realized" ? "Já Realizados" : "Agendados (Futuros)"}
                </button>
              ))}
            </div>
          </div>

          {/* Busca rápida dentro do relatório */}
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-[#D4A72C] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder="Buscar cliente, tipo de evento, cupom ou código..."
              className={`w-full pl-10 pr-4 py-2 rounded-xl text-xs sm:text-sm focus:outline-none focus:border-[#D4A72C] ${
                isDarkMode
                  ? "bg-[#132E22] border border-white/15 text-white placeholder-white/40"
                  : "bg-[#F6F8F3] border border-[#0F2A1F]/15 text-[#0F2A1F] placeholder-[#58695F]/60"
              }`}
            />
          </div>
        </div>

        {detailedList.length === 0 ? (
          <div className={`py-12 text-center text-sm ${mutedText}`}>
            Nenhum evento encontrado com os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className={`border-b text-[11px] uppercase tracking-wider ${
                  isDarkMode ? "bg-white/5 border-white/10 text-white/60" : "bg-[#F6F8F3] border-[#0F2A1F]/10 text-[#58695F]"
                }`}>
                  <th className="py-3.5 px-4">Data do Evento</th>
                  <th className="py-3.5 px-4">Cliente</th>
                  <th className="py-3.5 px-4">Modalidade / Convidados</th>
                  <th className="py-3.5 px-4">Situação</th>
                  <th className="py-3.5 px-4">Valor / Origem</th>
                  <th className="py-3.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDarkMode ? "divide-white/10" : "divide-[#0F2A1F]/10"}`}>
                {detailedList.map((req) => {
                  const isRealized = req.date && req.date <= todayStr;
                  const style = getCategoryStyle(req.event_type);

                  return (
                    <tr
                      key={req.id}
                      className={`transition-colors ${isDarkMode ? "hover:bg-white/5" : "hover:bg-[#F6F8F3]/60"}`}
                    >
                      <td className="py-3.5 px-4 font-semibold whitespace-nowrap">
                        <span className="block">{formatEventDate(req.date)}</span>
                        <span className={`text-[10px] font-normal ${mutedText}`}>
                          Compra: {formatPurchaseDate(req.created_at)}
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        <strong className="block">{req.name}</strong>
                        <span className={`text-xs ${mutedText}`}>{req.whatsapp}</span>
                      </td>

                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-full border ${style.badgeClass}`}>
                          {req.event_type}
                        </span>
                        <span className={`block text-xs mt-1 ${mutedText}`}>
                          {req.guests} convidados
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        {req.status === "confirmed" ? (
                          <span
                            className={`inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full font-semibold ${
                              isRealized
                                ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                                : "bg-sky-500/20 text-sky-400 border border-sky-500/30"
                            }`}
                          >
                            {isRealized ? "Realizado" : "Agendado"}
                          </span>
                        ) : req.status === "pending" ? (
                          <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                            Pendente
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full font-semibold bg-red-500/20 text-red-400 border border-red-500/30">
                            Recusado
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <strong className="text-[#D4A72C] block">
                          {formatBRL(Number(req.amount || 0))}
                        </strong>
                        <span className={`text-[10px] block ${mutedText}`}>
                          {req.payment_id ? "Mercado Pago" : "Manual Admin"}
                          {req.coupon_code ? ` · Cupom ${req.coupon_code}` : ""}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={`https://wa.me/${(req.whatsapp || "").replace(/\D/g, "")}?text=${encodeURIComponent(
                              `Olá ${req.name}, aqui é da Chácara Santa Fé sobre seu evento (${req.event_type}) no dia ${formatEventDate(req.date)}.`
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            title="Conversar no WhatsApp"
                            className="p-2 rounded-lg bg-green-500/15 text-green-400 hover:bg-green-500/25 transition-colors"
                          >
                            <MessageCircle className="w-4 h-4" />
                          </a>
                          {onSelectDateInAgenda && req.date && (
                            <button
                              type="button"
                              onClick={() => onSelectDateInAgenda(req.date)}
                              title="Ver data na Agenda"
                              className="p-2 rounded-lg bg-[#D4A72C]/15 text-[#D4A72C] hover:bg-[#D4A72C]/25 transition-colors cursor-pointer"
                            >
                              <ArrowUpRight className="w-4 h-4" />
                            </button>
                          )}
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
    </div>
  );
}
