import { confirmBookingFromPayment } from '../_lib/confirm-booking.js';

export default async function handler(req, res) {
  // O Mercado Pago envia notificações via POST ou GET
  try {
    const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

    let body = req.body || {};
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch (e) {}
    }

    const query = req.query || {};

    // Extrai o ID do pagamento com suporte a todos os formatos do Mercado Pago (v1, v2, IPN e Webhooks)
    let paymentId =
      query['data.id'] ||
      query.id ||
      query['data[id]'] ||
      body?.data?.id ||
      (body.type === 'payment' ? body.id : null) ||
      (body.action?.startsWith('payment.') ? body?.data?.id : null);

    if (!paymentId && (query.topic === 'payment' || body.topic === 'payment')) {
      paymentId = query.id || body.id;
    }

    if (!paymentId && body?.resource) {
      const match = String(body.resource).match(/payments\/(\d+)/);
      if (match) paymentId = match[1];
    }

    if (paymentId && accessToken && supabaseUrl && supabaseKey) {
      // 1. Consulta o pagamento diretamente na API do Mercado Pago (nunca confia no corpo da notificação)
      const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });

      if (mpRes.ok) {
        const payment = await mpRes.json();

        if (payment && payment.external_reference) {
          const bookingId = payment.external_reference;

          if (payment.status === 'approved') {
            // 2. Confirma a reserva, bloqueia a data, acende o sininho e envia e-mail/WhatsApp
            //    (só na primeira vez — notificações repetidas do Mercado Pago são ignoradas)
            await confirmBookingFromPayment(bookingId, payment);
          } else {
            // Se NÃO foi aprovado (pending, in_process, rejected, cancelled):
            // registra apenas o status do pagamento, sem bloquear a data
            // e sem mexer em reservas que já estão confirmadas.
            await fetch(`${supabaseUrl}/rest/v1/booking_requests?id=eq.${encodeURIComponent(bookingId)}&status=neq.confirmed`, {
              method: 'PATCH',
              headers: {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                payment_id: String(payment.id),
                payment_status: payment.status
              })
            });
          }
        }
      }
    }

    // Mercado Pago exige resposta HTTP 200 para confirmar recebimento
    return res.status(200).send('OK');
  } catch (err) {
    console.error('Erro no webhook Mercado Pago:', err);
    return res.status(200).send('OK');
  }
}
