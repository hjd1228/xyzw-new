import { createHash, randomBytes, randomUUID } from "node:crypto";
import cron, { type ScheduledTask } from "node-cron";
import { isNull, and, eq, isNotNull, count, desc } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type {
  GameModuleKey,
  GameProtocolAdapter,
  BattlefieldTarget,
  EnterBattlefield,
  TaskRunStatus,
} from "@xyzw/shared";
import type {
  PushLogCategory,
  H5Context,
  H5IdentityQuery,
  H5Lease,
  UpdateTaskScheduleRequest,
} from "@xyzw/contracts";
import type { Db } from "../db/client.js";
import { configs, runs, logs } from "../db/schema/workbench.js";
import { roles, type Role } from "../db/schema/roles.js";
import { users } from "../db/schema/auth.js";
import { iso } from "../plugins/auth.js";
import { ApiError, missing, conflict } from "../plugins/errorHandler.js";
import type { Hub } from "../realtime/hub.js";
import { equal, unseal } from "../modules/auth/crypto.js";
import { saveRoleProfile } from "../modules/roles/profile.js";
import {
  paused,
  readSettings,
  recordLoginConflict,
} from "../modules/roles/settings.js";
import {
  action,
  apexProgress,
  push,
  type Send,
} from "../modules/game/actions.js";
import { daily } from "./daily.js";
import { operationBatch } from "../modules/task-control/operationLogs.js";
import type { gameData } from "../config/gameData.js";
import { readPushLineups, PushStopped } from "../modules/game/pushLineups.js";
import { readCampStrategy } from "../modules/game/campStrategy.js";
import { runCamp } from "./camp.js";
import { runApex } from "./apex.js";
import { syncCamp } from "../modules/game/reports.js";
import {
  h5Identity,
  readH5Bin,
  selectH5Bin,
  verifyH5File,
} from "../modules/game/h5Bin.js";

type Run = typeof runs.$inferSelect;
class GameFailure extends Error {}
function commandFailure(reason?: string) {
  switch (reason) {
    case "指令超时":
    case "游戏服务拒绝请求":
    case "游戏回包解析失败":
      return new GameFailure(reason);
    case "连接已断开":
      return new GameFailure("等待游戏回包时连接断开");
    default:
      return new GameFailure("游戏指令执行失败");
  }
}
type Job = {
  run: Run;
  done?: Promise<void>;
  position: number;
  abort?: AbortController;
  pushing?: boolean;
};
const invalid = () =>
  new ApiError(400, "VALIDATION_ERROR", "请检查五段 Cron 表达式与任务模块");
