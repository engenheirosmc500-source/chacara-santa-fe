-- =========================================================================
-- AVISOS SÓ PARA A EQUIPE TÉCNICA (rode uma vez no SQL Editor do Supabase)
-- Notificações do sininho passam a ter um público:
--   'todos'   -> proprietário, gerente e equipe técnica (padrão)
--   'tecnico' -> somente a equipe técnica (ex.: armazenamento quase cheio, falha de backup)
-- Seguro para rodar mais de uma vez.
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
