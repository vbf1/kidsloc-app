-- Reuse the shared updated_at trigger function instead of maintaining
-- three identical copies for premium scheduling and logistics tables.
-- This migration runs after the premium tables are created.

DROP TRIGGER IF EXISTS customer_message_schedules_touch_updated_at
  ON public.customer_message_schedules;
DROP TRIGGER IF EXISTS customer_message_schedules_set_updated_at
  ON public.customer_message_schedules;
CREATE TRIGGER customer_message_schedules_set_updated_at
  BEFORE UPDATE ON public.customer_message_schedules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS quote_followups_touch_updated_at
  ON public.quote_followups;
DROP TRIGGER IF EXISTS quote_followups_set_updated_at
  ON public.quote_followups;
CREATE TRIGGER quote_followups_set_updated_at
  BEFORE UPDATE ON public.quote_followups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS delivery_runs_touch_updated_at
  ON public.delivery_runs;
DROP TRIGGER IF EXISTS delivery_runs_set_updated_at
  ON public.delivery_runs;
CREATE TRIGGER delivery_runs_set_updated_at
  BEFORE UPDATE ON public.delivery_runs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS delivery_run_stops_touch_updated_at
  ON public.delivery_run_stops;
DROP TRIGGER IF EXISTS delivery_run_stops_set_updated_at
  ON public.delivery_run_stops;
CREATE TRIGGER delivery_run_stops_set_updated_at
  BEFORE UPDATE ON public.delivery_run_stops
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP FUNCTION IF EXISTS public.touch_customer_message_schedule_updated_at();
DROP FUNCTION IF EXISTS public.touch_quote_followup_updated_at();
DROP FUNCTION IF EXISTS public.touch_delivery_run_updated_at();
