create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code text not null unique,
  created_by uuid not null,
  created_at timestamptz not null default now()
);
grant select on public.families to authenticated;
grant all on public.families to service_role;
alter table public.families enable row level security;

create table public.family_members (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null,
  display_name text not null,
  created_at timestamptz not null default now(),
  unique (family_id, user_id)
);
grant select, insert, delete on public.family_members to authenticated;
grant all on public.family_members to service_role;
alter table public.family_members enable row level security;

create or replace function public.is_family_member(_family_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.family_members where family_id = _family_id and user_id = auth.uid())
$$;

create or replace function public.my_family_id()
returns uuid language sql stable security definer set search_path = public as $$
  select family_id from public.family_members where user_id = auth.uid() limit 1
$$;

create policy "members read own family" on public.families for select to authenticated using (public.is_family_member(id));
create policy "members read family members" on public.family_members for select to authenticated using (public.is_family_member(family_id));
create policy "member leaves family" on public.family_members for delete to authenticated using (user_id = auth.uid());

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null,
  member_name text not null,
  type text not null check (type in ('income','expense')),
  amount integer not null check (amount > 0),
  category text not null,
  note text not null default '',
  date timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
grant select, insert, update, delete on public.transactions to authenticated;
grant all on public.transactions to service_role;
alter table public.transactions enable row level security;
create policy "family tx access" on public.transactions for all to authenticated using (family_id = public.my_family_id()) with check (family_id = public.my_family_id());

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  category text not null,
  monthly_limit integer not null check (monthly_limit > 0),
  unique (family_id, category)
);
grant select, insert, update, delete on public.budgets to authenticated;
grant all on public.budgets to service_role;
alter table public.budgets enable row level security;
create policy "family budget access" on public.budgets for all to authenticated using (family_id = public.my_family_id()) with check (family_id = public.my_family_id());

create table public.debts (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null,
  member_name text not null,
  direction text not null check (direction in ('borrowed','lent')),
  person text not null,
  amount integer not null check (amount > 0),
  note text not null default '',
  settled boolean not null default false,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.debts to authenticated;
grant all on public.debts to service_role;
alter table public.debts enable row level security;
create policy "family debt access" on public.debts for all to authenticated using (family_id = public.my_family_id()) with check (family_id = public.my_family_id());

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null,
  member_name text not null,
  name text not null,
  note text not null default '',
  bought boolean not null default false,
  created_at timestamptz not null default now(),
  bought_at timestamptz
);
grant select, insert, update, delete on public.shopping_items to authenticated;
grant all on public.shopping_items to service_role;
alter table public.shopping_items enable row level security;
create policy "family shopping access" on public.shopping_items for all to authenticated using (family_id = public.my_family_id()) with check (family_id = public.my_family_id());

create or replace function public.create_family(_name text, _display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare f_id uuid; code text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from family_members where user_id = auth.uid()) then raise exception 'already_in_family'; end if;
  code := lpad(floor(random()*1000000)::text, 6, '0');
  insert into families (name, join_code, created_by) values (_name, code, auth.uid()) returning id into f_id;
  insert into family_members (family_id, user_id, display_name) values (f_id, auth.uid(), _display_name);
  return f_id;
end $$;

create or replace function public.join_family(_code text, _display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare f_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from family_members where user_id = auth.uid()) then raise exception 'already_in_family'; end if;
  select id into f_id from families where join_code = trim(_code);
  if f_id is null then raise exception 'bad_code'; end if;
  insert into family_members (family_id, user_id, display_name) values (f_id, auth.uid(), _display_name);
  return f_id;
end $$;

grant execute on function public.create_family(text, text) to authenticated;
grant execute on function public.join_family(text, text) to authenticated;

alter publication supabase_realtime add table public.transactions;
alter publication supabase_realtime add table public.budgets;
alter publication supabase_realtime add table public.debts;
alter publication supabase_realtime add table public.shopping_items;