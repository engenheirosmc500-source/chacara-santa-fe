import { getSupabaseEnv, notifyBookingConfirmed, notifyDateConflict, notifyRescheduled, createAdminNotification, formatDateBR } from './notifications.js';
import { incrementCouponUse, checkDateAvailable } from './pricing.js';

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

  // Data já ocupada (outra reserva confirmada ou bloqueio manual)? Não confirma: a equipe remarca com o cliente.
  const current = await getBooking(supabaseUrl, headers, bookingId);
  if (!current || current.status !== 'pending') return { confirmed: false };
  if (await isDateTaken(supabaseUrl, headers, current)) {
    await handleConflict(supabaseUrl, headers, current, payment);
    return { confirmed: false, conflict: true };
  }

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

  // O banco recusa uma segunda confirmação na mesma data (índice único): é um conflito de data.
  if (patchRes.status === 409) {
    await handleConflict(supabaseUrl, headers, current, payment);
    return { confirmed: false, conflict: true };
  }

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

async function getBooking(supabaseUrl, headers, bookingId) {
  const r = await fetch(`${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}&select=*`, { headers });
  const rows = r.ok ? await r.json().catch(() => []) : [];
  return Array.isArray(rows) ? rows[0] : null;
}

async function isDateTaken(supabaseUrl, headers, booking) {
  const date = encodeURIComponent(booking.date);
  const [b, c] = await Promise.all([
    fetch(`${supabaseUrl}/rest/v1/blocked_dates?date=eq.${date}&select=date`, { headers }),
    fetch(`${supabaseUrl}/rest/v1/booking_requests?date=eq.${date}&status=eq.confirmed&id=neq.${booking.id}&select=id`, { headers })
  ]);
  const blocked = b.ok ? await b.json().catch(() => []) : [];
  const confirmed = c.ok ? await c.json().catch(() => []) : [];
  return (Array.isArray(blocked) && blocked.length > 0) || (Array.isArray(confirmed) && confirmed.length > 0);
}

/**
 * Pagamento aprovado para uma data que já foi ocupada: a reserva NÃO é confirmada,
 * fica marcada como "paga · data ocupada", a equipe é avisada (sininho + e-mail)
 * para combinar uma nova data com o cliente, e o cliente recebe um e-mail explicando.
 * Acontece uma única vez por pagamento.
 */
async function handleConflict(supabaseUrl, headers, booking, payment) {
  try {
    if (booking.payment_status === 'approved_conflict' && String(booking.payment_id) === String(payment.id)) return;
    await fetch(`${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(booking.id)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        payment_id: String(payment.id),
        payment_status: 'approved_conflict',
        amount: payment.transaction_amount,
        hold_until: new Date().toISOString()
      })
    });
    await createAdminNotification({
      title: '⚠️ Pagamento recebido para data já ocupada',
      message: `${booking.name || 'Cliente'} pagou R$ ${Number(payment.transaction_amount).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} para o dia ${formatDateBR(booking.date)}, que já estava reservado. Entre em contato pelo WhatsApp (${booking.whatsapp || '-'}) para escolher uma nova data e use o botão "Remarcar" na lista de reservas.`,
      type: 'system',
      booking_id: booking.id
    });
    await notifyDateConflict({ ...booking, amount: payment.transaction_amount }, payment);
  } catch (e) {
    console.error('Erro ao tratar conflito de data:', e);
  }
}

/**
 * Remarca uma reserva para outra data (usado pelo painel, botão "Remarcar").
 * A nova data precisa estar livre: sem bloqueio, sem reserva confirmada e sem outro cliente "em reserva".
 * Se a reserva já estava confirmada, a data antiga é liberada.
 */
export async function rescheduleBooking(bookingId, newDate, byEmail) {
  const { supabaseUrl, supabaseKey } = getSupabaseEnv();
  const headers = { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, 'Content-Type': 'application/json' };

  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(newDate || ''))) throw new Error('Data inválida.');
  const today = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  if (newDate < today) throw new Error('Escolha uma data a partir de hoje.');

  const booking = await getBooking(supabaseUrl, headers, bookingId);
  if (!booking) throw new Error('Reserva não encontrada.');
  if (booking.status === 'rejected') throw new Error('Esta reserva foi recusada. Não é possível remarcar.');
  if (booking.date === newDate && booking.status === 'confirmed') throw new Error('A reserva já está nesta data.');

  const availability = await checkDateAvailable({ ...booking, date: newDate });
  if (!availability.ok) {
    throw new Error(availability.reason === 'em_reserva'
      ? 'Outro cliente está pagando esta data neste momento. Escolha outra data ou tente em 30 minutos.'
      : 'Esta data já está ocupada. Escolha outra data.');
  }

  const oldDate = booking.date;
  const wasConfirmed = booking.status === 'confirmed';
  const patch = await fetch(`${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}`, {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=representation' },
    body: JSON.stringify({
      date: newDate,
      status: 'confirmed',
      payment_status: booking.payment_status === 'approved_conflict' ? 'approved' : booking.payment_status,
      hold_until: new Date().toISOString()
    })
  });
  if (patch.status === 409) throw new Error('Esta data acabou de ser ocupada. Escolha outra data.');
  if (!patch.ok) throw new Error(`Não foi possível remarcar: ${(await patch.text()).slice(0, 200)}`);
  const updated = (await patch.json())[0];

  await fetch(`${supabaseUrl}/rest/v1/blocked_dates`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ date: newDate })
  }).catch(() => {});
  await fetch(`${supabaseUrl}/rest/v1/pending_dates?date=eq.${encodeURIComponent(newDate)}`, { method: 'DELETE', headers }).catch(() => {});
  if (wasConfirmed && oldDate !== newDate) {
    await fetch(`${supabaseUrl}/rest/v1/blocked_dates?date=eq.${encodeURIComponent(oldDate)}`, { method: 'DELETE', headers }).catch(() => {});
  }
  if (!wasConfirmed && updated.coupon_code) await incrementCouponUse(updated.coupon_code);

  await createAdminNotification({
    title: '📅 Reserva remarcada',
    message: `A reserva de ${updated.name || 'Cliente'} foi remarcada de ${formatDateBR(oldDate)} para ${formatDateBR(newDate)}${byEmail ? ` por ${byEmail}` : ''}.`,
    type: 'booking_confirmed',
    booking_id: updated.id
  });
  try {
    await notifyRescheduled(updated, oldDate);
  } catch (e) {
    console.error('Erro ao avisar remarcação:', e);
  }
  return { ok: true, booking: updated, oldDate };
}
