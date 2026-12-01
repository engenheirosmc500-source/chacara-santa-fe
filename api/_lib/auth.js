import { getSupabaseEnv } from './notifications.js';

/**
 * Confere se a requisição vem de um administrador logado no painel.
 * O navegador envia o token da sessão do Supabase em "Authorization: Bearer <token>".
 */
export async function isAdminRequest(req) {
  const { supabaseUrl, supabaseKey } = getSupabaseEnv();
  const token = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || !supabaseUrl || !supabaseKey) return false;
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${token}` }
    });
    if (!userRes.ok) return false;
    const user = await userRes.json();
    const email = String(user?.email || '').toLowerCase();
    if (!email) return false;
    const adminRes = await fetch(
      `${supabaseUrl}/rest/v1/admin_users?email=eq.${encodeURIComponent(email)}&select=email`,
      { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } }
    );
    const rows = await adminRes.json().catch(() => []);
    return Array.isArray(rows) && rows.length > 0;
  } catch (e) {
    console.error('Erro ao verificar administrador:', e);
    return false;
  }
}
