import { supabase, isSupabaseConfigured } from "./supabase";

export interface PricingConfig {
  eventPrices: {
    [key: string]: number;
  };
  guestSurcharges: {
    [key: string]: number;
  };
}

export interface ContactsConfig {
  ownerName: string;
  ownerEmail: string;
  ownerWhatsapp: string;
  managerName: string;
  managerEmail: string;
  managerWhatsapp: string;
}

export interface DiscountCoupon {
  id: string;
  code: string;
  description: string;
  discount_type: "percentage" | "fixed";
  discount_value: number;
  min_amount?: number;
  max_uses?: number | null;
  used_count: number;
  is_active: boolean;
  expires_at?: string | null;
  created_at?: string;
}

export interface AdminNotification {
  id: string;
  title: string;
  message: string;
  type: "booking_confirmed" | "booking_pending" | "system";
  booking_id?: string;
  is_read: boolean;
  created_at: string;
}

// Configuração padrão de preços
export const DEFAULT_PRICING: PricingConfig = {
  eventPrices: {
    Casamento: 2500,
    "Festa Infantil": 1500,
    "Aniversário Adulto": 1800,
    "Estadia / Pernoite": 1200,
    Confraternização: 2000,
    Outro: 1500
  },
  guestSurcharges: {
    "Até 30": 0,
    "30 a 50": 200,
    "50 a 100": 500,
    "100 a 150": 900,
    "Mais de 150": 1400
  }
};

// Contatos padrão
export const DEFAULT_CONTACTS: ContactsConfig = {
  ownerName: "Wellington (Proprietário)",
  ownerEmail: "chacarasantafeadmin@gmail.com",
  ownerWhatsapp: "5562981186284",
  managerName: "Gerente Comercial",
  managerEmail: "comercial.chacarasantafe@gmail.com",
  managerWhatsapp: "5562981186284"
};

// Sugestões oficiais de cupons que o administrador pode ativar com 1 clique
export const SUGGESTED_COUPONS: Omit<DiscountCoupon, "id" | "used_count">[] = [
  {
    code: "SANTAFE10",
    description: "10% de desconto especial para celebrações",
    discount_type: "percentage",
    discount_value: 10,
    min_amount: 1000,
    max_uses: 50,
    is_active: true
  },
  {
    code: "PRIMEIRAVISITA",
    description: "R$ 150 de desconto na primeira reserva da Chácara",
    discount_type: "fixed",
    discount_value: 150,
    min_amount: 1200,
    max_uses: 30,
    is_active: true
  },
  {
    code: "BEMVINDO100",
    description: "R$ 100 de desconto de boas-vindas",
    discount_type: "fixed",
    discount_value: 100,
    min_amount: 1000,
    max_uses: 100,
    is_active: true
  },
  {
    code: "VIPCLIENTE",
    description: "15% de desconto para clientes VIP e indicações",
    discount_type: "percentage",
    discount_value: 15,
    min_amount: 1500,
    max_uses: 20,
    is_active: true
  },
  {
    code: "FIMDESEMANA",
    description: "R$ 200 OFF para reservas de fim de semana",
    discount_type: "fixed",
    discount_value: 200,
    min_amount: 1800,
    max_uses: 15,
    is_active: true
  }
];

// 1. Carregar Configuração de Preços
export async function getPricingConfig(): Promise<PricingConfig> {
  const local = localStorage.getItem("santafe_pricing");
  let fallback = local ? JSON.parse(local) : DEFAULT_PRICING;

  if (!isSupabaseConfigured) return fallback;

  try {
    // Função pública que expõe apenas a tabela de preços (contatos ficam protegidos)
    const viaFn = await supabase.rpc("precos_publicos");
    let pricing = !viaFn.error ? viaFn.data : null;
    if (viaFn.error) {
      const { data } = await supabase.from("public_pricing").select("pricing_config").maybeSingle(); // compatibilidade
      pricing = data?.pricing_config ?? null;
    }

    if (pricing) {
      localStorage.setItem("santafe_pricing", JSON.stringify(pricing));
      return pricing;
    }
  } catch (e) {
    console.warn("Fallback to local pricing config:", e);
  }

  return fallback;
}

