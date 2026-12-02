-- Run as the Supabase SQL Editor owner against a disposable/local database
-- after applying the retention outbox migration. Never run against production.
-- Database fixtures and cleanup queue changes are rolled back at the end.
begin;

create temporary table retention_test_fixtures (
  learner_id uuid not null,
  restricted_learner_id uuid not null,
  claimed_workspace_id uuid not null,
  guest_workspace_id uuid not null,
  restricted_workspace_id uuid not null,
  claimed_document_id uuid not null,
  guest_document_id uuid not null,
  restricted_document_id uuid not null,
  claimed_quiz_id uuid not null,
  guest_quiz_id uuid not null,
  claimed_attempt_id uuid not null,
  guest_attempt_id uuid not null,
  claimed_object_key text not null,
  guest_object_key text not null,
  restricted_object_key text not null,
  claimed_token_hash text not null,
  guest_token_hash text not null,
  restricted_token_hash text not null
);

do $$
declare
  v_learner_id uuid := gen_random_uuid();
  v_restricted_learner_id uuid := gen_random_uuid();
  v_claimed_workspace_id uuid := gen_random_uuid();
  v_guest_workspace_id uuid := gen_random_uuid();
  v_restricted_workspace_id uuid := gen_random_uuid();
  v_claimed_document_id uuid := gen_random_uuid();
  v_guest_document_id uuid := gen_random_uuid();
  v_restricted_document_id uuid := gen_random_uuid();
  v_claimed_quiz_id uuid := gen_random_uuid();
  v_guest_quiz_id uuid := gen_random_uuid();
  v_claimed_attempt_id uuid := gen_random_uuid();
  v_guest_attempt_id uuid := gen_random_uuid();
  v_claimed_object_key text;
  v_guest_object_key text;
  v_restricted_object_key text;
  v_claimed_token_hash text := repeat('1', 64);
  v_guest_token_hash text := repeat('2', 64);
  v_restricted_token_hash text := repeat('3', 64);
begin
  v_claimed_object_key := v_claimed_workspace_id::text || '/' || v_claimed_document_id::text || '.pdf';
  v_guest_object_key := v_guest_workspace_id::text || '/' || v_guest_document_id::text || '.pdf';
  v_restricted_object_key := v_restricted_workspace_id::text || '/' || v_restricted_document_id::text || '.pdf';

  insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
  values
    (v_learner_id, 'authenticated', 'authenticated', v_learner_id::text || '@retention-test.invalid', now(), '{}'::jsonb, '{}'::jsonb),
    (v_restricted_learner_id, 'authenticated', 'authenticated', v_restricted_learner_id::text || '@retention-test.invalid', now(), '{}'::jsonb, '{}'::jsonb);

  insert into public.guest_workspaces (id, token_hash)
  values
    (v_claimed_workspace_id, v_claimed_token_hash),
    (v_guest_workspace_id, v_guest_token_hash),
    (v_restricted_workspace_id, v_restricted_token_hash);

  insert into public.learner_workspace_links (user_id, workspace_id)
  values
    (v_learner_id, v_claimed_workspace_id),
    (v_restricted_learner_id, v_restricted_workspace_id);

  insert into public.learning_documents (
    id, user_id, original_filename, file_type, mime_type, byte_size,
    content_hash, object_key
  ) values
    (v_claimed_document_id, v_claimed_workspace_id, 'claimed.pdf', 'pdf', 'application/pdf', 1, repeat('a', 64), v_claimed_object_key),
    (v_guest_document_id, v_guest_workspace_id, 'guest.pdf', 'pdf', 'application/pdf', 1, repeat('b', 64), v_guest_object_key),
    (v_restricted_document_id, v_restricted_workspace_id, 'restricted.pdf', 'pdf', 'application/pdf', 1, repeat('c', 64), v_restricted_object_key);

  insert into public.learning_quizzes (
    id, user_id, source_document_id, title, question_count, difficulty,
    duration_minutes, selected_topics
  ) values
    (v_claimed_quiz_id, v_claimed_workspace_id, v_claimed_document_id, 'Claimed retention fixture', 1, 'easy', 5, array['Fixture']),
    (v_guest_quiz_id, v_guest_workspace_id, v_guest_document_id, 'Guest retention fixture', 1, 'easy', 5, array['Fixture']);

  insert into public.quiz_attempts (
    id, user_id, quiz_id, question_count, started_at, deadline_at, answers
  ) values
    (v_claimed_attempt_id, v_claimed_workspace_id, v_claimed_quiz_id, 1, now(), now() + interval '5 minutes', '[null]'::jsonb),
    (v_guest_attempt_id, v_guest_workspace_id, v_guest_quiz_id, 1, now(), now() + interval '5 minutes', '[null]'::jsonb);

  update public.guest_workspaces
  set expires_at = now() - interval '1 day'
  where id in (v_claimed_workspace_id, v_guest_workspace_id, v_restricted_workspace_id);

  insert into pg_temp.retention_test_fixtures values (
    v_learner_id, v_restricted_learner_id, v_claimed_workspace_id, v_guest_workspace_id, v_restricted_workspace_id,
    v_claimed_document_id, v_guest_document_id, v_restricted_document_id,
    v_claimed_quiz_id, v_guest_quiz_id, v_claimed_attempt_id, v_guest_attempt_id,
    v_claimed_object_key, v_guest_object_key, v_restricted_object_key,
    v_claimed_token_hash, v_guest_token_hash, v_restricted_token_hash
  );
