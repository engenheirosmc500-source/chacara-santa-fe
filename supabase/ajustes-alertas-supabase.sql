-- =========================================================================
-- AJUSTES DOS ALERTAS DO SUPABASE (Security Advisor)
-- Rode no SQL Editor DEPOIS que o site novo estiver publicado.
-- Seguro para rodar mais de uma vez.
-- =========================================================================

-- 1. "Security Definer View" (crítico): troca as vistas públicas por funções.
--    O site continua vendo só data/status do calendário e a tabela de preços.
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

-- 2. "Public Can Execute SECURITY DEFINER Function": visitantes não precisam destas funções
--    (só administradores logados usam is_admin / is_tech)
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_tech() FROM anon;

-- 3. "RLS Policy Always True" em pending_dates: aceita só datas no formato AAAA-MM-DD
DROP POLICY IF EXISTS "publico_marca_data_pendente" ON pending_dates;
CREATE POLICY "publico_marca_data_pendente" ON pending_dates FOR INSERT TO anon, authenticated
  WITH CHECK (date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
