import { confirmBookingFromPayment } from '../_lib/confirm-booking.js';

export default async function handler(req, res) {
  try {
    const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

    if (!accessToken) {
      return res.status(400).json({ error: 'Access token não configurado' });
    }

    const mpRes = await fetch('https://api.mercadopago.com/v1/payments/search?sort=date_created&criteria=desc&limit=20', {
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    const mpData = await mpRes.json();
    const approvedPayments = (mpData.results || []).filter(p => p.status === 'approved' && p.external_reference);

    const synced = [];

    if (supabaseUrl && supabaseKey) {
      for (const payment of approvedPayments) {
        const bookingId = payment.external_reference;
        const { confirmed, booking } = await confirmBookingFromPayment(bookingId, payment);
        if (confirmed) {
          synced.push({ bookingId, date: booking.date, amount: payment.transaction_amount, paymentId: payment.id });
        }
      }
    }

    return res.status(200).json({ success: true, syncedCount: synced.length, synced, totalApproved: approvedPayments.length });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
