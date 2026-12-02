begin;

-- Persist object paths in the same transaction that deletes an expired,
-- unclaimed workspace. Storage cleanup can then be retried after DB deletion.
create table public.guest_workspace_storage_cleanup_queue (
  workspace_id uuid not null,
  object_key text primary key,
  queued_at timestamptz not null default now(),
  constraint guest_workspace_cleanup_key_owner_check
    check (object_key ~ ('^' || workspace_id::text || '/[^/]+$'))
);
create index guest_workspace_storage_cleanup_queue_workspace_idx
  on public.guest_workspace_storage_cleanup_queue (workspace_id, queued_at);

alter table public.guest_workspace_storage_cleanup_queue enable row level security;
revoke all on public.guest_workspace_storage_cleanup_queue from public, anon, authenticated;
grant select, delete on public.guest_workspace_storage_cleanup_queue to service_role;

create function public.prepare_expired_guest_workspace_cleanup(
  p_workspace_id uuid,
  p_expired_before timestamptz
)
returns table (workspace_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_workspace_id uuid;
begin
  if p_workspace_id is null or p_expired_before is null then
    raise exception 'Workspace and expiry cutoff are required' using errcode = '22023';
  end if;

  -- This lock serializes cleanup with claim_guest_workspace, which locks the
  -- same workspace before inserting its ownership mapping.
  select w.id into v_workspace_id
  from public.guest_workspaces as w
  where w.id = p_workspace_id
    and w.expires_at < p_expired_before
  for update;
  if v_workspace_id is null then return; end if;

  -- Separate statement after acquiring the lock so a claim that committed
  -- while this call waited is visible under READ COMMITTED.
  if exists (
    select 1 from public.learner_workspace_links as link
    where link.workspace_id = v_workspace_id
  ) then
    return;
  end if;

  if exists (
    select 1 from public.learning_documents as document
    where document.user_id = v_workspace_id
      and document.object_key !~ ('^' || v_workspace_id::text || '/[^/]+$')
  ) then
    raise exception 'Workspace contains an invalid Storage object path';
  end if;

  insert into public.guest_workspace_storage_cleanup_queue (workspace_id, object_key)
  select document.user_id, document.object_key
  from public.learning_documents as document
  where document.user_id = v_workspace_id
  on conflict (object_key) do nothing;

  -- Queue insert and database deletion commit or roll back together. FK
  -- restrictions or any other delete failure leave both workspace and files.
  delete from public.guest_workspaces as workspace
  where workspace.id = v_workspace_id
    and workspace.expires_at < p_expired_before;

  return query select v_workspace_id;
end;
$$;
revoke all on function public.prepare_expired_guest_workspace_cleanup(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.prepare_expired_guest_workspace_cleanup(uuid, timestamptz)
  to service_role;

notify pgrst, 'reload schema';
commit;
