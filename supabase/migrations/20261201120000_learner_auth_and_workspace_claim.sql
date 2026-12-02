begin;

create table public.learner_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) between 1 and 100),
  email text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index learner_profiles_email_idx on public.learner_profiles (lower(email));
alter table public.learner_profiles enable row level security;
revoke all on public.learner_profiles from public, anon, authenticated;
grant all on public.learner_profiles to service_role;
grant select on public.learner_profiles to authenticated;
grant update (full_name) on public.learner_profiles to authenticated;

create policy learner_profiles_read_own on public.learner_profiles
  for select to authenticated using (user_id = (select auth.uid()));
create policy learner_profiles_update_own on public.learner_profiles
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create function public.set_learner_profile_updated_at()
returns trigger language plpgsql set search_path = pg_catalog, public
as $$ begin new.updated_at := now(); return new; end; $$;
revoke all on function public.set_learner_profile_updated_at() from public, anon, authenticated;
create trigger learner_profiles_updated_at before update on public.learner_profiles
  for each row execute function public.set_learner_profile_updated_at();

create function public.create_learner_profile()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_name text;
begin
  v_name := nullif(trim(new.raw_user_meta_data ->> 'full_name'), '');
  if v_name is null then v_name := 'Learner'; end if;
  insert into public.learner_profiles (user_id, full_name, email)
  values (new.id, left(v_name, 100), coalesce(new.email, ''))
  on conflict (user_id) do update set email = excluded.email;
  return new;
end;
$$;
revoke all on function public.create_learner_profile() from public, anon, authenticated;
create trigger on_auth_user_learner_profile_insert after insert on auth.users
  for each row execute function public.create_learner_profile();
create trigger on_auth_user_learner_profile_email after update of email on auth.users
  for each row execute function public.create_learner_profile();

insert into public.learner_profiles (user_id, full_name, email)
select id,
  left(coalesce(nullif(trim(raw_user_meta_data ->> 'full_name'), ''), 'Learner'), 100),
  coalesce(email, '')
from auth.users
on conflict (user_id) do nothing;

create table public.learner_workspace_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  workspace_id uuid not null unique references public.guest_workspaces(id) on delete restrict,
  linked_at timestamptz not null default now()
);
alter table public.learner_workspace_links enable row level security;
revoke all on public.learner_workspace_links from public, anon, authenticated;
grant all on public.learner_workspace_links to service_role;
grant select on public.learner_workspace_links to authenticated;
create policy learner_workspace_links_read_own on public.learner_workspace_links
  for select to authenticated using (user_id = (select auth.uid()));

create function public.claim_guest_workspace(p_token_hash text)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_workspace_id uuid;
  v_confirmed boolean;
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Guest workspace capability is invalid' using errcode = '42501';
  end if;

  select email_confirmed_at is not null into v_confirmed
  from auth.users where id = v_user_id;
  if coalesce(v_confirmed, false) is not true then
    raise exception 'Verified email required' using errcode = '42501';
  end if;

  select id into v_workspace_id from public.guest_workspaces
  where token_hash = p_token_hash
    and expires_at > now()
  for update;
  if v_workspace_id is null then raise exception 'Guest workspace capability is invalid' using errcode = '42501'; end if;

  if exists (select 1 from public.learner_workspace_links where user_id = v_user_id)
     or exists (select 1 from public.learner_workspace_links where workspace_id = v_workspace_id) then
    raise exception 'Workspace or account is already linked' using errcode = '23505';
  end if;

  insert into public.learner_workspace_links (user_id, workspace_id)
  values (v_user_id, v_workspace_id);

  -- Rotate the stored capability so the old browser cookie stops resolving.
  update public.guest_workspaces
  set token_hash = encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex')
  where id = v_workspace_id;

  return v_workspace_id;
end;
$$;
revoke all on function public.claim_guest_workspace(text)
  from public, anon, authenticated;
grant execute on function public.claim_guest_workspace(text) to authenticated;

commit;
