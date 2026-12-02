import type { DatabaseClient } from "@/lib/supabase/types";
import { STORAGE_BUCKET } from "@/lib/materials/files";

export type WorkspaceStorageCleanupItem = {
  workspace_id: string;
  object_key: string;
};

const STORAGE_LIST_PAGE_SIZE = 1_000;
const STORAGE_REMOVE_BATCH_SIZE = 100;

export async function cleanWorkspaceStorageQueue(
  supabase: DatabaseClient,
  workspaceId: string,
  objectKeys: string[],
): Promise<boolean> {
  try {
    const prefix = `${workspaceId}/`;
    const keys = [...new Set(objectKeys)];
    if (keys.some((key) => {
      if (!key.startsWith(prefix)) return true;
      const name = key.slice(prefix.length);
      return !name || name.includes("/");
    })) return false;

    const existingNames = new Set<string>();
    for (let offset = 0; ; offset += STORAGE_LIST_PAGE_SIZE) {
      const { data, error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .list(workspaceId, { limit: STORAGE_LIST_PAGE_SIZE, offset });
      if (error || !data) return false;
      for (const object of data) {
        if (object.id !== null && object.id !== undefined) existingNames.add(object.name);
      }
      if (data.length < STORAGE_LIST_PAGE_SIZE) break;
    }

    // Listing first makes already-absent objects a successful, retry-safe case.
    const existingKeys = keys.filter((key) => existingNames.has(key.slice(prefix.length)));
    for (let offset = 0; offset < existingKeys.length; offset += STORAGE_REMOVE_BATCH_SIZE) {
      const { error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .remove(existingKeys.slice(offset, offset + STORAGE_REMOVE_BATCH_SIZE));
      if (error) return false;
    }

    const { error } = await supabase
      .from("guest_workspace_storage_cleanup_queue")
      .delete()
      .eq("workspace_id", workspaceId)
      .in("object_key", keys);
    return !error;
  } catch {
    // Queue entries remain durable so transient network errors can be retried.
    return false;
  }
}
