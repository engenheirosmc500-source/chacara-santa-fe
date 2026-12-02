-- =========================================================================
-- SISTEMA & BACKUP (rode uma vez no SQL Editor do Supabase)
-- - Papel "tecnico" para a equipe técnica (acesso à página Sistema & Backup)
-- - Histórico dos backups
-- - Medição do armazenamento do banco
-- Seguro para rodar mais de uma vez.
-- =========================================================================

-- 1. Papel de cada administrador: 'admin' (proprietário/gerente) ou 'tecnico' (equipe técnica)
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'admin';
ALTER TABLE admin_users DROP CONSTRAINT IF EXISTS admin_users_role_check;
ALTER TABLE admin_users ADD CONSTRAINT admin_users_role_check CHECK (role IN ('admin', 'tecnico'));

CREATE OR REPLACE FUNCTION public.is_tech()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_users
    WHERE email = lower(coalesce(auth.jwt() ->> 'email', '')) AND role = 'tecnico'
  );
$$;
REVOKE ALL ON FUNCTION public.is_tech() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_tech() TO anon, authenticated;

-- Papel do usuário logado (o painel usa para mostrar ou esconder a aba técnica)
CREATE OR REPLACE FUNCTION public.admin_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.admin_users WHERE email = lower(coalesce(auth.jwt() ->> 'email', ''));
$$;
REVOKE ALL ON FUNCTION public.admin_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_role() TO authenticated;

-- 2. Histórico de backups (gravado pelo servidor)
CREATE TABLE IF NOT EXISTS backup_log (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  kind TEXT NOT NULL,          -- 'automatico' | 'manual' | 'restauracao'
  ok BOOLEAN NOT NULL DEFAULT TRUE,
  total_rows INTEGER,
  size_bytes INTEGER,
  destinations TEXT,           -- ex.: 'e-mail', 'download', 'google-drive'
  details TEXT
);
ALTER TABLE backup_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tecnico_le_backup_log" ON backup_log;
CREATE POLICY "tecnico_le_backup_log" ON backup_log FOR SELECT TO authenticated USING (public.is_tech());

-- 3. Medição do armazenamento (somente o servidor pode chamar)
CREATE OR REPLACE FUNCTION public.db_usage()
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT json_build_object(
    'database_bytes', pg_database_size(current_database()),
    'tables', (
      SELECT coalesce(json_agg(json_build_object('table', c.relname, 'bytes', pg_total_relation_size(c.oid))
                      ORDER BY pg_total_relation_size(c.oid) DESC), '[]'::json)
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
    )
  );
$$;
REVOKE ALL ON FUNCTION public.db_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.db_usage() TO service_role;

-- 4. Defina aqui o e-mail da equipe técnica (troque pelo e-mail real e rode esta linha).
--    O usuário também precisa existir em Authentication > Users.
-- INSERT INTO admin_users (email, role) VALUES ('email.do.tecnico@gmail.com', 'tecnico')
--   ON CONFLICT (email) DO UPDATE SET role = 'tecnico';
