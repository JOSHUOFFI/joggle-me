import { afterEach, describe, expect, it, vi } from "vitest";

type Fixture = {
  candidates?: { id: string }[];
  queued?: { workspace_id: string; object_key: string }[];
  prepared?: Record<string, { data: { workspace_id: string }[] | null; error: unknown | null }>;
  listed?: Record<string, { name: string; id: string | null }[]>;
  listError?: boolean;
  removeErrors?: boolean[];
  queueDeleteError?: boolean;
};

const mocks = vi.hoisted(() => ({ createAdminSupabaseClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabaseClient: mocks.createAdminSupabaseClient,
}));

import { GET } from "@/app/api/cron/guest-workspace-retention/route";

function createClient(fixture: Fixture) {
  const removeCalls: string[][] = [];
  const listCalls: string[] = [];
  const queueDeletes: { workspaceId: string; keys: string[] }[] = [];
  const preparedCalls: string[] = [];
  const removeErrors = [...(fixture.removeErrors ?? [])];

  function query(result: { data: unknown; error: unknown | null }) {
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "lt", "eq", "order", "limit"]) {
      chain[method] = vi.fn(() => chain);
    }
    chain.then = (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject);
    return chain;
  }

  const client = {
    rpc: vi.fn(async (name: string, args: { p_workspace_id: string }) => {
      expect(name).toBe("prepare_expired_guest_workspace_cleanup");
      preparedCalls.push(args.p_workspace_id);
      return fixture.prepared?.[args.p_workspace_id] ?? { data: [{ workspace_id: args.p_workspace_id }], error: null };
    }),
    from: vi.fn((table: string) => {
      if (table === "guest_workspaces") return query({ data: fixture.candidates ?? [], error: null });
      if (table === "guest_workspace_storage_cleanup_queue") {
        const chain: Record<string, unknown> = {};
        chain.select = vi.fn(() => query({ data: fixture.queued ?? [], error: null }));
        chain.delete = vi.fn(() => {
          const deleteChain: Record<string, unknown> = {};
          let workspaceId = "";
          let keys: string[] = [];
          deleteChain.eq = vi.fn((_field: string, value: string) => { workspaceId = value; return deleteChain; });
          deleteChain.in = vi.fn((_field: string, values: string[]) => { keys = values; return deleteChain; });
          deleteChain.then = (resolve: (value: { data: null; error: unknown | null }) => unknown) => {
            queueDeletes.push({ workspaceId, keys });
            return Promise.resolve({ data: null, error: fixture.queueDeleteError ? new Error("delete failed") : null }).then(resolve);
          };
          return deleteChain;
        });
        return chain;
      }
      throw new Error(`Unexpected table ${table}`);
    }),
    storage: {
      from: vi.fn(() => ({
        list: vi.fn(async (workspaceId: string) => {
          listCalls.push(workspaceId);
          return { data: fixture.listError ? null : fixture.listed?.[workspaceId] ?? [], error: fixture.listError ? new Error("list failed") : null };
        }),
        remove: vi.fn(async (keys: string[]) => {
          removeCalls.push(keys);
          return { data: [], error: removeErrors.shift() ? new Error("remove failed") : null };
        }),
      })),
    },
  };

  return { client, listCalls, removeCalls, queueDeletes, preparedCalls };
}

function request() {
  process.env.CRON_SECRET = "retention-test-secret";
  return new Request("http://localhost/api/cron/guest-workspace-retention", {
    headers: { Authorization: "Bearer retention-test-secret" },
  }) as never;
}

afterEach(() => {
  delete process.env.CRON_SECRET;
  mocks.createAdminSupabaseClient.mockReset();
});

