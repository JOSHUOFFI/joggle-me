-- Run as the Supabase SQL Editor owner against a disposable/local database
-- after applying the learner Auth migration. Do not run against production.
-- SET ROLE exercises database grants/RLS context; request.jwt.claim.sub below
-- simulates auth.uid(), but does not validate a signed JWT.
begin;

create temporary table claim_test_fixtures (
  user_a uuid not null,
  user_b uuid not null,
  workspace_a uuid not null,
  workspace_b uuid not null,
  workspace_expired uuid not null,
  token_a text not null,
  token_b text not null,
  token_expired text not null,
  document_id uuid not null,
  object_key text not null
);
grant select on claim_test_fixtures to authenticated;

do $$
declare
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_workspace_a uuid := gen_random_uuid();
  v_workspace_b uuid := gen_random_uuid();
  v_workspace_expired uuid := gen_random_uuid();
  v_token_a text := repeat('a', 64);
  v_token_b text := repeat('b', 64);
  v_token_expired text := repeat('c', 64);
  v_document_id uuid := gen_random_uuid();
  v_object_key text := v_workspace_a::text || '/claim-test.txt';
begin
  insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  values
    (v_user_a, 'authenticated', 'authenticated', v_user_a::text || '@auth-claim-test.invalid', now(), '{}'::jsonb, '{}'::jsonb),
    (v_user_b, 'authenticated', 'authenticated', v_user_b::text || '@auth-claim-test.invalid', now(), '{}'::jsonb, '{}'::jsonb);

  insert into public.guest_workspaces (id, token_hash)
  values (v_workspace_a, v_token_a), (v_workspace_b, v_token_b), (v_workspace_expired, v_token_expired);
  update public.guest_workspaces set expires_at = now() - interval '1 minute'
  where id = v_workspace_expired;

  -- Existing learning ownership and Storage path must survive a workspace claim.
  insert into public.learning_documents (
    id, user_id, original_filename, file_type, mime_type, byte_size,
    content_hash, object_key
  ) values (
    v_document_id, v_workspace_a, 'claim-test.txt', 'txt', 'text/plain', 1,
    repeat('d', 64), v_object_key
  );

  insert into pg_temp.claim_test_fixtures values (
    v_user_a, v_user_b, v_workspace_a, v_workspace_b, v_workspace_expired,
    v_token_a, v_token_b, v_token_expired, v_document_id, v_object_key
  );
end;
$$;

-- Check effective grants and the explicit PUBLIC ACL before changing roles.
do $$
declare
  v_function oid := 'public.claim_guest_workspace(text)'::regprocedure;
begin
  if not has_function_privilege('authenticated', v_function, 'EXECUTE') then
    raise exception 'authenticated lacks EXECUTE on claim_guest_workspace';
  end if;
  if has_function_privilege('anon', v_function, 'EXECUTE') then
    raise exception 'anon has EXECUTE on claim_guest_workspace';
  end if;
  if exists (
    select 1
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
    where p.oid = v_function
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ) then
    raise exception 'PUBLIC has EXECUTE on claim_guest_workspace';
  end if;
end;
$$;

-- Invoke as the actual database role granted EXECUTE. The SQL Editor owner
-- supplies a test subject; this does not authenticate a signed JWT.
set local role authenticated;
select set_config('request.jwt.claim.sub', user_a::text, true)
from pg_temp.claim_test_fixtures;

do $$
declare
  f record;
  v_claimed uuid;
  v_failed boolean;
begin
  select * into f from pg_temp.claim_test_fixtures;

  v_claimed := public.claim_guest_workspace(f.token_a);
  if v_claimed <> f.workspace_a then
    raise exception 'Verified account failed to claim its own workspace';
  end if;

  v_failed := false;
  begin
    perform public.claim_guest_workspace(f.token_a);
  exception when insufficient_privilege then
    v_failed := true;
  end;
  if not v_failed then raise exception 'Previously claimed workspace was claimable again'; end if;

  v_failed := false;
  begin
    perform public.claim_guest_workspace(f.token_expired);
  exception when insufficient_privilege then
    v_failed := true;
  end;
  if not v_failed then raise exception 'Expired capability was accepted'; end if;

  -- An account already linked to workspace A cannot claim workspace B.
  v_failed := false;
  begin
    perform public.claim_guest_workspace(f.token_b);
  exception when unique_violation then
    v_failed := true;
  end;
  if not v_failed then raise exception 'Account claimed a second workspace'; end if;
end;
$$;

reset role;

-- Switch identity while retaining the authenticated database role. The old
-- capability must not authorize a second account after rotation.
set local role authenticated;
select set_config('request.jwt.claim.sub', user_b::text, true)
from pg_temp.claim_test_fixtures;

do $$
declare
  f record;
  v_failed boolean := false;
begin
  select * into f from pg_temp.claim_test_fixtures;
  begin
    perform public.claim_guest_workspace(f.token_a);
  exception when insufficient_privilege then
    v_failed := true;
  end;
  if not v_failed then raise exception 'Another account reused the old capability'; end if;
end;
$$;

reset role;

-- As the fixture owner, verify mapping uniqueness, capability rotation, and
-- preservation of the original learning owner and Storage object path.
do $$
declare
  f record;
  v_count integer;
  v_rotated_hash text;
  v_owner uuid;
  v_object_key text;
begin
  select * into f from pg_temp.claim_test_fixtures;

  select count(*) into v_count from public.learner_workspace_links
  where user_id = f.user_a and workspace_id = f.workspace_a;
  if v_count <> 1 then raise exception 'Expected exactly one account/workspace mapping'; end if;

  select token_hash into v_rotated_hash from public.guest_workspaces where id = f.workspace_a;
  if v_rotated_hash is null or v_rotated_hash = f.token_a then
    raise exception 'Workspace capability was not rotated';
  end if;

  select user_id, object_key into v_owner, v_object_key
  from public.learning_documents where id = f.document_id;
  if v_owner <> f.workspace_a then raise exception 'Learning ownership UUID changed'; end if;
  if v_object_key <> f.object_key then raise exception 'Storage object path changed'; end if;

  select count(*) into v_count from public.learner_workspace_links
  where workspace_id in (f.workspace_b, f.workspace_expired);
  if v_count <> 0 then raise exception 'A failed claim created a mapping'; end if;
  if (select token_hash from public.guest_workspaces where id = f.workspace_expired) <> f.token_expired then
    raise exception 'An expired failed claim changed its capability';
  end if;
end;
$$;

rollback;