// 2. Salvar Configuração de Preços
export async function savePricingConfig(pricing: PricingConfig): Promise<boolean> {
  localStorage.setItem("santafe_pricing", JSON.stringify(pricing));

  if (!isSupabaseConfigured) return true;

  try {
    const { error } = await supabase.from("system_settings").upsert({
      id: "general",
      pricing_config: pricing,
      updated_at: new Date().toISOString()
    });
    return !error;
  } catch (e) {
    console.error("Erro ao salvar preços no Supabase:", e);
    return false;
  }
}

// 3. Carregar Configuração de Contatos
export async function getContactsConfig(): Promise<ContactsConfig> {
  const local = localStorage.getItem("santafe_contacts");
  let fallback = local ? JSON.parse(local) : DEFAULT_CONTACTS;

  if (!isSupabaseConfigured) return fallback;

  try {
    const { data } = await supabase
      .from("system_settings")
      .select("contacts_config")
      .eq("id", "general")
      .single();

    if (data?.contacts_config) {
      localStorage.setItem("santafe_contacts", JSON.stringify(data.contacts_config));
      return data.contacts_config;
    }
  } catch (e) {
    console.warn("Fallback to local contacts config:", e);
  }

  return fallback;
}

// 4. Salvar Configuração de Contatos
export async function saveContactsConfig(contacts: ContactsConfig): Promise<boolean> {
  localStorage.setItem("santafe_contacts", JSON.stringify(contacts));

  if (!isSupabaseConfigured) return true;

  try {
    const { error } = await supabase.from("system_settings").upsert({
      id: "general",
      contacts_config: contacts,
      updated_at: new Date().toISOString()
    });
    return !error;
  } catch (e) {
    console.error("Erro ao salvar contatos no Supabase:", e);
    return false;
  }
}

// 5. Carregar Cupons de Desconto
export async function getCoupons(): Promise<DiscountCoupon[]> {
  const local = localStorage.getItem("santafe_coupons");
  let fallback: DiscountCoupon[] = local ? JSON.parse(local) : (
    SUGGESTED_COUPONS.map((c, i) => ({
      ...c,
      id: `mock-coupon-${i}`,
      used_count: 0,
      created_at: new Date().toISOString()
    }))
  );

  if (!isSupabaseConfigured) return fallback;

  try {
    const { data, error } = await supabase
      .from("discount_coupons")
      .select("*")
      .order("created_at", { ascending: false });

    if (data && data.length > 0) {
      localStorage.setItem("santafe_coupons", JSON.stringify(data));
      return data as DiscountCoupon[];
    } else {
      // Se não houver cupons no banco, inicializa com o primeiro sugerido
      const initialCoupon = {
        code: "SANTAFE10",
        description: "10% de desconto de inauguração",
        discount_type: "percentage",
        discount_value: 10,
        min_amount: 500,
        max_uses: 100,
        used_count: 0,
        is_active: true
      };
      await supabase.from("discount_coupons").insert(initialCoupon);
      return [initialCoupon as any];
    }
  } catch (e) {
    console.warn("Fallback to local coupons:", e);
  }

  return fallback;
}

// 6. Salvar/Criar Cupom
export async function saveCoupon(coupon: Partial<DiscountCoupon>): Promise<boolean> {
  const upperCode = (coupon.code || "").trim().toUpperCase();
  if (!upperCode) return false;

  const newCoupon = {
    ...coupon,
    code: upperCode,
    is_active: coupon.is_active ?? true,
    used_count: coupon.used_count ?? 0
  };

  if (!isSupabaseConfigured) {
    const current = await getCoupons();
    const index = current.findIndex((c) => c.code === upperCode);
    if (index >= 0) {
      current[index] = { ...current[index], ...newCoupon } as DiscountCoupon;
    } else {
      current.unshift({ ...newCoupon, id: `coupon-${Date.now()}` } as DiscountCoupon);
    }
    localStorage.setItem("santafe_coupons", JSON.stringify(current));
    return true;
  }

  try {
    const { error } = await supabase.from("discount_coupons").upsert(newCoupon);
    return !error;
  } catch (e) {
    console.error("Erro ao salvar cupom:", e);
    return false;
  }
}

// 7. Excluir Cupom
export async function deleteCoupon(id: string): Promise<boolean> {
  if (!isSupabaseConfigured) {
    const current = await getCoupons();
    const filtered = current.filter((c) => c.id !== id);
    localStorage.setItem("santafe_coupons", JSON.stringify(filtered));
    return true;
  }

  try {
    const { error } = await supabase.from("discount_coupons").delete().eq("id", id);
    return !error;
  } catch (e) {
    console.error("Erro ao excluir cupom:", e);
    return false;
  }
}

