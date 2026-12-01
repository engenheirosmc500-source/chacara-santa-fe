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

-- 9. Políticas de Segurança (Políticas públicas para consulta e gestão)
DROP POLICY IF EXISTS "Permitir leitura pública de blocked_dates" ON blocked_dates;
CREATE POLICY "Permitir leitura pública de blocked_dates" ON blocked_dates FOR SELECT USING (true);
DROP POLICY IF EXISTS "Permitir gravação de blocked_dates" ON blocked_dates;
CREATE POLICY "Permitir gravação de blocked_dates" ON blocked_dates FOR ALL USING (true);

DROP POLICY IF EXISTS "Permitir leitura pública de pending_dates" ON pending_dates;
CREATE POLICY "Permitir leitura pública de pending_dates" ON pending_dates FOR SELECT USING (true);
DROP POLICY IF EXISTS "Permitir gravação de pending_dates" ON pending_dates;
CREATE POLICY "Permitir gravação de pending_dates" ON pending_dates FOR ALL USING (true);

DROP POLICY IF EXISTS "Permitir leitura de booking_requests" ON booking_requests;
CREATE POLICY "Permitir leitura de booking_requests" ON booking_requests FOR SELECT USING (true);
DROP POLICY IF EXISTS "Permitir inserção e atualização de booking_requests" ON booking_requests;
CREATE POLICY "Permitir inserção e atualização de booking_requests" ON booking_requests FOR ALL USING (true);

DROP POLICY IF EXISTS "Permitir leitura de discount_coupons" ON discount_coupons;
CREATE POLICY "Permitir leitura de discount_coupons" ON discount_coupons FOR SELECT USING (true);
DROP POLICY IF EXISTS "Permitir gravação de discount_coupons" ON discount_coupons;
CREATE POLICY "Permitir gravação de discount_coupons" ON discount_coupons FOR ALL USING (true);

DROP POLICY IF EXISTS "Permitir leitura de admin_notifications" ON admin_notifications;
CREATE POLICY "Permitir leitura de admin_notifications" ON admin_notifications FOR SELECT USING (true);
DROP POLICY IF EXISTS "Permitir gravação de admin_notifications" ON admin_notifications;
CREATE POLICY "Permitir gravação de admin_notifications" ON admin_notifications FOR ALL USING (true);

DROP POLICY IF EXISTS "Permitir leitura de system_settings" ON system_settings;
CREATE POLICY "Permitir leitura de system_settings" ON system_settings FOR SELECT USING (true);
DROP POLICY IF EXISTS "Permitir gravação de system_settings" ON system_settings;
CREATE POLICY "Permitir gravação de system_settings" ON system_settings FOR ALL USING (true);
