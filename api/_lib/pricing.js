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

/**
 * Busca a reserva pendente, recalcula o preço oficial e grava na reserva.
 * Retorna null se a reserva não existir ou não estiver pendente.
 */
export async function priceAndLockBooking(bookingId) {
  const { supabaseUrl } = getSupabaseEnv();
  if (!bookingId) return null;
  const r = await fetch(
    `${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}&select=*`,
    { headers: headers() }
  );
  const rows = r.ok ? await r.json().catch(() => []) : [];
  const booking = Array.isArray(rows) ? rows[0] : null;
  if (!booking || booking.status !== 'pending') return null;

  const price = await computeBookingPrice(booking);
  await fetch(`${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify({
      amount: price.finalAmount,
      original_amount: price.originalAmount,
      discount_amount: price.discountAmount,
      coupon_code: price.couponCode
    })
  });
  return { booking: { ...booking, amount: price.finalAmount, coupon_code: price.couponCode }, price };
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
