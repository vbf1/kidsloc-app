create or replace function public.has_company_module_permission(
  p_company_id uuid, p_module text, p_action text
) returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_role text;
  v_permissions jsonb;
begin
  -- Reject unknown inputs before owner/admin shortcuts or legacy defaults.
  if p_module not in ('customers','inventory','rentals','quotes','finance','maintenance')
     or p_action not in ('view','create','update','delete') then
    return false;
  end if;
  if auth.uid() is null or p_company_id is null then return false; end if;
  if private.is_platform_owner() then return true; end if;
  select cm.role into v_role
  from public.company_members cm
  where cm.company_id = p_company_id and cm.user_id = auth.uid();
  if not found then return false; end if;
  if v_role in ('owner','admin') then return true; end if;
  select cmp.permissions into v_permissions
  from public.company_member_permissions cmp
  where cmp.company_id = p_company_id and cmp.user_id = auth.uid();
  -- Preserve current staff access until an administrator configures this member.
  if not found then return p_module <> 'finance'; end if;
  return coalesce((v_permissions -> p_module ->> p_action)::boolean, false);
end;
$$;
revoke all on function public.has_company_module_permission(uuid,text,text) from public, anon;
grant execute on function public.has_company_module_permission(uuid,text,text) to authenticated;