// 8. Ativar/Desativar Cupom
export async function toggleCouponActive(id: string, isActive: boolean): Promise<boolean> {
  if (!isSupabaseConfigured) {
    const current = await getCoupons();
    const updated = current.map((c) => (c.id === id ? { ...c, is_active: isActive } : c));
    localStorage.setItem("santafe_coupons", JSON.stringify(updated));
    return true;
  }

  try {
    const { error } = await supabase
      .from("discount_coupons")
      .update({ is_active: isActive })
      .eq("id", id);
    return !error;
  } catch (e) {
    console.error("Erro ao alterar status do cupom:", e);
    return false;
  }
}

// 9. Validar Cupom de Desconto (no servidor: a lista de cupons não fica exposta no site)
export async function validateCoupon(
  code: string,
  currentAmount: number,
  context?: { eventType: string; guests: string }
): Promise<{
  valid: boolean;
  coupon?: Pick<DiscountCoupon, "code">;
  discountAmount: number;
  finalAmount: number;
  message: string;
}> {
  const cleanCode = (code || "").trim().toUpperCase();
  if (!cleanCode) {
    return { valid: false, discountAmount: 0, finalAmount: currentAmount, message: "Digite um código de cupom." };
  }

  try {
    const res = await fetch("/api/coupons/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: cleanCode, eventType: context?.eventType, guests: context?.guests })
    });
    const data = await res.json();
    return {
      valid: Boolean(data.valid),
      coupon: data.valid ? { code: data.code } : undefined,
      discountAmount: Number(data.discountAmount || 0),
      finalAmount: Number(data.finalAmount ?? currentAmount),
      message: data.message || (data.valid ? "Cupom aplicado." : "Cupom inválido.")
    };
  } catch (e) {
    return { valid: false, discountAmount: 0, finalAmount: currentAmount, message: "Erro ao validar cupom. Tente novamente." };
  }
}

// 10. Notificações do Sininho
export async function getNotifications(): Promise<AdminNotification[]> {
  const local = localStorage.getItem("santafe_notifications");
  const fallback: AdminNotification[] = local ? JSON.parse(local) : [];

  if (!isSupabaseConfigured) return fallback;

  try {
    const { data } = await supabase
      .from("admin_notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(30);

    if (data) {
      localStorage.setItem("santafe_notifications", JSON.stringify(data));
      return data as AdminNotification[];
    }
  } catch (e) {
    console.warn("Fallback to local notifications:", e);
  }

  return fallback;
}

export async function createNotification(notif: {
  title: string;
  message: string;
  type?: "booking_confirmed" | "booking_pending" | "system";
  booking_id?: string;
}): Promise<boolean> {
  const item: AdminNotification = {
    id: `notif-${Date.now()}`,
    title: notif.title,
    message: notif.message,
    type: notif.type || "booking_confirmed",
    booking_id: notif.booking_id,
    is_read: false,
    created_at: new Date().toISOString()
  };

  const current = await getNotifications();
  current.unshift(item);
  localStorage.setItem("santafe_notifications", JSON.stringify(current));

  if (!isSupabaseConfigured) return true;

  try {
    await supabase.from("admin_notifications").insert({
      title: notif.title,
      message: notif.message,
      type: notif.type || "booking_confirmed",
      booking_id: notif.booking_id,
      is_read: false
    });
    return true;
  } catch (e) {
    console.error("Erro ao criar notificação no Supabase:", e);
    return false;
  }
}

export async function markNotificationAsRead(id: string): Promise<boolean> {
  const current = await getNotifications();
  const updated = current.map((n) => (n.id === id ? { ...n, is_read: true } : n));
  localStorage.setItem("santafe_notifications", JSON.stringify(updated));

  if (!isSupabaseConfigured) return true;

  try {
    await supabase.from("admin_notifications").update({ is_read: true }).eq("id", id);
    return true;
  } catch (e) {
    return false;
  }
}

export async function markAllNotificationsAsRead(): Promise<boolean> {
  const current = await getNotifications();
  const updated = current.map((n) => ({ ...n, is_read: true }));
  localStorage.setItem("santafe_notifications", JSON.stringify(updated));

  if (!isSupabaseConfigured) return true;

  try {
    await supabase.from("admin_notifications").update({ is_read: true }).eq("is_read", false);
    return true;
  } catch (e) {
    return false;
  }
}
