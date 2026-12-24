import type { TransactionInput } from "./core.ts";

const KEY = "duitlog_offline_queue_v1";

export interface QueuedTransaction {
  localId: string;
  tx: TransactionInput;
  queuedAt: number;
}

export function getOfflineQueue(): QueuedTransaction[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveQueue(list: QueuedTransaction[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* ignore quota errors */
  }
}

export function enqueueOfflineTx(tx: TransactionInput): QueuedTransaction {
  const item: QueuedTransaction = {
    localId: `off_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tx,
    queuedAt: Date.now(),
  };
  saveQueue([...getOfflineQueue(), item]);
  return item;
}

export function removeOfflineTx(localId: string) {
  saveQueue(getOfflineQueue().filter((x) => x.localId !== localId));
}

export async function flushOfflineQueue(
  createFn: (tx: TransactionInput) => Promise<unknown>
): Promise<{ synced: number; remaining: number }> {
  const queue = getOfflineQueue();
  if (!queue.length) return { synced: 0, remaining: 0 };
  let synced = 0;
  const keep: QueuedTransaction[] = [];
  for (const item of queue) {
    try {
      await createFn(item.tx);
      synced += 1;
    } catch (err: any) {
      // Stop on network/auth failure, keep remaining for retry
      if (err?.status === 401 || err?.name === "TypeError" || !err?.status) {
        keep.push(item);
      }
      // Drop validation failures (400) so one bad item never jams the queue
    }
  }
  saveQueue(keep);
  return { synced, remaining: keep.length };
}
