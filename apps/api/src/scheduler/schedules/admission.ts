// Capacity is per API process. Leave one slot available for independent jar
// checks even if long-running ordinary jobs (e.g. push) occupy the others.
const MAX_SESSIONS = 4;
const START_INTERVAL_MS = 2000;
export const MINUTE_MS = 60000;
const SHANGHAI_OFFSET_MS = 8 * 60 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;

export type Occurrence = {
  roleId: string;
  minute: number;
  rolePlan: boolean;
  due: ReadonlySet<string>;
  jar: boolean;
  afterJar?: true;
  gacha?: boolean;
  afterGacha?: true;
  catchupDue?: ReadonlyMap<string, number>;
};
type Pending = Occurrence & { readyAt: number; expiresAt: number };

function expiresAt(item: Occurrence) {
  const dueAt = item.minute * MINUTE_MS;
  const midnight = (Math.floor((dueAt + SHANGHAI_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - SHANGHAI_OFFSET_MS;
  return Math.min(midnight, dueAt + (item.jar || item.afterJar || item.gacha || item.afterGacha ? 15 : 5) * MINUTE_MS);
}

export function createScheduleAdmission(opts: {
  isClosing: () => boolean;
  // Return a completion lease, a pre-start requeue, or nothing if the
  // occurrence no longer has executable work. Never retry a started run.
  attempt: (item: Occurrence) => Promise<void> | { readyAt: number; jar: boolean; gacha?: boolean } | undefined;
  expired: (item: Occurrence) => void;
}) {
  const pending = new Map<string, Pending>();
  let timer: NodeJS.Timeout | undefined;
  let active = 0, ordinary = 0, nextStart = 0;

  const hasSlot = (item: Occurrence) => active < MAX_SESSIONS &&
    (item.jar || ordinary < MAX_SESSIONS - 1);

  function enqueue(item: Occurrence, readyAt = item.minute * MINUTE_MS) {
    const key = item.roleId + ":" + item.minute + (item.catchupDue ? ":daily" : "");
    pending.set(key, { ...item, readyAt, expiresAt: expiresAt(item) });
  }

  function drain() {
    clearTimeout(timer);
    timer = undefined;
    if (opts.isClosing()) return;
    const queue = [...pending].sort(([, a], [, b]) => Number(b.jar) - Number(a.jar) ||
      Number(Boolean(b.gacha)) - Number(Boolean(a.gacha)) || Number(Boolean(a.catchupDue)) - Number(Boolean(b.catchupDue)) || a.minute - b.minute);
    for (const [key, item] of queue) {
      const now = Date.now();
      if (item.expiresAt <= now) {
        pending.delete(key);
        opts.expired(item);
      } else if (item.readyAt <= now && nextStart <= now && hasSlot(item)) {
        pending.delete(key);
        const result = opts.attempt(item);
        if (result && "readyAt" in result) enqueue({ ...item, jar: result.jar, gacha: result.gacha ?? item.gacha }, result.readyAt);
        else if (result) {
          const jar = item.jar;
          active++;
          if (!jar) ordinary++;
          nextStart = Date.now() + START_INTERVAL_MS;
          const release = () => {
            active--;
            if (!jar) ordinary--;
            drain();
          };
          void result.then(release, release);
        }
      }
    }
    let wake = Infinity;
    for (const item of pending.values()) {
      wake = Math.min(wake, item.expiresAt);
      if (hasSlot(item)) wake = Math.min(wake, Math.max(item.readyAt, nextStart));
    }
    if (Number.isFinite(wake)) {
      timer = setTimeout(drain, Math.max(0, wake - Date.now()));
      timer.unref();
    }
  }

  function removeRole(roleId: string) {
    let removed = false;
    for (const [key, item] of pending)
      if (item.roleId === roleId) removed = pending.delete(key) || removed;
    if (!pending.size) clear();
    return removed;
  }

  function clear() {
    pending.clear();
    clearTimeout(timer);
    timer = undefined;
  }

  return { enqueue, drain, removeRole, clear };
}
