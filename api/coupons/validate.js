import { getPricing, computeSubtotal, findCoupon, evaluateCoupon } from '../_lib/pricing.js';

// Valida um cupom para o formulário público, sem expor a lista de cupons.
// O subtotal é recalculado no servidor a partir do tipo de evento e convidados.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    let body = req.body || {};
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const code = String(body.code || '').trim().toUpperCase();
    if (!code) {
      return res.status(200).json({ valid: false, discountAmount: 0, message: 'Digite um código de cupom.' });
    }
    const pricing = await getPricing();
    const subtotal = computeSubtotal(pricing, body.eventType, body.guests);
    const result = evaluateCoupon(await findCoupon(code), subtotal);
    return res.status(200).json({ ...result, subtotal });
  } catch (err) {
    console.error('Erro ao validar cupom:', err);
    return res.status(500).json({ valid: false, discountAmount: 0, message: 'Erro ao validar cupom.' });
  }
}
