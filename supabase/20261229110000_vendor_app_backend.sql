-- App Backend (uinmgm-backend): the vendor's own console, kept for now inside uinmgm-core in a locked schema.
-- Nothing here is reachable by customer logins: no table grants, RLS on, and every function checks vendor.staff.
create schema if not exists vendor;
revoke all on schema vendor from public, anon, authenticated;

create table vendor.staff (
  user_id uuid primary key,
  email text not null unique check (email = lower(email)),
  name text,
  role text not null default 'support' check (role in ('owner', 'support')),
  active boolean not null default true,
  added_at timestamptz not null default now(),
  added_by uuid
);
create table vendor.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  admin_name text,
  admin_email text check (admin_email = lower(admin_email)),
  -- which core system the company runs on; only this project for now (one system per company later)
  system text not null default 'this' check (system in ('this')),
  status text not null default 'setup_pending' check (status in ('setup_pending', 'active', 'suspended')),
  note text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now()
);
create unique index companies_one_per_system on vendor.companies (system);
create table vendor.invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references vendor.companies (id) on delete cascade,
  admin_name text,
  admin_email text not null,
  sent_at timestamptz not null default now(),
  sent_by uuid
);
create table vendor.prices (
  app text not null,
  plan text not null check (plan in ('trial', 'standard', 'enterprise')),
  base_fee numeric not null default 0 check (base_fee >= 0),
  seat_fee numeric not null default 0 check (seat_fee >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (app, plan)
);
create table vendor.log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  detail jsonb
);
alter table vendor.staff enable row level security;
alter table vendor.companies enable row level security;
alter table vendor.invitations enable row level security;
alter table vendor.prices enable row level security;
alter table vendor.log enable row level security;
revoke all on all tables in schema vendor from public, anon, authenticated;

-- start from today's price list, and the one company already on this system
insert into vendor.prices (app, plan, base_fee, seat_fee) select app, plan, base_fee, seat_fee from app.licence_prices on conflict do nothing;
insert into vendor.companies (name, status, system)
select coalesce((select value ->> 'legal_name' from app.settings where key = 'org.profile'), (select value ->> 'name' from app.settings where key = 'org.profile'), 'This company'),
  case when exists (select 1 from app.setup where done_at is not null) then 'active' else 'setup_pending' end, 'this'
on conflict do nothing;
-- first owner: the user's own login (agreed 2026-12-29)
insert into vendor.staff (user_id, email, name, role)
select id, lower(email), 'Chayanin', 'owner' from auth.users where lower(email) = 'chayanin.cha.uinfo@gmail.com'
on conflict do nothing;

-- the caller's staff row, or null. Strict: an active staff login that passed the authenticator step this session.
create or replace function vendor.me(p_owner boolean default false) returns vendor.staff
language plpgsql stable security definer set search_path = '' as $$
declare s vendor.staff;
begin
  select * into s from vendor.staff where user_id = auth.uid() and active;
  if s.user_id is null then raise exception 'This login has no App Backend access.'; end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then raise exception 'Enter your authenticator code first.'; end if;
  if p_owner and s.role <> 'owner' then raise exception 'Only an owner can do this.'; end if;
  return s;
end $$;
revoke all on function vendor.me(boolean) from public, anon, authenticated;

