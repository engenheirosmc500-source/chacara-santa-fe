import { getSupabaseEnv, notifyBookingConfirmed, createAdminNotification, formatDateBR } from './notifications.js';
import { incrementCouponUse } from './pricing.js';

/**
 * Confirma uma reserva a partir de um pagamento APROVADO no Mercado Pago.
 *
 * A atualização só acontece se a reserva ainda estiver PENDENTE
 * (filtro status=eq.pending). Assim, se o webhook, o check-status e o sync
 * chegarem ao mesmo tempo, apenas um deles "ganha" e dispara as notificações —
 * o cliente e a equipe nunca recebem a mensagem em dobro.
 *
 * Também exige que o valor pago cubra o preço oficial da reserva (amount),
 * que é calculado e gravado pelo servidor ao gerar o PIX / checkout.
 *
 * @returns {Promise<{ confirmed: boolean, booking?: object }>}
 */
export async function confirmBookingFromPayment(bookingId, payment) {
  const { supabaseUrl, supabaseKey } = getSupabaseEnv();
  if (!supabaseUrl || !supabaseKey || !bookingId) return { confirmed: false };

  const headers = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json'
  };

  const paid = Number(payment.transaction_amount || 0);
  const patchRes = await fetch(
    `${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}&status=eq.pending&amount=lte.${(paid + 0.01).toFixed(2)}`,
    {
      method: 'PATCH',
      headers: { ...headers, Prefer: 'return=representation' },
      body: JSON.stringify({
        status: 'confirmed',
        payment_id: String(payment.id),
        payment_status: 'approved',
        amount: payment.transaction_amount
      })
    }
  );

  const rows = patchRes.ok ? await patchRes.json().catch(() => []) : [];
  if (!Array.isArray(rows) || rows.length === 0) {
    // Já confirmada, recusada pelo admin, inexistente ou valor pago insuficiente.
    await alertIfUnderpaid(supabaseUrl, headers, bookingId, payment);
    return { confirmed: false };
  }

  const booking = rows[0];

  // Bloqueia a data e remove dos pendentes
  await fetch(`${supabaseUrl}/rest/v1/blocked_dates`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ date: booking.date })
  }).catch(() => {});

  await fetch(`${supabaseUrl}/rest/v1/pending_dates?date=eq.${encodeURIComponent(booking.date)}`, {
    method: 'DELETE',
    headers
  }).catch(() => {});

  // Sininho do painel
  await createAdminNotification({
    title: '🎉 Pagamento Aprovado no Mercado Pago!',
    message: `A reserva de ${booking.name || 'Cliente'} para o dia ${formatDateBR(booking.date)} foi confirmada com sucesso (R$ ${Number(payment.transaction_amount ?? booking.amount).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}).`,
    type: 'booking_confirmed',
    booking_id: booking.id
  });

  if (booking.coupon_code) await incrementCouponUse(booking.coupon_code);

  // E-mail + WhatsApp (proprietário, gerente e cliente).
  // Precisa ser aguardado: na Vercel a função é congelada assim que responde.
  try {
    await notifyBookingConfirmed(booking, payment);
  } catch (e) {
    console.error('Erro ao disparar notificações externas:', e);
  }

  return { confirmed: true, booking };
}

// Pagamento aprovado com valor menor que o preço oficial: não confirma e avisa no sininho (uma vez por pagamento).
async function alertIfUnderpaid(supabaseUrl, headers, bookingId, payment) {
  try {
    const r = await fetch(
      `${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}&status=eq.pending&select=id,name,date,amount,payment_id`,
      { headers }
    );
    const rows = r.ok ? await r.json() : [];
    const b = Array.isArray(rows) ? rows[0] : null;
    if (!b || String(b.payment_id) === String(payment.id)) return; // já alertado para este pagamento
    await fetch(`${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ payment_id: String(payment.id), payment_status: 'approved_underpaid' })
    });
    await createAdminNotification({
      title: '⚠️ Pagamento com valor divergente',
      message: `${b.name || 'Cliente'} pagou R$ ${Number(payment.transaction_amount).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} para o dia ${formatDateBR(b.date)}, mas o valor da reserva é R$ ${Number(b.amount).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}. A reserva NÃO foi confirmada automaticamente. Verifique no Mercado Pago (pagamento ${payment.id}).`,
      type: 'system',
      booking_id: b.id
    });
  } catch (e) {
    console.error('Erro ao verificar pagamento divergente:', e);
  }
}
