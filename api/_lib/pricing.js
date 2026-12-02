// Cálculo de preço e validação de cupom NO SERVIDOR.
// O valor enviado pelo navegador nunca é usado para cobrar: o servidor recalcula
// a partir da tabela de preços do painel e do cupom salvo no banco.
import { getSupabaseEnv } from './notifications.js';

// Deve espelhar DEFAULT_PRICING de src/lib/settings.ts (usado se o painel nunca salvou preços)
const DEFAULT_PRICING = {
  eventPrices: {
    Casamento: 2500,
    'Festa Infantil': 1500,
    'Aniversário Adulto': 1800,
    'Estadia / Pernoite': 1200,
    Confraternização: 2000,
    Outro: 1500
  },
  guestSurcharges: {
    'Até 30': 0,
    '30 a 50': 200,
    '50 a 100': 500,
    '100 a 150': 900,
    'Mais de 150': 1400
  }
};

const round2 = (n) => Math.round(Number(n) * 100) / 100;
const brl = (n) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2 });

function headers() {
  const { supabaseKey } = getSupabaseEnv();
  return { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, 'Content-Type': 'application/json' };
}

export async function getPricing() {
  const { supabaseUrl } = getSupabaseEnv();
  try {
    const r = await fetch(`${supabaseUrl}/rest/v1/system_settings?id=eq.general&select=pricing_config`, { headers: headers() });
    const rows = await r.json();
    const cfg = Array.isArray(rows) && rows[0]?.pricing_config;
    if (cfg?.eventPrices) return cfg;
  } catch (e) {
    console.error('Erro ao ler preços:', e);
  }
  return DEFAULT_PRICING;
}

export function computeSubtotal(pricing, eventType, guests) {
  const base = Number(pricing.eventPrices?.[eventType] || 1500);
  const surcharge = Number(pricing.guestSurcharges?.[guests] || 0);
  return base + surcharge;
}