describe("guest workspace retention endpoint", () => {
  it("prepares an expired unclaimed workspace before deleting its Storage object", async () => {
    const workspaceId = "11111111-1111-4111-8111-111111111111";
    const objectKey = `${workspaceId}/document.pdf`;
    const ctx = createClient({
      candidates: [{ id: workspaceId }],
      queued: [{ workspace_id: workspaceId, object_key: objectKey }],
      listed: { [workspaceId]: [{ name: "document.pdf", id: "storage-object-id" }] },
    });
    mocks.createAdminSupabaseClient.mockReturnValue(ctx.client);

    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(ctx.preparedCalls).toEqual([workspaceId]);
    expect(ctx.removeCalls).toEqual([[objectKey]]);
    expect(ctx.queueDeletes).toEqual([{ workspaceId, keys: [objectKey] }]);
    expect(await response.json()).toEqual({ examined: 1, deleted: 1, failed: 0 });
  });

  it("leaves a claimed expired workspace and its Storage queue untouched", async () => {
    const workspaceId = "22222222-2222-4222-8222-222222222222";
    const ctx = createClient({
      candidates: [{ id: workspaceId }],
      prepared: { [workspaceId]: { data: [], error: null } },
    });
    mocks.createAdminSupabaseClient.mockReturnValue(ctx.client);

    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(ctx.preparedCalls).toEqual([workspaceId]);
    expect(ctx.listCalls).toEqual([]);
    expect(ctx.removeCalls).toEqual([]);
    expect(ctx.queueDeletes).toEqual([]);
    expect(await response.json()).toEqual({ examined: 1, deleted: 0, failed: 0 });
  });

  it("does not touch Storage when the atomic database preparation fails", async () => {
    const workspaceId = "33333333-3333-4333-8333-333333333333";
    const ctx = createClient({
      candidates: [{ id: workspaceId }],
      prepared: { [workspaceId]: { data: null, error: new Error("database delete failed") } },
    });
    mocks.createAdminSupabaseClient.mockReturnValue(ctx.client);

    const response = await GET(request());
    expect(ctx.removeCalls).toEqual([]);
    expect(ctx.queueDeletes).toEqual([]);
    expect(await response.json()).toEqual({ examined: 1, deleted: 0, failed: 1 });
  });

  it("keeps queue entries after a Storage failure and safely completes them on retry", async () => {
    const workspaceId = "44444444-4444-4444-8444-444444444444";
    const objectKey = `${workspaceId}/document.pdf`;
    const queued = [{ workspace_id: workspaceId, object_key: objectKey }];
    const first = createClient({
      queued,
      listed: { [workspaceId]: [{ name: "document.pdf", id: "storage-object-id" }] },
      removeErrors: [true],
    });
    mocks.createAdminSupabaseClient.mockReturnValue(first.client);
    const firstResponse = await GET(request());
    expect(first.queueDeletes).toEqual([]);
    expect(await firstResponse.json()).toEqual({ examined: 0, deleted: 0, failed: 1 });

    const retry = createClient({
      queued,
      listed: { [workspaceId]: [{ name: "document.pdf", id: "storage-object-id" }] },
    });
    mocks.createAdminSupabaseClient.mockReturnValue(retry.client);
    const retryResponse = await GET(request());
    expect(retry.removeCalls).toEqual([[objectKey]]);
    expect(retry.queueDeletes).toEqual([{ workspaceId, keys: [objectKey] }]);
    expect(await retryResponse.json()).toEqual({ examined: 0, deleted: 1, failed: 0 });
  });

  it("clears already-missing Storage objects without treating them as failures", async () => {
    const workspaceId = "55555555-5555-4555-8555-555555555555";
    const objectKey = `${workspaceId}/already-removed.pdf`;
    const ctx = createClient({ queued: [{ workspace_id: workspaceId, object_key: objectKey }] });
    mocks.createAdminSupabaseClient.mockReturnValue(ctx.client);

    const response = await GET(request());
    expect(ctx.listCalls).toEqual([workspaceId]);
    expect(ctx.removeCalls).toEqual([]);
    expect(ctx.queueDeletes).toEqual([{ workspaceId, keys: [objectKey] }]);
    expect(await response.json()).toEqual({ examined: 0, deleted: 1, failed: 0 });
  });

  it("never removes a key outside its workspace prefix", async () => {
    const workspaceId = "66666666-6666-4666-8666-666666666666";
    const otherWorkspace = "77777777-7777-4777-8777-777777777777";
    const ctx = createClient({
      queued: [{ workspace_id: workspaceId, object_key: `${otherWorkspace}/private.pdf` }],
    });
    mocks.createAdminSupabaseClient.mockReturnValue(ctx.client);

    const response = await GET(request());
    expect(ctx.listCalls).toEqual([]);
    expect(ctx.removeCalls).toEqual([]);
    expect(ctx.queueDeletes).toEqual([]);
    expect(await response.json()).toEqual({ examined: 0, deleted: 0, failed: 1 });
  });

  it("rejects unauthorized requests before creating the admin client", async () => {
    delete process.env.CRON_SECRET;
    const response = await GET(new Request("http://localhost/api/cron/guest-workspace-retention") as never);
    expect(response.status).toBe(401);
    expect(mocks.createAdminSupabaseClient).not.toHaveBeenCalled();
  });
});
