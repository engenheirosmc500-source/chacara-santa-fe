-- =========================================================================
-- RESERVA SEGURA (rode uma vez no SQL Editor do Supabase)
-- 1. Data fica "em reserva" por 30 minutos enquanto o cliente paga
-- 2. O banco proíbe duas reservas confirmadas na mesma data
-- Seguro para rodar mais de uma vez.
-- =========================================================================

-- 1. Prazo da reserva temporária (hold) de cada solicitação
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'booking_requests' AND column_name = 'hold_until'
  ) THEN
    ALTER TABLE booking_requests ADD COLUMN hold_until TIMESTAMPTZ;
    -- solicitações antigas: o prazo já venceu (não travam o calendário)
    UPDATE booking_requests SET hold_until = created_at + INTERVAL '30 minutes';
  END IF;
END $$;
ALTER TABLE booking_requests ALTER COLUMN hold_until SET DEFAULT (NOW() + INTERVAL '30 minutes');

-- 2. Nunca duas reservas confirmadas para o mesmo dia
CREATE UNIQUE INDEX IF NOT EXISTS uniq_reserva_confirmada_por_data
  ON booking_requests (date) WHERE status = 'confirmed';

-- 3. Calendário público: datas confirmadas + datas em reserva (prazo ainda valendo)
CREATE OR REPLACE VIEW public_booking_dates AS
  SELECT date, status, hold_until FROM booking_requests
  WHERE status = 'confirmed' OR (status = 'pending' AND hold_until > NOW());
GRANT SELECT ON public_booking_dates TO anon, authenticated;

-- 4. Visitante cria solicitação pendente com prazo de no máximo ~30 minutos
DROP POLICY IF EXISTS "publico_cria_solicitacao" ON booking_requests;
CREATE POLICY "publico_cria_solicitacao" ON booking_requests FOR INSERT TO anon, authenticated
  WITH CHECK (
    status = 'pending' AND payment_id IS NULL AND payment_status IS NULL
    AND (hold_until IS NULL OR hold_until <= NOW() + INTERVAL '31 minutes')
  );
