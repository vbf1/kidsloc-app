-- Allow members of a company to read its private branding assets.
-- Upload, update, and delete remain restricted to company owners and admins.
drop policy if exists company_branding_select_members on storage.objects;
create policy company_branding_select_members
on storage.objects
for select
to authenticated
using (
  bucket_id = 'company-branding'
  and public.is_company_member((storage.foldername(name))[1]::uuid)
);
