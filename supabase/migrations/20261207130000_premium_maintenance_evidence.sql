-- Premium photo evidence for equipment maintenance records.
create unique index if not exists maintenance_records_company_id_id_key
  on public.maintenance_records(company_id, id);

create table if not exists public.maintenance_attachments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  maintenance_record_id uuid not null,
  storage_path text not null unique,
  file_name text not null check (length(btrim(file_name)) between 1 and 255),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null check (size_bytes between 1 and 5242880),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint maintenance_attachments_company_record_fk
    foreign key (company_id, maintenance_record_id)
    references public.maintenance_records(company_id, id) on delete cascade,
  constraint maintenance_attachments_storage_path_scope
    check (storage_path like company_id::text || '/' || maintenance_record_id::text || '/%')
);

create index if not exists maintenance_attachments_company_record_idx
  on public.maintenance_attachments(company_id, maintenance_record_id, created_at desc);

alter table public.maintenance_attachments enable row level security;
revoke all on public.maintenance_attachments from public, anon;
grant select, insert, delete on public.maintenance_attachments to authenticated;

drop policy if exists maintenance_attachments_premium_select on public.maintenance_attachments;
create policy maintenance_attachments_premium_select on public.maintenance_attachments
for select to authenticated
using (
  has_company_module_permission(company_id, 'maintenance', 'view')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists maintenance_attachments_premium_insert on public.maintenance_attachments;
create policy maintenance_attachments_premium_insert on public.maintenance_attachments
for insert to authenticated
with check (
  has_company_module_permission(company_id, 'maintenance', 'create')
  and created_by = (select auth.uid())
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists maintenance_attachments_premium_delete on public.maintenance_attachments;
create policy maintenance_attachments_premium_delete on public.maintenance_attachments
for delete to authenticated
using (
  has_company_module_permission(company_id, 'maintenance', 'delete')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('maintenance-evidence', 'maintenance-evidence', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = false, file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists maintenance_evidence_select on storage.objects;
create policy maintenance_evidence_select on storage.objects
for select to authenticated
using (
  bucket_id = 'maintenance-evidence'
  and exists (
    select 1 from public.maintenance_records m
    where m.id = (storage.foldername(name))[2]::uuid
      and m.company_id = (storage.foldername(name))[1]::uuid
      and has_company_module_permission(m.company_id, 'maintenance', 'view')
      and exists (
        select 1 from public.get_company_subscription_status(m.company_id) s
        where s.premium_access = true
      )
  )
);

drop policy if exists maintenance_evidence_insert on storage.objects;
create policy maintenance_evidence_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'maintenance-evidence'
  and exists (
    select 1 from public.maintenance_records m
    where m.id = (storage.foldername(name))[2]::uuid
      and m.company_id = (storage.foldername(name))[1]::uuid
      and has_company_module_permission(m.company_id, 'maintenance', 'create')
      and exists (
        select 1 from public.get_company_subscription_status(m.company_id) s
        where s.premium_access = true
      )
  )
);

drop policy if exists maintenance_evidence_delete on storage.objects;
create policy maintenance_evidence_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'maintenance-evidence'
  and exists (
    select 1 from public.maintenance_records m
    where m.id = (storage.foldername(name))[2]::uuid
      and m.company_id = (storage.foldername(name))[1]::uuid
      and has_company_module_permission(m.company_id, 'maintenance', 'delete')
      and exists (
        select 1 from public.get_company_subscription_status(m.company_id) s
        where s.premium_access = true
      )
  )
);

comment on table public.maintenance_attachments is
  'Private Premium photo evidence linked to maintenance records; storage access is company-scoped.';
