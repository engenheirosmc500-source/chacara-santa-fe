-- =========================================================================
-- SEGURANÇA - ETAPA 1 (somente adiciona; não muda nada do que já funciona)
-- Rode no SQL Editor do Supabase ANTES de publicar o código novo.
-- =========================================================================

-- 1. Lista de e-mails com acesso ao painel administrativo
CREATE TABLE IF NOT EXISTS admin_users (
  email TEXT PRIMARY KEY CHECK (email = lower(email)),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY; -- sem políticas: ninguém lê pelo site

INSERT INTO admin_users (email) VALUES ('chacarasantafeadmin@gmail.com'), ('gerenteadministrativa@gmail.com')
ON CONFLICT (email) DO NOTHING;

-- 2. Função que diz se o usuário logado é administrador
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_users
    WHERE email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

-- 3. Vistas públicas: o site vê só o necessário (sem nome, telefone ou e-mail de clientes)
CREATE OR REPLACE VIEW public_booking_dates AS
  SELECT date, status FROM booking_requests WHERE status IN ('pending', 'confirmed');

CREATE OR REPLACE VIEW public_pricing AS
  SELECT pricing_config FROM system_settings WHERE id = 'general';

GRANT SELECT ON public_booking_dates, public_pricing TO anon, authenticated;
