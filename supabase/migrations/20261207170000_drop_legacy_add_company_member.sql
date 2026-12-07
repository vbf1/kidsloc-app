-- The application now uses invite_company_member for adding members
-- and manage_company_member for role changes/removals. No application caller
-- remains for the older upsert-style add_company_member RPC.
DROP FUNCTION IF EXISTS public.add_company_member(uuid, uuid, text);
