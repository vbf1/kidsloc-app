-- Remove permissive policies fully subsumed by broader, retained policies.
-- The surviving policies preserve the same access paths and platform-owner behavior.
drop policy if exists products_delete_owner_admin on public.products;
drop policy if exists profile_select_self on public.profiles;
drop policy if exists rental_responsibles_select_creator_or_assigned on public.rental_responsibles;
drop policy if exists rentals_select_creator_or_assigned on public.rentals;
