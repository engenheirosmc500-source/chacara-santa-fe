import { getSupabaseEnv } from './notifications.js';

/**
 * Papel do usuário logado no painel ('admin' | 'tecnico'), ou null se não for administrador.
 * O navegador envia o token da sessão do Supabase em "Authorization: Bearer <token>".
 */
export async function getAdminInfo(req) {
  const { supabaseUrl, supabaseKey } = getSupabaseEnv();
  const token = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || !supabaseUrl || !supabaseKey) return null;
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${token}` }
    });
    if (!userRes.ok) return null;
    const user = await userRes.json();
    const email = String(user?.email || '').toLowerCase();
    if (!email) return null;
    const adminRes = await fetch(
      `${supabaseUrl}/rest/v1/admin_users?email=eq.${encodeURIComponent(email)}&select=*`,
      { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } }
    );
    const rows = await adminRes.json().catch(() => []);
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return { email, role: rows[0].role || 'admin' };
  } catch (e) {
    console.error('Erro ao verificar administrador:', e);
    return null;
  }
}

export async function getAdminRole(req) {
  return (await getAdminInfo(req))?.role ?? null;
}

export async function isAdminRequest(req) {
  return (await getAdminRole(req)) !== null;
}

export async function isTechRequest(req) {
  return (await getAdminRole(req)) === 'tecnico';
}