end;
$$;

do $$
declare
  v_function oid := 'public.prepare_expired_guest_workspace_cleanup(uuid,timestamptz)'::regprocedure;
begin
  if not has_function_privilege('service_role', v_function, 'EXECUTE') then
    raise exception 'service_role lacks EXECUTE on prepare cleanup';
  end if;
  if has_function_privilege('authenticated', v_function, 'EXECUTE') then
    raise exception 'authenticated can execute prepare cleanup';
  end if;
  if has_function_privilege('anon', v_function, 'EXECUTE') then
    raise exception 'anon can execute prepare cleanup';
  end if;
  if exists (
    select 1 from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
    where p.oid = v_function and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
  ) then
    raise exception 'PUBLIC can execute prepare cleanup';
  end if;
end;
$$;

do $$
declare
  f record;
  v_count integer;
  v_workspace_id uuid;
  v_failed boolean;
begin
  select * into f from pg_temp.retention_test_fixtures;

  -- A claimed workspace must not produce a cleanup job or lose any learning state.
  select count(*) into v_count
  from public.prepare_expired_guest_workspace_cleanup(f.claimed_workspace_id, now());
  if v_count <> 0 then raise exception 'Claimed workspace was prepared for cleanup'; end if;
  if not exists (select 1 from public.learner_workspace_links where workspace_id = f.claimed_workspace_id and user_id = f.learner_id)
     or not exists (select 1 from public.learning_documents where id = f.claimed_document_id and user_id = f.claimed_workspace_id and object_key = f.claimed_object_key)
     or not exists (select 1 from public.learning_quizzes where id = f.claimed_quiz_id and user_id = f.claimed_workspace_id)
     or not exists (select 1 from public.quiz_attempts where id = f.claimed_attempt_id and user_id = f.claimed_workspace_id) then
    raise exception 'Claimed learning ownership or progress was changed';
  end if;
  if exists (select 1 from public.guest_workspace_storage_cleanup_queue where workspace_id = f.claimed_workspace_id) then
    raise exception 'Claimed workspace Storage was queued for deletion';
  end if;

  -- An unclaimed expired workspace is deleted only after its object path is queued.
  select prepared.workspace_id into v_workspace_id
  from public.prepare_expired_guest_workspace_cleanup(f.guest_workspace_id, now()) as prepared;
  if v_workspace_id <> f.guest_workspace_id then raise exception 'Expired guest workspace was not prepared'; end if;
  if exists (select 1 from public.guest_workspaces where id = f.guest_workspace_id)
     or exists (select 1 from public.learning_documents where id = f.guest_document_id)
     or exists (select 1 from public.learning_quizzes where id = f.guest_quiz_id)
     or exists (select 1 from public.quiz_attempts where id = f.guest_attempt_id) then
    raise exception 'Unclaimed workspace learning rows were not removed with the workspace';
  end if;
  if not exists (
    select 1 from public.guest_workspace_storage_cleanup_queue
    where workspace_id = f.guest_workspace_id and object_key = f.guest_object_key
  ) then
    raise exception 'Storage object was not durably queued before workspace deletion';
  end if;

  -- The existing learner mapping FK is the real RESTRICT guard. The function
  -- must skip this workspace; directly exercise queue+delete in a subtransaction
  -- to confirm a FK delete failure rolls the queue insert back too.
  select count(*) into v_count
  from public.prepare_expired_guest_workspace_cleanup(f.restricted_workspace_id, now());
  if v_count <> 0 then raise exception 'Mapped workspace was prepared for cleanup'; end if;

  v_failed := false;
  begin
    insert into public.guest_workspace_storage_cleanup_queue (workspace_id, object_key)
    select document.user_id, document.object_key
    from public.learning_documents as document
    where document.user_id = f.restricted_workspace_id;
    delete from public.guest_workspaces where id = f.restricted_workspace_id;
  exception when foreign_key_violation then
    v_failed := true;
  end;
  if not v_failed then raise exception 'Expected learner workspace mapping to restrict deletion'; end if;
  if not exists (select 1 from public.guest_workspaces where id = f.restricted_workspace_id)
     or not exists (select 1 from public.learning_documents where id = f.restricted_document_id)
     or exists (select 1 from public.guest_workspace_storage_cleanup_queue where workspace_id = f.restricted_workspace_id) then
    raise exception 'Failed database deletion left partial cleanup state';
  end if;
end;
$$;

rollback;
