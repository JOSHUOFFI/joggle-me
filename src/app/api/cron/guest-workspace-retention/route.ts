import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import {
  cleanWorkspaceStorageQueue,
  type WorkspaceStorageCleanupItem,
} from "@/lib/guest-workspace-retention";

export const runtime = "nodejs";
export const maxDuration = 60;

function authorized(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!secret || !supplied) return false;
  const expectedBytes = Buffer.from(secret);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length
    && timingSafeEqual(expectedBytes, suppliedBytes);
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const supabase = createAdminSupabaseClient();
  const expiredBefore = new Date().toISOString();
  const { data: candidates, error: workspaceError } = await supabase
    .from("guest_workspaces")
    .select("id")
    .lt("expires_at", expiredBefore)
    .order("expires_at", { ascending: true })
    .limit(100);

  if (workspaceError) {
    return NextResponse.json({ message: "Retention cleanup is unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const preparedWorkspaceIds = new Set<string>();
  let failed = 0;
  for (const workspace of candidates ?? []) {
    const { data, error } = await supabase.rpc("prepare_expired_guest_workspace_cleanup", {
      p_workspace_id: workspace.id,
      p_expired_before: expiredBefore,
    });
    if (error) {
      failed += 1;
      continue;
    }
    if (data?.some((row: { workspace_id: string }) => row.workspace_id === workspace.id)) {
      preparedWorkspaceIds.add(workspace.id);
    }
  }

  const { data: pendingItems, error: queueError } = await supabase
    .from("guest_workspace_storage_cleanup_queue")
    .select("workspace_id,object_key")
    .order("queued_at", { ascending: true })
    .limit(1_000);
  if (queueError) {
    return NextResponse.json({ message: "Retention cleanup is unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const queueByWorkspace = new Map<string, string[]>();
  for (const item of (pendingItems ?? []) as WorkspaceStorageCleanupItem[]) {
    const keys = queueByWorkspace.get(item.workspace_id) ?? [];
    keys.push(item.object_key);
    queueByWorkspace.set(item.workspace_id, keys);
  }

  const failedWorkspaceIds = new Set<string>();
  const cleanedWorkspaceIds = new Set<string>();
  for (const [workspaceId, objectKeys] of queueByWorkspace) {
    if (await cleanWorkspaceStorageQueue(supabase, workspaceId, objectKeys)) {
      cleanedWorkspaceIds.add(workspaceId);
    } else {
      failedWorkspaceIds.add(workspaceId);
    }
  }

  const deletedWorkspaceIds = new Set([...preparedWorkspaceIds, ...cleanedWorkspaceIds]);
  for (const workspaceId of failedWorkspaceIds) deletedWorkspaceIds.delete(workspaceId);

  return NextResponse.json({ examined: candidates?.length ?? 0, deleted: deletedWorkspaceIds.size, failed: failed + failedWorkspaceIds.size }, {
    headers: { "Cache-Control": "no-store" },
  });
}
