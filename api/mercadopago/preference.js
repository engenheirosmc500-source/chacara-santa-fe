import { priceAndLockBooking, mpDate } from '../_lib/pricing.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const data = req.body || {};
    const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;

    if (!accessToken) {
      return res.status(400).json({
        error: 'MERCADO_PAGO_ACCESS_TOKEN não configurado nas variáveis da Vercel.',
        missingToken: true
      });
    }

    // Preço oficial calculado no servidor (o valor enviado pelo navegador é ignorado)
    const locked = await priceAndLockBooking(data.bookingId);
    if (locked.error) {
      return res.status(409).json({ error: locked.error, reason: locked.reason || null });
    }
    const amount = locked.price.finalAmount;
    const bookingEmail = locked.booking.email || data.email;

    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const origin = process.env.PUBLIC_URL || process.env.VITE_PUBLIC_URL || `${proto}://${host}`;
    const isLocal = origin.includes('localhost') || origin.includes('127.0.0.1') || origin.startsWith('http://');

    const rawName = (data.name || 'Cliente').trim();
    const nameParts = rawName.split(' ');
    const firstName = nameParts[0] || 'Cliente';
    const lastName = nameParts.slice(1).join(' ') || 'Hóspede';
    const cleanPhone = (data.whatsapp || '').replace(/\D/g, '');

    const preferencePayload = {
      items: [
        {
          id: `reserva-${data.bookingId || Date.now()}`,
          title: data.title || `Reserva Chácara Santa Fé - ${data.date}`,
          unit_price: amount,
          quantity: 1,
          currency_id: 'BRL',
          description: `Reserva para evento: ${data.eventType || 'Evento'} - ${data.guests || 'Convidados'}`
        }
      ],
      payer: {
        name: firstName,
        surname: lastName,
        email: bookingEmail || (cleanPhone ? `cliente${cleanPhone}@gmail.com` : 'cliente@chacarasantafe.com.br'),
        phone: {
          area_code: cleanPhone.length >= 10 ? cleanPhone.slice(0, 2) : '62',
          number: cleanPhone.length >= 10 ? cleanPhone.slice(2) : cleanPhone
        }
      },
      payment_methods: {
        excluded_payment_methods: [],
        excluded_payment_types: [],
        installments: 12
      },
      back_urls: {
        success: `${origin}/reserva-confirmada?booking_id=${data.bookingId}&date=${data.date}&name=${encodeURIComponent(data.name || '')}`,
        pending: `${origin}/reserva-confirmada?booking_id=${data.bookingId}&date=${data.date}&name=${encodeURIComponent(data.name || '')}&status=pending`,
        failure: `${origin}/reserva-confirmada?booking_id=${data.bookingId}&date=${data.date}&name=${encodeURIComponent(data.name || '')}&status=failure`
      },
      external_reference: locked.booking.id,
      expires: true,
      expiration_date_from: mpDate(new Date(Date.now() - 60 * 1000)),
      expiration_date_to: mpDate(locked.expiresAt),
      statement_descriptor: 'CHACARA SANTA FE'
    };

    // auto_return exige HTTPS e domínio público válido (o Mercado Pago rejeita localhost e http)
    if (!isLocal && origin.startsWith('https://')) {
      preferencePayload.auto_return = 'approved';
      preferencePayload.notification_url = `${origin}/api/mercadopago/webhook`;
    }

    const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(preferencePayload)
    });

    const mpJson = await mpRes.json();

    if (!mpRes.ok) {
      return res.status(mpRes.status).json({
        error: mpJson.message || 'Erro no Mercado Pago',
        details: mpJson
      });
    }

    return res.status(200).json({
      id: mpJson.id,
      init_point: mpJson.init_point,
      sandbox_init_point: mpJson.sandbox_init_point
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
