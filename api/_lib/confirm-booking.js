import { getSupabaseEnv, notifyBookingConfirmed, createAdminNotification, formatDateBR } from './notifications.js';

/**
 * Confirma uma reserva a partir de um pagamento APROVADO no Mercado Pago.
 *
 * A atualização só acontece se a reserva ainda estiver PENDENTE
 * (filtro status=eq.pending). Assim, se o webhook, o check-status e o sync
 * chegarem ao mesmo tempo, apenas um deles "ganha" e dispara as notificações —
 * o cliente e a equipe nunca recebem a mensagem em dobro.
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

  const patchRes = await fetch(
    `${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}&status=eq.pending`,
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
    // Já confirmada, recusada pelo admin ou inexistente: nada a fazer.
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

  // E-mail + WhatsApp (proprietário, gerente e cliente).
  // Precisa ser aguardado: na Vercel a função é congelada assim que responde.
  try {
    await notifyBookingConfirmed(booking, payment);
  } catch (e) {
    console.error('Erro ao disparar notificações externas:', e);
  }

  return { confirmed: true, booking };
}
