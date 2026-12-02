-- =========================================================================
-- ESQUEMA DO BANCO DE DADOS SUPABASE PARA O SISTEMA DE AGENDAMENTO
-- CHÁCARA SANTA FÉ COM INTEGRAÇÃO MERCADO PAGO
-- =========================================================================

-- 1. Tabela de datas totalmente bloqueadas (indisponíveis / confirmadas)
CREATE TABLE IF NOT EXISTS blocked_dates (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  date TEXT NOT NULL UNIQUE, -- Formato: 'YYYY-MM-DD'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Tabela de datas com solicitação pendente de pagamento / aprovação
CREATE TABLE IF NOT EXISTS pending_dates (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  date TEXT NOT NULL UNIQUE, -- Formato: 'YYYY-MM-DD'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Tabela de solicitações e registros de reserva
CREATE TABLE IF NOT EXISTS booking_requests (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  date TEXT NOT NULL, -- Formato: 'YYYY-MM-DD'
  event_type TEXT NOT NULL,
  guests TEXT DEFAULT 'N/A',
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'confirmed' | 'rejected'
  payment_id TEXT,                        -- ID da transação no Mercado Pago
  payment_status TEXT,                    -- 'approved' | 'pending' | 'rejected'
  amount NUMERIC(10,2) DEFAULT 1200.00,  -- Valor total da reserva
  coupon_code TEXT,                       -- Cupom utilizado (opcional)
  discount_amount NUMERIC(10,2) DEFAULT 0,-- Valor do desconto aplicado
  original_amount NUMERIC(10,2),          -- Valor original antes do desconto
  email TEXT,                             -- E-mail do cliente (opcional)
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Garantir adição de colunas em bancos já criados
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS coupon_code TEXT;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10,2) DEFAULT 0;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS original_amount NUMERIC(10,2);
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS email TEXT;

-- Prazo em que a data fica "em reserva" enquanto o cliente paga (30 min)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'booking_requests' AND column_name = 'hold_until'
  ) THEN
    ALTER TABLE booking_requests ADD COLUMN hold_until TIMESTAMPTZ;
    UPDATE booking_requests SET hold_until = created_at + INTERVAL '30 minutes';
  END IF;
END $$;
ALTER TABLE booking_requests ALTER COLUMN hold_until SET DEFAULT (NOW() + INTERVAL '30 minutes');

-- Nunca duas reservas confirmadas para o mesmo dia
CREATE UNIQUE INDEX IF NOT EXISTS uniq_reserva_confirmada_por_data
  ON booking_requests (date) WHERE status = 'confirmed';

-- 4. Tabela de Cupons de Desconto
CREATE TABLE IF NOT EXISTS discount_coupons (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,              -- Ex: 'SANTAFE10', 'PRIMEIRAVISITA'
  description TEXT,                       -- Descrição amigável
  discount_type TEXT NOT NULL,            -- 'percentage' ou 'fixed'
  discount_value NUMERIC(10,2) NOT NULL,  -- 10 (para 10%) ou 150.00 (para R$ 150)
  min_amount NUMERIC(10,2) DEFAULT 0,     -- Valor mínimo para aplicar o cupom
  max_uses INTEGER DEFAULT NULL,          -- Limite de utilizações (NULL = ilimitado)
  used_count INTEGER DEFAULT 0,           -- Quantidade de vezes utilizado
  is_active BOOLEAN DEFAULT TRUE,         -- Se o cupom está ativo
  expires_at TIMESTAMPTZ DEFAULT NULL,    -- Data de validade (opcional)
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Tabela de Notificações Internas (Sininho do Painel Administrativo)
CREATE TABLE IF NOT EXISTS admin_notifications (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,                    -- Ex: '🎉 Pagamento Aprovado!'
  message TEXT NOT NULL,                  -- Ex: 'A reserva de Wellington para 15/01/2027 foi confirmada via Cartão.'
  type TEXT DEFAULT 'booking_confirmed',  -- 'booking_confirmed' | 'booking_pending' | 'system'
  booking_id TEXT,                        -- ID da reserva vinculada
  is_read BOOLEAN DEFAULT FALSE,          -- Se já foi visualizada
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Tabela de Configurações Gerais do Sistema (Preços e Contatos)
CREATE TABLE IF NOT EXISTS system_settings (
  id TEXT PRIMARY KEY DEFAULT 'general',
  pricing_config JSONB,                  -- Preços por tipo de evento e acréscimos por convidados
  contacts_config JSONB,                 -- Telefones e emails do proprietário e gerente
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. Índices para melhor desempenho de consulta
CREATE INDEX IF NOT EXISTS idx_blocked_dates_date ON blocked_dates(date);
CREATE INDEX IF NOT EXISTS idx_pending_dates_date ON pending_dates(date);
CREATE INDEX IF NOT EXISTS idx_booking_requests_date ON booking_requests(date);
CREATE INDEX IF NOT EXISTS idx_booking_requests_status ON booking_requests(status);
CREATE INDEX IF NOT EXISTS idx_discount_coupons_code ON discount_coupons(code);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_read ON admin_notifications(is_read);

-- 8. Habilitar Row Level Security (RLS)
ALTER TABLE blocked_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE pending_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE discount_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;

-- 9. Administradores e vistas públicas
-- 9.1 Lista de e-mails com acesso ao painel administrativo
CREATE TABLE IF NOT EXISTS admin_users (
  email TEXT PRIMARY KEY CHECK (email = lower(email)),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY; -- sem políticas: ninguém lê pelo site

INSERT INTO admin_users (email) VALUES ('chacarasantafeadmin@gmail.com'), ('gerenteadministrativa@gmail.com')
ON CONFLICT (email) DO NOTHING;

-- 9.2 Função que diz se o usuário logado é administrador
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
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 9.3 Funções públicas: o site vê só o necessário (sem nome, telefone ou e-mail de clientes)
CREATE OR REPLACE FUNCTION public.calendario_publico()
RETURNS TABLE (date TEXT, status TEXT, hold_until TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.date, b.status, b.hold_until FROM public.booking_requests b
  WHERE b.status = 'confirmed' OR (b.status = 'pending' AND b.hold_until > NOW());
$$;
REVOKE ALL ON FUNCTION public.calendario_publico() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calendario_publico() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.precos_publicos()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT pricing_config FROM public.system_settings WHERE id = 'general';
$$;
REVOKE ALL ON FUNCTION public.precos_publicos() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.precos_publicos() TO anon, authenticated;

DROP VIEW IF EXISTS public_booking_dates;
DROP VIEW IF EXISTS public_pricing;

-- =========================================================================
-- 10. Políticas de Segurança (RLS)
--  - Visitantes do site: veem datas do calendário e preços (pelas vistas acima),
--    criam solicitações PENDENTES e o aviso de "nova solicitação" no sininho.
--  - Administrador logado (e-mail em admin_users): acesso total.
--  - As rotas da Vercel (webhook, PIX, cartão) usam a service_role e não passam por RLS.
-- =========================================================================

-- Remove todas as políticas antigas destas tabelas (inclusive as abertas "Permitir ...")
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT policyname, tablename FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('blocked_dates', 'pending_dates', 'booking_requests',
                        'discount_coupons', 'admin_notifications', 'system_settings')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- Datas bloqueadas: leitura pública, alteração só do admin
CREATE POLICY "publico_le_datas_bloqueadas" ON blocked_dates FOR SELECT USING (true);
CREATE POLICY "admin_gerencia_datas_bloqueadas" ON blocked_dates FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Datas pendentes: leitura pública, visitante pode marcar ao iniciar reserva, admin gerencia
CREATE POLICY "publico_le_datas_pendentes" ON pending_dates FOR SELECT USING (true);
CREATE POLICY "publico_marca_data_pendente" ON pending_dates FOR INSERT TO anon, authenticated
  WITH CHECK (date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
CREATE POLICY "admin_gerencia_datas_pendentes" ON pending_dates FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Reservas: visitante só CRIA solicitação pendente (não lê nem altera); admin gerencia
CREATE POLICY "publico_cria_solicitacao" ON booking_requests FOR INSERT TO anon, authenticated
  WITH CHECK (
    status = 'pending' AND payment_id IS NULL AND payment_status IS NULL
    AND (hold_until IS NULL OR hold_until <= NOW() + INTERVAL '31 minutes')
  );
CREATE POLICY "admin_gerencia_reservas" ON booking_requests FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Cupons: só admin (o site valida cupons pela rota /api/coupons/validate)
CREATE POLICY "admin_gerencia_cupons" ON discount_coupons FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Sininho: visitante só cria o aviso de nova solicitação; admin lê e gerencia
CREATE POLICY "publico_cria_aviso_solicitacao" ON admin_notifications FOR INSERT TO anon, authenticated
  WITH CHECK (type = 'booking_pending' AND is_read = false);
CREATE POLICY "admin_gerencia_notificacoes" ON admin_notifications FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Configurações (preços e contatos): só admin (o site lê preços pela função precos_publicos)
CREATE POLICY "admin_gerencia_configuracoes" ON system_settings FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- =========================================================================
-- 11. Sistema & Backup (equipe técnica, histórico de backups, armazenamento)
-- =========================================================================
-- 11.1 Papel de cada administrador: 'admin' (proprietário/gerente) ou 'tecnico' (equipe técnica)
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
GRANT EXECUTE ON FUNCTION public.is_tech() TO authenticated;

-- Papel do usuário logado (o painel usa para mostrar ou esconder a aba técnica)
CREATE OR REPLACE FUNCTION public.admin_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.admin_users WHERE email = lower(coalesce(auth.jwt() ->> 'email', ''));
$$;
REVOKE ALL ON FUNCTION public.admin_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_role() TO authenticated;

-- 11.2 Histórico de backups (gravado pelo servidor)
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

-- 11.3 Medição do armazenamento (somente o servidor pode chamar)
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

-- =========================================================================
-- 12. Avisos só para a equipe técnica (público das notificações do sininho)
-- =========================================================================
ALTER TABLE admin_notifications ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'todos';
ALTER TABLE admin_notifications DROP CONSTRAINT IF EXISTS admin_notifications_audience_check;
ALTER TABLE admin_notifications ADD CONSTRAINT admin_notifications_audience_check CHECK (audience IN ('todos', 'tecnico'));

-- Administradores veem os avisos gerais; avisos técnicos só aparecem para a equipe técnica
DROP POLICY IF EXISTS "admin_gerencia_notificacoes" ON admin_notifications;
CREATE POLICY "admin_gerencia_notificacoes" ON admin_notifications FOR ALL TO authenticated
  USING (public.is_admin() AND (audience = 'todos' OR public.is_tech()))
  WITH CHECK (public.is_admin());

-- Visitante do site só cria o aviso de nova solicitação (para todos)
DROP POLICY IF EXISTS "publico_cria_aviso_solicitacao" ON admin_notifications;
CREATE POLICY "publico_cria_aviso_solicitacao" ON admin_notifications FOR INSERT TO anon, authenticated
  WITH CHECK (type = 'booking_pending' AND is_read = false AND audience = 'todos');
