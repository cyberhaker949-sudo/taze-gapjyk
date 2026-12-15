create table public.categories (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  kind text not null check (kind in ('income','expense')),
  name text not null,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (family_id, kind, name)
);

grant select, insert, update on public.categories to authenticated;
grant all on public.categories to service_role;
alter table public.categories enable row level security;
create policy "family category access" on public.categories for all to authenticated
  using (family_id = public.my_family_id()) with check (family_id = public.my_family_id());

-- Öň döredilen maşgalalara standart kategoriýalary goşmak
insert into public.categories (family_id, kind, name)
select f.id, k.kind, k.name
from public.families f
cross join (values
  ('income','Aýlyk'), ('income','Söwda girdejisi'), ('income','Goşmaça girdeji'), ('income','Sowgat'), ('income','Beýleki girdeji'),
  ('expense','Azyk'), ('expense','Ulag'), ('expense','Jaý we kommunal tölegler'), ('expense','Saglyk'), ('expense','Geýim'),
  ('expense','Çaga çykdajylary'), ('expense','Bilim'), ('expense','Dynç alyş'), ('expense','Beýleki çykdajylar')
) as k(kind, name)
on conflict (family_id, kind, name) do nothing;

-- Täze maşgala döredilende kategoriýalar awtomatiki dolsun
create or replace function public.create_family(_name text, _display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare f_id uuid; code text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from family_members where user_id = auth.uid()) then raise exception 'already_in_family'; end if;
  code := lpad(floor(random()*1000000)::text, 6, '0');
  insert into families (name, join_code, created_by) values (_name, code, auth.uid()) returning id into f_id;
  insert into family_members (family_id, user_id, display_name) values (f_id, auth.uid(), _display_name);
  insert into categories (family_id, kind, name)
  select f_id, k.kind, k.name from (values
    ('income','Aýlyk'), ('income','Söwda girdejisi'), ('income','Goşmaça girdeji'), ('income','Sowgat'), ('income','Beýleki girdeji'),
    ('expense','Azyk'), ('expense','Ulag'), ('expense','Jaý we kommunal tölegler'), ('expense','Saglyk'), ('expense','Geýim'),
    ('expense','Çaga çykdajylary'), ('expense','Bilim'), ('expense','Dynç alyş'), ('expense','Beýleki çykdajylar')
  ) as k(kind, name)
  on conflict (family_id, kind, name) do nothing;
  return f_id;
end $$;

alter publication supabase_realtime add table public.categories;