export function validateCron(value: string) {
  const expression = value.split(/\s+/).join(" ");
  const fields = expression.split(" ");
  if (
    fields.length !== 5 ||
    !fields.every((field) =>
      field
        .split(",")
        .every((part) =>
          /^(?:\*|\d{1,2}(?:-\d{1,2})?)(?:\/[1-9]\d?)?$/.test(part),
        ),
    ) ||
    !cron.validate(expression)
  )
    throw invalid();
  return expression;
}
export function createScheduler(
  app: FastifyInstance,
  db: Db,
  hub: Hub,
  adapter: GameProtocolAdapter,
  key: string,
  isMaintenance: () => boolean,
  cronEnabled: boolean,
  assets: ReturnType<typeof gameData>,
  battlefieldEnabled: boolean,
) {
  const jobs = new Map<string, Job>();
  async function connectGame(current: Role, battlefield?: BattlefieldTarget) {
    const { id, userId } = current;
    const token = unseal(key, "role:" + userId + ":" + id, current.encrypted);
    try {
      await adapter.connect(id, token, battlefield);
    } catch {
      throw new GameFailure("游戏 WSS 连接建立失败");
    }
  }
  const interactive = new Map<string, { owner: string; cancelled: boolean }>();
  // The reference H5 shell authenticates with a header-carried cookie name and
  // a device identifier. Keep the matching secret server-side, bound to one
  // lease, and never write it to logs or responses.
  type H5Auth = {
    cookieName: string;
    hash: string;
    device?: string;
    until: number;
    timer: NodeJS.Timeout;
  };
  type Player = H5Lease & {
    owner: string;
    family: string;
    context: Omit<H5Context, "expiresAt">;
    collected: boolean;
    until: number;
    timer: NodeJS.Timeout;
    auth?: H5Auth;
  };
  const players = new Map<string, Player>();
  const runtimeSessions = new Map<string, string>();
  const H5_AUTH_TTL = 60000;
  const H5_HEARTBEAT_SECONDS = 20;
  const secretHash = (value: string) =>
    createHash("sha256").update(value).digest("base64url");
  function endAuth(entry: Player) {
    if (!entry.auth) return;
    clearTimeout(entry.auth.timer);
    runtimeSessions.delete(entry.auth.cookieName);
    entry.auth = undefined;
  }
  function forgetPlayer(id: string) {
    const entry = players.get(id);
    if (!entry) return;
    endAuth(entry);
    clearTimeout(entry.timer);
    players.delete(id);
  }
  function player(id: string) {
    const entry = players.get(id);
    if (entry && entry.until <= Date.now()) {
      forgetPlayer(id);
      return;
    }
    return entry;
  }
  function gameBusy(id: string) {
    return jobs.has(id) || interactive.has(id) || !!player(id);
  }
  function h5State(current: Role) {
    if (paused(readSettings(db, current))) return "paused";
    return gameBusy(current.id) ? "busy" : "ready";
  }
  function closeH5(id: string, family: string, leaseId: string) {
    const entry = player(id);
    if (entry?.family === family && entry.leaseId === leaseId) forgetPlayer(id);
  }
  function activePlayer(current: Role, family: string, leaseId: string) {
    const entry = player(current.id);
    if (
      entry?.owner !== current.userId ||
      entry.family !== family ||
      entry.leaseId !== leaseId
    )
      throw conflict();
    if (closing || isMaintenance() || paused(readSettings(db, current))) {
      forgetPlayer(current.id);
      throw conflict();
    }
    return entry;
  }
  function collectH5Bin(current: Role, family: string, leaseId: string) {
    const entry = activePlayer(current, family, leaseId);
    const { binId } = entry.context;
    if (!binId || entry.collected) throw conflict();
    const bytes = readH5Bin(db, key, current, binId);
    // Only a successful read consumes the allowance. Recheck the deadline
    // after conversion and never extend the lease on download.
    activePlayer(current, family, leaseId).collected = true;
    return bytes;
  }
  function h5Context(current: Role, family: string, leaseId: string) {
    const { context, until } = activePlayer(current, family, leaseId);
    return { ...context, expiresAt: iso(until) };
  }
  function reserveH5(
    current: Role,
    family: string,
    request: H5Lease | Pick<H5Context, "preset" | "binId">,
  ) {
    const { id, name, server, userId: owner } = current;
    let initial: Omit<Player, "until" | "timer">;
    if ("leaseId" in request) {
      const entry = activePlayer(current, family, request.leaseId);
      clearTimeout(entry.timer);
      initial = entry;
    } else {
      if (closing || isMaintenance() || h5State(current) !== "ready")
        throw conflict();
      const binId = selectH5Bin(db, current, request.binId);
      if (binId) verifyH5File(db, key, current, binId);
      initial = {
        owner,
        family,
        leaseId: randomUUID(),
        collected: false,
        context: {
          role: { id, name, server },
          preset: request.preset,
          ...(binId ? { binId } : {}),
        },
      };
    }
    const until = Date.now() + 60000;
    const timer = setTimeout(() => forgetPlayer(id), 60000).unref();
    players.set(id, { ...initial, until, timer });
    const { role, binId } = initial.context;
    return {
      role,
      leaseId: initial.leaseId,
      expiresAt: iso(until),
      ...(binId ? { binId } : {}),
    };
  }
  function scripts(preset: H5Context["preset"]) {
    return preset.enabled
      .map((id) => id + ".js")
      .filter((name) => assets.bundles.has(name));
  }
  // Mint one runtime session for a live lease. Re-minting replaces the old
  // cookie so a stale page cannot keep reading the BIN.
  function issueH5Session(current: Role, family: string, leaseId: string) {
    const entry = activePlayer(current, family, leaseId);
    if (!entry.context.binId || entry.collected) throw conflict();
    endAuth(entry);
    const cookieName = "XYFB_H5_" + randomBytes(18).toString("base64url");
    const secret = randomBytes(32).toString("base64url");
    const auth: H5Auth = {
      cookieName,
      hash: secretHash(secret),
      until: Date.now() + H5_AUTH_TTL,
      timer: setTimeout(() => {
        if (entry.auth === auth) endAuth(entry);
      }, H5_AUTH_TTL).unref(),
    };
    entry.auth = auth;
    runtimeSessions.set(cookieName, current.id);
    return {
      secret,
      session: {
        cookieName,
        expiresAt: auth.until,
        heartbeatIntervalSeconds: H5_HEARTBEAT_SECONDS,
        serverId: current.server,
        scripts: scripts(entry.context.preset),
      },
    };
  }
  function h5Auth(
    family: string,
    cookieName: string,
    secret: string,
    device: string,
  ) {
    const id = runtimeSessions.get(cookieName);
    const entry = id ? player(id) : undefined;
    const auth = entry?.auth;
    if (
      !entry ||
      !auth ||
      entry.family !== family ||
      auth.cookieName !== cookieName ||
      !equal(secretHash(secret), auth.hash)
    )
      throw new ApiError(401, "UNAUTHORIZED", "请重新打开游戏");
    if (auth.until <= Date.now()) {
      endAuth(entry);
      throw new ApiError(401, "UNAUTHORIZED", "请重新打开游戏");
    }
    if (auth.device !== undefined && auth.device !== device) {
      endAuth(entry);
      throw new ApiError(401, "UNAUTHORIZED", "请重新打开游戏");
    }
    let current: Role;
    try {
      current = role(entry.owner, id!);
    } catch {
      forgetPlayer(id!);
      throw new ApiError(401, "UNAUTHORIZED", "请重新打开游戏");
    }
    if (closing || isMaintenance() || paused(readSettings(db, current))) {
      forgetPlayer(id!);
      throw conflict();
    }
    auth.device ??= device;
    return { entry, auth, current };
  }
  function h5AuthContext(
    family: string,
    cookieName: string,
    secret: string,
    device: string,
  ) {
    const { entry, auth, current } = h5Auth(family, cookieName, secret, device);
    const binId = entry.context.binId;
    if (!binId) throw conflict();
    // The workbench download and the runtime context share one allowance.
    if (entry.collected) throw conflict();
    const bytes = readH5Bin(db, key, current, binId);
    try {
      const accountBase64 = bytes.toString("base64");
      entry.collected = true;
      return {
        accountBase64,
        filename: binId + ".bin",
        scripts: scripts(entry.context.preset),
        expiresAt: auth.until,
      };
    } finally {
      bytes.fill(0);
    }
  }
  function h5Bundle(
    name: string,
    family: string,
    cookieName: string,
    secret: string,
    device: string,
  ) {
    const { entry } = h5Auth(family, cookieName, secret, device);
    if (!scripts(entry.context.preset).includes(name)) throw missing();
    const body = assets.bundles.get(name);
    if (!body) throw missing();
    return body;
  }
  function h5Heartbeat(
    family: string,
    cookieName: string,
    secret: string,
    device: string,
  ) {
    const { entry, auth } = h5Auth(family, cookieName, secret, device);
    auth.until = Date.now() + H5_AUTH_TTL;
    clearTimeout(auth.timer);
    auth.timer = setTimeout(() => {
      if (entry.auth === auth) endAuth(entry);
    }, H5_AUTH_TTL).unref();
    return { expiresAt: auth.until };
  }
  const timers = new Map<string, ScheduledTask>();
  let closing = false;
  // A push can be asleep for several minutes, with no outgoing commands to check.
  let windowTimer: NodeJS.Timeout | undefined;
  function watchWindows() {
    if (closing || windowTimer || (!jobs.size && !interactive.size)) return;
    windowTimer = setTimeout(
      () => {
        windowTimer = undefined;
        for (const id of [...jobs.keys(), ...interactive.keys()]) {
          const owner = jobs.get(id)?.run.userId ?? interactive.get(id)?.owner;
          if (!owner) continue;
          try {
            if (paused(readSettings(db, role(owner, id)))) stop(id);
          } catch {
            stop(id);
          }
        }
        watchWindows();
      },
      60000 - (Date.now() % 60000),
    );
    windowTimer.unref();
  }
  function role(userId: string, id: string) {
    const row = db
      .select({ role: roles })
      .from(roles)
      .innerJoin(users, eq(users.id, roles.userId))
      .where(
        and(
          eq(roles.userId, userId),
          eq(roles.id, id),
          isNull(roles.deletedAt),
          eq(users.status, "active"),
        ),
      )
      .get();
    if (!row) throw missing();
    return row.role;
  }
  function connection(owner: string, id: string, reconnectAfter?: string) {
    hub.emit(owner, {
      type: "role.connection.changed",
      ts: iso(),
      payload: {
        roleId: id,
        state: adapter.getStatus(id),
        ...(reconnectAfter ? { reconnectAfter } : {}),
      },
    });
  }
  function append(
    job: Job,
    message: string,
    level: "info" | "warn" | "error" = "info",
    category?: PushLogCategory,
  ) {
    const entry = {
      id: randomUUID(),
      runId: job.run.id,
      position: job.position++,
      message,
      level,
      createdAt: iso(),
    };
    db.insert(logs)
      .values({
        ...entry,
        pushCategory: category ?? null,
        pushStage: category ? job.run.pushLevel : null,
      })
      .run();
    return () =>
      hub.emit(job.run.userId, {
        type: "task.log.appended",
        ts: entry.createdAt,
        payload: { ...entry, roleId: job.run.roleId },
      });
  }
  function log(
    job: Job,
    message: string,
    level: "info" | "warn" | "error" = "info",
    category?: PushLogCategory,
  ) {
    const publish = append(job, message, level, category);
    publish();
  }
  function transition(
    job: Job,
    status: TaskRunStatus,
    message: string,
    category: PushLogCategory = "progress",
  ) {
    const { id, roleId, userId } = job.run;
    const terminal = status !== "running" && status !== "queued";
    const publish = db.transaction(() => {
      if (status !== "queued")
        db.update(runs)
          .set({
            status,
            summary: message,
            finishedAt: terminal ? iso() : null,
            activeRole: terminal ? null : roleId,
          })
          .where(and(eq(runs.id, id), eq(runs.activeRole, roleId)))
          .run();
      return append(
        job,
        message,
        status === "failed"
          ? "error"
          : status === "cancelled"
            ? "warn"
            : "info",
        job.run.hasPush ? category : undefined,
      );
    });
    publish();
    if (terminal) jobs.delete(roleId);
    hub.emit(userId, {
      type: "task.run.updated",
      ts: iso(),
      payload: { runId: id, roleId, status, message },
    });
  }
  async function execute(job: Job, modules: GameModuleKey[]) {
    const { roleId: id, userId } = job.run;
    const active = () => jobs.get(id) === job;
    if (!active()) return;
    transition(job, "running", "任务执行中");
    let failure: string | undefined;
    let failureCategory: PushLogCategory = "connection";
    try {
      const current = role(userId, id);
      if (
        paused(readSettings(db, current)) ||
        (job.run.trigger === "schedule" && !current.autoTaskEnabled)
      ) {
        transition(job, "cancelled", "角色已暂停或关闭计划");
        return;
      }
      if (adapter.getStatus(id) === "unconfigured") {
        connection(userId, id);
        failure = "游戏协议未配置";
        return;
      }
      const connected = connectGame(current);
      connection(userId, id);
      await connected;
      if (!active()) return;
      connection(userId, id);
      if (job.run.hasPush) log(job, "推图任务已连接游戏", "info", "connection");
      failureCategory = "progress";
      const batch = operationBatch(db, id, job.run);
      for (const module of modules) {
        if (paused(readSettings(db, current))) {
          stop(id);
          return;
        }
        const send = batch.wrap(async (command, payload) => {
          if (!active() || isMaintenance() || paused(readSettings(db, current)))
            throw conflict();
          const result = await adapter.sendCommand(id, { command, payload });
          if (!active()) throw conflict();
          if (!result.ok || command !== result.command)
            throw commandFailure(result.errorMessage);
          if (command === "role_getroleinfo")
            saveRoleProfile(db, current, result.data);
          log(
            job,
            "已完成 " + command,
            "info",
            job.pushing ? "detail" : undefined,
          );
          return result.data;
        }, module);
        const v = readSettings(db, current).values;
        switch (module) {
          case "daily-tasks":
            await daily(
              db,
              id,
              () => readSettings(db, current).values,
              send,
              (message, level) => log(job, message, level),
              assets.answers,
            );
            break;
          case "lineup-assistant":
            await send("presetteam_getinfo");
            if (v["lineup.defaultFormation"] !== "none")
              await send("presetteam_saveteam", {
                teamId: Number(v["lineup.defaultFormation"]),
              });
            break;
          case "battle-reports":
            await action(db, id, { actionId: "arena.records" }, send);
            break;
          case "legion-war":
            await action(db, id, { actionId: "salt" }, send);
            break;
          case "camp-challenge":
            await syncCamp(
              db,
              id,
              send,
              await runCamp(
                send,
                () => readSettings(db, current).values,
                () => readCampStrategy(db, current),
                (message) => log(job, message),
              ),
            );
            break;
          case "apex-challenge": {
            await runApex(db, id, send, () => readSettings(db, current).values);
            const { rounds } = await apexProgress(send);
            log(
              job,
              "逐鹿盐山已选队伍 " +
                rounds.reduce((n, r) => n + r.picks, 0) +
                " 支，涉及 " +
                rounds.length +
                " 个阶段",
            );
            break;
          }
          case "pushing-levels":
            job.pushing = true;
            log(job, "推图开始", "info", "progress");
            failure = await push(
              send,
              (message, category) => log(job, message, "info", category),
              job.abort!.signal,
              (level) => {
                if (!active()) throw conflict();
                job.run.pushLevel = level;
                db.update(runs)
                  .set({ pushLevel: level })
                  .where(eq(runs.id, job.run.id))
                  .run();
              },
              () => readPushLineups(db, current),
            );
            job.pushing = false;
            if (failure) {
              failureCategory = "result";
              return;
            }
            break;
        }
      }
    } catch (error) {
      if (error instanceof PushStopped) failureCategory = "lineup";
      else if (error instanceof GameFailure) failureCategory = "connection";
      failure =
        error instanceof GameFailure || error instanceof PushStopped
          ? error.message
          : "任务执行失败";
    } finally {
      if (active()) {
        try {
          await adapter.disconnect(id);
        } catch {
          failure = "连接清理失败";
          failureCategory = "connection";
        }
        if (active()) {
          connection(userId, id);
          transition(
            job,
            failure ? "failed" : "succeeded",
            failure ?? "任务已完成",
            failure ? failureCategory : "progress",
          );
        }
      }
    }
  }
  function start(
    current: Role,
    trigger: Run["trigger"],
    requested?: GameModuleKey[],
  ) {
    const id = current.id;
    if (closing || isMaintenance())
      throw new ApiError(503, "MAINTENANCE_MODE", "系统维护中");
    if (gameBusy(id) || paused(readSettings(db, current))) throw conflict();
    const selected = requested ??
      db.select().from(configs).where(eq(configs.roleId, id)).get()
        ?.enabledModules ?? ["daily-tasks"];
    const modules = [...new Set(selected)];
    if (!modules.length) throw invalid();
    const run: Run = {
      id: randomUUID(),
      roleId: id,
      roleName: current.name,
      userId: current.userId,
      trigger,
      status: "queued",
      startedAt: iso(),
      finishedAt: null,
      summary: "任务已排队",
      activeRole: id,
      hasPush: modules.includes("pushing-levels"),
      pushLevel: null,
    };
    const job: Job = {
      run,
      position: 0,
      abort: new AbortController(),
      pushing: modules[0] === "pushing-levels",
    };
    if (!db.insert(runs).values(run).onConflictDoNothing().run().changes)
      throw conflict();
    jobs.set(id, job);
    watchWindows();
    transition(job, "queued", run.summary);
    job.done = new Promise<void>((resolve) => setImmediate(resolve))
      .then(() => execute(job, modules))
      .catch(() => {
        app.log.error("任务状态写入失败");
      });
    return run;
  }
  const unsubscribe = adapter.onLoginConflict?.((id) => {
    const operation = interactive.get(id);
    const owner = jobs.get(id)?.run.userId ?? operation?.owner;
    if (!owner || closing || operation?.cancelled) return;
    try {
      const until = recordLoginConflict(db, role(owner, id));
      stop(id, until);
    } catch {
      stop(id);
      app.log.error("顶号冷却写入失败");
    }
  });
  function stop(id: string, reconnectAfter?: string) {
    const operation = interactive.get(id);
    if (operation) {
      operation.cancelled = true;
      void adapter.disconnect(id).catch(() => app.log.error("工作台断开失败"));
      if (reconnectAfter) connection(operation.owner, id, reconnectAfter);
      return true;
    }
    const job = jobs.get(id);
    if (!job) return false;
    job.abort?.abort();
    transition(
      job,
      "cancelled",
      reconnectAfter ? "检测到重复登录，已暂停上号" : "任务已停止",
    );
    void adapter.disconnect(id).catch(() => app.log.error("任务连接清理失败"));
    connection(job.run.userId, id, reconnectAfter);
    return true;
  }
  function stopAll(owner?: string) {
    for (const [id, entry] of players)
      if (!owner || entry.owner === owner) forgetPlayer(id);
    for (const [id, op] of interactive)
      if (!owner || op.owner === owner) stop(id);
    for (const [id, job] of jobs)
      if (!owner || job.run.userId === owner) stop(id);
  }
  function unschedule(id: string) {
    void timers.get(id)?.destroy();
    timers.delete(id);
  }
  function schedule(
    owner: string,
    id: string,
    config: UpdateTaskScheduleRequest,
  ) {
    unschedule(id);
    if (!cronEnabled || !config.enabled) return;
    const task = cron.schedule(
      config.cronExpression,
      () => {
        if (
          closing ||
          timers.get(id) !== task ||
          isMaintenance() ||
          gameBusy(id)
        )
          return;
        try {
          const current = role(owner, id);
          if (current.autoTaskEnabled && !paused(readSettings(db, current)))
            start(current, "schedule", config.enabledModules);
        } catch (err) {
          if (!(err instanceof ApiError)) app.log.error("调度失败");
        }
      },
      { timezone: "Asia/Shanghai", noOverlap: true, unref: true },
    );
    timers.set(id, task);
  }
  function save(current: Role, config: UpdateTaskScheduleRequest) {
    const roleId = current.id;
    const values = {
      ...config,
      cronExpression: validateCron(config.cronExpression),
      updatedAt: iso(),
    };
    if (config.enabled && !config.enabledModules.length) throw invalid();
    db.transaction(() => {
      db.insert(configs)
        .values({ roleId, ...values })
        .onConflictDoUpdate({ target: configs.roleId, set: values })
        .run();
      db.update(roles)
        .set({ autoTaskEnabled: config.enabled })
        .where(and(eq(roles.id, roleId), eq(roles.userId, current.userId)))
        .run();
    });
    schedule(current.userId, roleId, values);
    if (!values.enabled && jobs.get(roleId)?.run.trigger === "schedule")
      stop(roleId);
    return { ...values, roleId, roleName: current.name };
  }
  type ScheduleOwner = Pick<Role, "id" | "userId" | "autoTaskEnabled">;
  // Run in the role writer's transaction. Cron timers may only change after commit.
  function syncConfig(current: ScheduleOwner) {
    const config = db
      .select()
      .from(configs)
      .where(eq(configs.roleId, current.id))
      .get();
    if (
      config?.enabled === current.autoTaskEnabled &&
      (!config.enabled || config.enabledModules.length)
    )
      return;
    const next: typeof configs.$inferInsert = {
      roleId: current.id,
      enabled: current.autoTaskEnabled,
      cronExpression: validateCron(config?.cronExpression ?? "0 8 * * *"),
      enabledModules: config?.enabledModules.length
        ? config.enabledModules
        : ["daily-tasks"],
      updatedAt: iso(),
    };
    db.insert(configs)
      .values(next)
      .onConflictDoUpdate({
        target: configs.roleId,
        set: {
          enabled: next.enabled,
          enabledModules: next.enabledModules,
          updatedAt: next.updatedAt,
        },
      })
      .run();
  }
  function roleChanged(current: ScheduleOwner) {
    const config = db
      .select()
      .from(configs)
      .where(eq(configs.roleId, current.id))
      .get();
    if (!config) return;
    if (config.enabled !== timers.has(current.id))
      schedule(current.userId, current.id, config);
    if (!config.enabled && jobs.get(current.id)?.run.trigger === "schedule")
      stop(current.id);
    connection(current.userId, current.id);
  }
  // A single scheduler owns this SQLite database. Recover interrupted runs before loading timers.
  for (const run of db
    .select()
    .from(runs)
    .where(isNotNull(runs.activeRole))
    .all()) {
    transition(
      {
        run,
        position:
          db
            .select({ n: count() })
            .from(logs)
            .where(eq(logs.runId, run.id))
            .get()?.n ?? 0,
      },
      "cancelled",
      "服务重启，任务已中止",
    );
  }
  for (const role of db
    .select({
      id: roles.id,
      userId: roles.userId,
      autoTaskEnabled: roles.autoTaskEnabled,
    })
    .from(roles)
    .where(isNull(roles.deletedAt))
    .all()) {
    syncConfig(role);
    roleChanged(role);
  }
  app.addHook("onClose", async () => {
    closing = true;
    unsubscribe?.();
    clearTimeout(windowTimer);
    for (const id of timers.keys()) unschedule(id);
    const pending = [...jobs.values()].map((job) => job.done);
    stopAll();
    await Promise.allSettled(pending);
  });
  async function withGame<T>(
    current: Role,
    work: (send: Send, enter: EnterBattlefield) => Promise<T>,
    signal: AbortSignal,
    onReserved?: () => void,
  ) {
    const { id, userId } = current;
    const op = { owner: userId, cancelled: false };
    function check() {
      if (
        closing ||
        isMaintenance() ||
        op.cancelled ||
        signal.aborted ||
        jobs.has(id) ||
        paused(readSettings(db, role(userId, id)))
      )
        throw conflict();
    }
    if (gameBusy(id)) throw conflict();
    check();
    if (adapter.getStatus(id) === "unconfigured")
      throw new ApiError(503, "PROTOCOL_UNCONFIGURED", "游戏协议未配置");
    interactive.set(id, op);
    const cancel = () => {
      if (interactive.get(id) === op && !op.cancelled) stop(id);
    };
    signal.addEventListener("abort", cancel, { once: true });
    watchWindows();
    try {
      onReserved?.();
      await connectGame(current);
      connection(userId, id);
      const send: Send = async (command, payload) => {
        check();
        const result = await adapter.sendCommand(id, { command, payload });
        check();
        if (!result.ok || result.command !== command)
          throw commandFailure(result.errorMessage);
        if (command === "role_getroleinfo")
          saveRoleProfile(db, current, result.data);
        return result.data;
      };
      return await work(send, async (target) => {
        if (!battlefieldEnabled)
          throw new ApiError(503, "PROTOCOL_UNCONFIGURED", "尚未配置战场服务");
        check();
        await connectGame(current, target);
        await send("war_enterbattlefield", {
          battlefieldId: target.battlefieldId,
          useGzip: true,
        });
      });
    } catch (error) {
      if (op.cancelled) throw conflict();
      if (error instanceof ApiError) throw error;
      if (error instanceof GameFailure)
        throw new ApiError(502, "PROTOCOL_ERROR", error.message);
      throw new ApiError(502, "PROTOCOL_ERROR", "游戏服务未返回有效结果");
    } finally {
      signal.removeEventListener("abort", cancel);
      await adapter.disconnect(id).catch(() => app.log.error("工作台断开失败"));
      interactive.delete(id);
      connection(userId, id);
    }
  }
  const stats = () => ({
    enabled: cronEnabled,
    enabledPlans:
      db
        .select({ n: count() })
        .from(configs)
        .where(eq(configs.enabled, true))
        .get()?.n ?? 0,
    timers: timers.size,
    interactive: interactive.size,
    jobs: jobs.size,
  });
  function pushStatus(
    current: Role,
    command: "push.start" | "push.stop" | "push.logs" | "level",
  ) {
    const id = current.id;
    if (command === "push.start") {
      const run = start(current, "manual", ["pushing-levels"]);
      return { running: true, runId: run.id };
    }
    if (command === "push.stop" && jobs.get(id)?.pushing) stop(id);
    const running = !!jobs.get(id)?.pushing;
    if (command === "level" && running)
      return {
        running,
        level: jobs.get(id)?.run.pushLevel ?? undefined,
        runId: jobs.get(id)?.run.id,
      };
    if (command !== "push.logs") return { running };
    const state = pushSnapshot(current);
    return {
      running,
      runId: state.run?.id,
      logs: state.logs.map((l) => l.message),
    };
  }
  function pushSnapshot(current: Role) {
    const job = jobs.get(current.id);
    const match = db
      .select()
      .from(runs)
      .where(
        and(
          eq(runs.userId, current.userId),
          eq(runs.roleId, current.id),
          eq(runs.hasPush, true),
          job?.pushing ? eq(runs.id, job.run.id) : undefined,
        ),
      )
      .orderBy(desc(runs.startedAt), desc(runs.id))
      .get();
    const lines = match
      ? db
          .select()
          .from(logs)
          .where(eq(logs.runId, match.id))
          .orderBy(desc(logs.position))
          .limit(100)
          .all()
          .reverse()
      : [];
    return {
      running: !!job?.pushing,
      level: match?.pushLevel ?? null,
      run: match ?? null,
      logs: lines,
    };
  }
  return {
    role,
    save,
    start,
    stop,
    stopAll,
    roleChanged,
    syncConfig,
    unschedule,
    withGame,
    forgetPlayer,
    h5State,
    h5Identity: (current: Role, query: H5IdentityQuery) =>
      h5Identity(db, key, current, query),
    reserveH5,
    h5Context,
    collectH5Bin,
    closeH5,
    issueH5Session,
    h5AuthContext,
    h5Heartbeat,
    h5Bundle,
    publishedBundle: (name: string) => assets.bundles.has(name),
    stats,
    gameConnections: () => adapter.connectionStats?.() ?? null,
    pushStatus,
    pushSnapshot,
  };
}
export type Scheduler = ReturnType<typeof createScheduler>;
