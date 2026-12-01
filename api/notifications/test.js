import { sendTestNotifications } from '../_lib/notifications.js';
import { isAdminRequest } from '../_lib/auth.js';

// Envia uma mensagem de teste por e-mail e WhatsApp SOMENTE para o proprietário
// e a gerente comercial cadastrados no painel (não aceita destinatários externos).
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!(await isAdminRequest(req))) {
    return res.status(401).json({ error: 'Acesso restrito ao administrador. Faça login novamente no painel.' });
  }
  try {
    const result = await sendTestNotifications();
    return res.status(200).json(result);
  } catch (err) {
    console.error('Erro no teste de notificações:', err);
    return res.status(500).json({ error: err.message });
  }
}