create or replace function vendor.note(p_action text, p_detail jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into vendor.log (actor, action, detail) values (auth.uid(), p_action, p_detail);
$$;
revoke all on function vendor.note(text, jsonb) from public, anon, authenticated;

-- before the authenticator step: is this login staff at all?
create or replace function public.vb_whoami() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when s.user_id is null then jsonb_build_object('staff', false)
    else jsonb_build_object('staff', true, 'role', s.role, 'name', s.name, 'email', s.email) end
  from (select auth.uid() uid) u left join vendor.staff s on s.user_id = u.uid and s.active;
$$;

create or replace function public.vb_companies() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform vendor.me();
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'admin_name', c.admin_name, 'admin_email', c.admin_email,
      'system', c.system, 'status', c.status, 'note', c.note, 'created_at', c.created_at,
      'setup_done', case when c.system = 'this' then (select s.done_at from app.setup s where s.id = 1) end,
      'staff_n', case when c.system = 'this' then (select count(*) from people.employees e where e.status = 'active') end,
      'invites', (select coalesce(jsonb_agg(jsonb_build_object('sent_at', i.sent_at, 'admin_email', i.admin_email,
          'by', (select x.name from vendor.staff x where x.user_id = i.sent_by)) order by i.sent_at desc), '[]'::jsonb)
        from vendor.invitations i where i.company_id = c.id))
    order by c.created_at) from vendor.companies c), '[]'::jsonb);
end $$;

create or replace function public.vb_company_save(p_id uuid, p_name text, p_admin_name text, p_admin_email text, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me vendor.staff := vendor.me(true); cid uuid;
begin
  if nullif(trim(p_name), '') is null then raise exception 'Enter the company name.'; end if;
  if nullif(trim(p_admin_email), '') is not null and trim(p_admin_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email address does not look right.'; end if;
  if p_id is null then
    if exists (select 1 from vendor.companies where system = 'this') then
      raise exception 'This system already belongs to a company. Each new company needs its own system, which comes in a later phase.';
    end if;
    insert into vendor.companies (name, admin_name, admin_email, created_by)
    values (trim(p_name), nullif(trim(p_admin_name), ''), lower(nullif(trim(p_admin_email), '')), me.user_id) returning id into cid;
  else
    update vendor.companies set name = trim(p_name), admin_name = nullif(trim(p_admin_name), ''), admin_email = lower(nullif(trim(p_admin_email), '')),
      note = nullif(trim(p_note), ''), updated_at = now()
    where id = p_id returning id into cid;
    if cid is null then raise exception 'Company not found.'; end if;
  end if;
  perform vendor.note('company.save', jsonb_build_object('company', cid, 'name', trim(p_name), 'admin_email', lower(nullif(trim(p_admin_email), ''))));
  return cid;
end $$;

-- the setup invitation: returns the code and wording for the email, and records that it was sent
create or replace function public.vb_invite(p_company uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me vendor.staff := vendor.me(true); c vendor.companies; code text;
begin
  select * into c from vendor.companies where id = p_company;
  if c.id is null then raise exception 'Company not found.'; end if;
  if c.admin_email is null then raise exception 'Add the customer admin''s email first.'; end if;
  if c.system = 'this' then
    if not app.setup_open() then raise exception 'This company''s system is already set up, so it needs no setup invitation. Its admin invites their own staff from Users Management.'; end if;
    select s.code into code from app.setup s where s.id = 1;
  end if;
  if code is null then raise exception 'This company''s system has no setup code yet.'; end if;
  insert into vendor.invitations (company_id, admin_name, admin_email, sent_by) values (c.id, c.admin_name, c.admin_email, me.user_id);
  perform vendor.note('invitation.send', jsonb_build_object('company', c.id, 'admin_email', c.admin_email));
  return jsonb_build_object('company', c.name, 'admin_name', c.admin_name, 'admin_email', c.admin_email, 'code', code,
    'url', 'https://uinmgmapp.github.io/');
end $$;

create or replace function public.vb_prices() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform vendor.me();
  return jsonb_build_object(
    'prices', coalesce((select jsonb_agg(jsonb_build_object('app', p.app, 'plan', p.plan, 'base_fee', p.base_fee, 'seat_fee', p.seat_fee, 'updated_at', p.updated_at)
      order by p.app, array_position(array['trial', 'standard', 'enterprise'], p.plan)) from vendor.prices p), '[]'::jsonb),
    'published', (select max(l.at) from vendor.log l where l.action = 'prices.publish'),
    'differs', exists (select 1 from vendor.prices v full join app.licence_prices a on a.app = v.app and a.plan = v.plan
      where a.app is null or v.app is null or a.base_fee is distinct from v.base_fee or a.seat_fee is distinct from v.seat_fee));
end $$;

create or replace function public.vb_price_save(p_app text, p_plan text, p_base numeric, p_seat numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare me vendor.staff := vendor.me(true);
begin
  if not exists (select 1 from app.licences l where l.app = p_app) then raise exception 'Unknown app.'; end if;
  if p_plan not in ('trial', 'standard', 'enterprise') then raise exception 'Unknown plan.'; end if;
  if p_base is null or p_seat is null or p_base < 0 or p_seat < 0 then raise exception 'Prices can''t be empty or below 0.'; end if;
  insert into vendor.prices (app, plan, base_fee, seat_fee, updated_at, updated_by) values (p_app, p_plan, p_base, p_seat, now(), me.user_id)
  on conflict (app, plan) do update set base_fee = excluded.base_fee, seat_fee = excluded.seat_fee, updated_at = now(), updated_by = me.user_id;
  perform vendor.note('price.save', jsonb_build_object('app', p_app, 'plan', p_plan, 'base_fee', p_base, 'seat_fee', p_seat));
end $$;

-- copies the price list into each company's App licences (only this system for now)
create or replace function public.vb_prices_publish() returns int
language plpgsql security definer set search_path = '' as $$
declare me vendor.staff := vendor.me(true); n int;
begin
  insert into app.licence_prices (app, plan, base_fee, seat_fee)
  select v.app, v.plan, v.base_fee, v.seat_fee from vendor.prices v where exists (select 1 from app.licences l where l.app = v.app)
  on conflict (app, plan) do update set base_fee = excluded.base_fee, seat_fee = excluded.seat_fee;
  get diagnostics n = row_count;
  perform vendor.note('prices.publish', jsonb_build_object('rows', n));
  return n;
end $$;

create or replace function public.vb_staff() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform vendor.me(true);
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'email', s.email, 'name', s.name, 'role', s.role, 'active', s.active, 'added_at', s.added_at,
      'mfa', exists (select 1 from auth.mfa_factors f where f.user_id = s.user_id and f.status = 'verified')) order by s.added_at) from vendor.staff s), '[]'::jsonb);