export async function findCoupon(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return null;
  const { supabaseUrl } = getSupabaseEnv();
  const r = await fetch(`${supabaseUrl}/rest/v1/discount_coupons?code=eq.${encodeURIComponent(clean)}&select=*`, { headers: headers() });
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

// Mesmas regras e mensagens de validateCoupon (src/lib/settings.ts)
export function evaluateCoupon(coupon, subtotal) {
  const fail = (message) => ({ valid: false, discountAmount: 0, finalAmount: subtotal, message });
  if (!coupon) return fail('Cupom inválido ou não encontrado.');
  if (!coupon.is_active) return fail('Este cupom foi desativado.');
  if (coupon.expires_at && new Date() > new Date(coupon.expires_at)) return fail('Este cupom já expirou.');
  if (coupon.max_uses && coupon.used_count >= coupon.max_uses) return fail('Limite de utilizações deste cupom atingido.');
  if (coupon.min_amount && subtotal < Number(coupon.min_amount)) {
    return fail(`Este cupom é válido apenas para reservas a partir de R$ ${brl(coupon.min_amount)}.`);
  }

  let discount =
    coupon.discount_type === 'percentage'
      ? (subtotal * Number(coupon.discount_value)) / 100
      : Number(coupon.discount_value);
  if (discount > subtotal) discount = subtotal;
  const final = Math.max(1, subtotal - discount); // Mercado Pago exige ao menos R$ 1,00

  return {
    valid: true,
    code: coupon.code,
    discountAmount: round2(discount),
    finalAmount: round2(final),
    message: `Cupom ${coupon.code} aplicado com sucesso! Desconto de R$ ${brl(discount)}.`
  };
}

/** Preço oficial de uma reserva (tipo de evento + convidados + cupom), calculado no servidor. */
export async function computeBookingPrice({ event_type, guests, coupon_code }) {
  const pricing = await getPricing();
  const subtotal = computeSubtotal(pricing, event_type, guests);
  let discount = 0;
  let appliedCode = null;
  if (coupon_code) {
    const result = evaluateCoupon(await findCoupon(coupon_code), subtotal);
    if (result.valid) {
      discount = result.discountAmount;
      appliedCode = result.code;
    }
  }
  return {
    originalAmount: round2(subtotal),
    discountAmount: round2(discount),
    finalAmount: round2(Math.max(1, subtotal - discount)),
    couponCode: appliedCode
  };
}

// Tempo em que a data fica "em reserva" enquanto o cliente paga.
// O PIX e o link do cartão expiram no mesmo prazo (o Mercado Pago exige no mínimo 30 min para o PIX).
export const HOLD_MINUTES = 31;

const digits = (v) => String(v || '').replace(/\D/g, '');

/** Data/hora no formato aceito pelo Mercado Pago, no fuso de Brasília. */
export function mpDate(date) {
  const d = new Date(date.getTime() - 3 * 3600 * 1000);
  return d.toISOString().replace('Z', '-03:00');
}

/**
 * Confere se a data da reserva ainda pode ser paga:
 * - não pode estar confirmada para outra reserva nem bloqueada manualmente;
 * - se houver pedidos "em reserva" (prazo valendo), a data pertence a quem pediu PRIMEIRO.
 *   O mesmo cliente (mesmo e-mail ou WhatsApp) pode tentar de novo; os outros esperam.
 */
export async function checkDateAvailable(booking) {
  const { supabaseUrl } = getSupabaseEnv();
  const date = encodeURIComponent(booking.date);
  const now = encodeURIComponent(new Date().toISOString());
  const [blockedRes, confirmedRes, holdsRes] = await Promise.all([
    fetch(`${supabaseUrl}/rest/v1/blocked_dates?date=eq.${date}&select=date`, { headers: headers() }),
    fetch(`${supabaseUrl}/rest/v1/booking_requests?date=eq.${date}&status=eq.confirmed&id=neq.${booking.id}&select=id`, { headers: headers() }),
    fetch(`${supabaseUrl}/rest/v1/booking_requests?date=eq.${date}&status=eq.pending&hold_until=gt.${now}&select=id,email,whatsapp,created_at&order=created_at.asc`, { headers: headers() })
  ]);
  const blocked = (await blockedRes.json().catch(() => [])) || [];
  const confirmed = (await confirmedRes.json().catch(() => [])) || [];
  const holds = (await holdsRes.json().catch(() => [])) || [];

  if ((Array.isArray(blocked) && blocked.length) || (Array.isArray(confirmed) && confirmed.length)) {
    return { ok: false, reason: 'ocupada', message: 'Esta data acabou de ser reservada por outro cliente. Por favor, escolha outra data.' };
  }

  const sameClient = (h) => {
    if (h.id === booking.id) return true;
    const myEmail = String(booking.email || '').trim().toLowerCase();
    const myPhone = digits(booking.whatsapp);
    const sameEmail = myEmail && String(h.email || '').trim().toLowerCase() === myEmail;
    const samePhone = myPhone.length >= 8 && digits(h.whatsapp) === myPhone;
    return Boolean(sameEmail || samePhone);
  };
  const owner = Array.isArray(holds) && holds.length ? holds[0] : null; // pedido mais antigo com prazo valendo
  if (owner && !sameClient(owner)) {
    return {
      ok: false,
      reason: 'em_reserva',
      message: 'Esta data está sendo reservada por outro cliente neste momento. Tente novamente em até 30 minutos ou escolha outra data.'
    };
  }
  return { ok: true };
}

/**
 * Busca a reserva pendente, confere se a data está livre, recalcula o preço oficial,
 * grava na reserva e renova o prazo "em reserva" enquanto o cliente paga.
 * Retorna { error } se não puder seguir para o pagamento.
 */
export async function priceAndLockBooking(bookingId) {
  const { supabaseUrl } = getSupabaseEnv();
  if (!bookingId) return { error: 'Reserva não encontrada. Atualize a página e faça a solicitação novamente.' };
  const r = await fetch(
    `${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}&select=*`,
    { headers: headers() }
  );
  const rows = r.ok ? await r.json().catch(() => []) : [];
  const booking = Array.isArray(rows) ? rows[0] : null;
  if (!booking || booking.status !== 'pending') {
    return { error: 'Reserva não encontrada ou já processada. Atualize a página e faça a solicitação novamente.' };
  }

  const availability = await checkDateAvailable(booking);
  if (!availability.ok) return { error: availability.message, reason: availability.reason };

  const price = await computeBookingPrice(booking);
  const expiresAt = new Date(Date.now() + HOLD_MINUTES * 60 * 1000);
  await fetch(`${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({
      amount: price.finalAmount,
      original_amount: price.originalAmount,
      discount_amount: price.discountAmount,
      coupon_code: price.couponCode,
      hold_until: expiresAt.toISOString()
    })
  });
  return { booking: { ...booking, amount: price.finalAmount, coupon_code: price.couponCode }, price, expiresAt };
}

/** Conta +1 uso do cupom (chamado quando o pagamento é confirmado). */
export async function incrementCouponUse(code) {
  const coupon = await findCoupon(code);
  if (!coupon) return;
  const { supabaseUrl } = getSupabaseEnv();
  await fetch(`${supabaseUrl}/rest/v1/discount_coupons?id=eq.${coupon.id}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({ used_count: Number(coupon.used_count || 0) + 1 })
  }).catch(() => {});
}
