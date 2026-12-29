-- App Backend: may this owner make a login for a company's customer admin? Called by the backend-login function with the owner's own token.
create or replace function public.vb_login_allowed(p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me vendor.staff := vendor.me(true); mail text := lower(trim(p_email));
begin
  if not exists (select 1 from vendor.companies c where c.admin_email = mail) then
    raise exception 'Only a company''s customer admin email can get a login here.';
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = mail) then return false; end if;
  return true;
end $$;
create or replace function public.vb_login_made(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare me vendor.staff := vendor.me(true);
begin
  perform vendor.note('login.create', jsonb_build_object('email', lower(trim(p_email))));
end $$;
revoke all on function public.vb_login_allowed(text) from public, anon;
revoke all on function public.vb_login_made(text) from public, anon;
grant execute on function public.vb_login_allowed(text) to authenticated;
grant execute on function public.vb_login_made(text) to authenticated;