end $$;

-- staff sign in with a login that already exists in this project (made in Supabase > Authentication)
create or replace function public.vb_staff_save(p_email text, p_name text, p_role text, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me vendor.staff := vendor.me(true); uid uuid; mail text := lower(trim(p_email));
begin
  if p_role not in ('owner', 'support') then raise exception 'Unknown role.'; end if;
  select id into uid from auth.users where lower(email) = mail;
  if uid is null then raise exception 'No login uses %. Create it first in Supabase > Authentication > Users.', mail; end if;
  if uid = me.user_id and (p_role <> 'owner' or not p_active) then raise exception 'You can''t remove your own owner access.'; end if;
  insert into vendor.staff (user_id, email, name, role, active, added_by) values (uid, mail, nullif(trim(p_name), ''), p_role, coalesce(p_active, true), me.user_id)
  on conflict (user_id) do update set name = excluded.name, role = excluded.role, active = excluded.active;
  perform vendor.note('staff.save', jsonb_build_object('email', mail, 'role', p_role, 'active', p_active));
end $$;

create or replace function public.vb_log() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform vendor.me(true);
  return coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'action', l.action, 'detail', l.detail,
      'by', (select s.name from vendor.staff s where s.user_id = l.actor)) order by l.at desc)
    from (select * from vendor.log order by at desc limit 200) l), '[]'::jsonb);
end $$;

do $$ declare f text; begin
  foreach f in array array['vb_whoami()', 'vb_companies()', 'vb_company_save(uuid,text,text,text,text)', 'vb_invite(uuid)', 'vb_prices()',
    'vb_price_save(text,text,numeric,numeric)', 'vb_prices_publish()', 'vb_staff()', 'vb_staff_save(text,text,text,boolean)', 'vb_log()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
