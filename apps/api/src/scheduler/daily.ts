import { automationDefinitions, type Definitions } from "./automation/definitions.js";
import { z } from "zod";
import { claimCodex, collectJar, JarDenied } from "./automation/freeClaims.js";
import { signIn, state } from "./dailyState.js";
import { attempted, reserveOnce } from "./automation/reservation.js";
import { AutomationKeySchema, MONTHLY_TARGETS, type RoleSettingValues } from "@xyzw/contracts";
import { formation, FormationSkipped, FormationUnconfirmed } from "../modules/game/formation.js";
import { fillMonthly, monthlyPeriod } from "../modules/game/monthly.js";
import { defaultPaceWait, InvalidArenaArea, type PaceWait } from "../modules/game/battles.js";
import { ChestDenied } from "./dailyChests.js";
import { openPriorityDailyChests, PriorityChestIncomplete } from "./daily/dailyPriorityChests.js";
import { chestExecution } from "./daily/dailyChestExecution.js";
import { claimHangupRewards, HangupCheckPending } from "./daily/hangupRewards.js";
import { rewardCheckpoint } from "./daily/rewardCheckpoint.js";
import { runDailyArenaWithTicket } from "./daily/dailyArenaFallback.js";
import type { Db } from "../db/client.js";
import { gameDate, runScheduledResource, type Send } from "../modules/game/actions.js";
import { jarRole } from "./jar/jarResetStore.js";
import { resetJar } from "./jar/jarReset.js";
import { dream } from "../modules/game/helpers.js";
import { shanghaiDay } from "../modules/game/reports.js";
import {
  buyDreamItems, dreamRequested, dreamOptions, openDreamSession,
  weirdTowerSteps,
} from "./dungeon.js";
import { signup } from "./signup.js";
import { runTowerSteps } from "./schedules/tower.js";
import { fallbackBuy, shopClub, shopKeys, type ReadOptions } from "./shops.js";
import {
  runDailyArena, runFishPointExchange, runFreeFishing, runFreeGacha, runLegacy, legacyLocked, GongfaCheckPending,
  runMatch, runProgress,
} from "./progress.js";
import { genieKeys, runGenie } from "./genie.js";
import { runSkin } from "./skin.js";
import { runStay, stayKeys } from "./stay.js";
import { GameFailure, unavailableReward } from "./gameFailure.js";
import { readAssets } from "../modules/game/resources.js";
import { dailyProgressConditions, progressToday, recordDailyOutcome } from "../modules/task-control/dailyStatus.js";
import { claimAchievements } from "./achievements.js";
import { claimDailyTaskRewards, hasDailyProgressSwitch, isDailyProgressKey } from "./dailyRewards.js";
import { weeklyQuiz } from "./study.js";
import { observeMonthly, observeTasks } from "../modules/task-control/taskObservations.js";
import { observeRewardError, observeRewardReceipt } from "./schedules/taskEvidence.js";

const counter = z.int().nonnegative();
const purchaseConfig = z.object({
  purchaseCnt: counter,
  purchaseItemList: z
    .array(
      z.object({
        itemId: z.int().positive(),
        discount: z.int().min(1).max(10),
      }),
    )
    .max(100),
});
type Switch = {
  [K in keyof RoleSettingValues]: RoleSettingValues[K] extends boolean
    ? K
    : never;
}[keyof RoleSettingValues];
type Log = (message: string, level?: "warn") => void;

export async function daily(
  db: Db,
  id: string,
  settings: () => RoleSettingValues,
  send: Send,
  log: Log,
  answers: ReadonlyMap<string, number> = new Map(),
  definitions: Definitions = automationDefinitions(),
  options: ReadOptions = () => ({}),
  wait?: PaceWait,
  jarContext?: { runId: string; manual?: boolean; catchupDay?: string },
) {
  const observe = observeTasks(db, id);
  const catchupDay = jarContext?.catchupDay;
  if (catchupDay && catchupDay !== shanghaiDay()) return "日常补跑已跨日，未执行";
  const initial = await send("role_getroleinfo");
  const data = z.object({ role: state.optional() }).parse(initial ?? {}).role;
  const day = gameDate(),
    daily = data?.dailyTask;
  const current =
    daily && shanghaiDay(daily.dailyTime * 1000) === shanghaiDay()
      ? daily
      : undefined;
  if (catchupDay && (catchupDay !== shanghaiDay() || !current ||
      current.dailyTime * 1000 > Date.now() || !progressToday(initial)))
    return "日常补跑：缺少原计划日的有效官方进度，未下发写操作";
  const stats = data?.statistics,
    times = data?.statisticsTime;
  const available = (stamp: number | undefined) =>
    !!current && (stamp ?? 0) < current.dailyTime;
  const supported = new Set<string>([
    ...AutomationKeySchema.options,
    "daily.loginOnce",
    "dungeon.dailyBossFridayNoon",
    "daily.jarSaveMode",
    "daily.blackMarketFridayNoon",
    "daily.blackMarketFallbackBuy",
    ...shopKeys,
    ...genieKeys,
    "event.apexEnable",
    "event.apexAutoBet",
    "event.apexAutoCheer",
    "event.skinUseItems",
    "club.campAutoChallenge",
    "club.campClaimTasks",
    ...dreamOptions,
    ...Object.keys(weirdTowerSteps),
  ]);
  function remaining(condition: number, target: number) {
    if (!current) return 0;
    const value = current.complete[condition] ?? 0;
    return value === -1 ? 0 : Math.max(0, target - value);
  }
  function reserve(
    key: Switch | "event.reserveMatchGold.reward" | "dungeon.dreamSelectHero",
  ) {
    if (gameDate() !== day) throw new Error("Task day changed");
    // A failed reply cannot prove that the game did not apply the action.
    const claimed = reserveOnce(db, id, key, day);
    if (!claimed) log("当日已尝试，跳过 " + key);
    return claimed;
  }
  let partialFailure: string | undefined, dailyProgressed = false;
  // These actions lack their own final progress check. Verify both a new
  // write and a prior reservation that still has an unmet target.
  const toVerify = new Map<Switch, readonly [condition: number, target: number]>();
  const SKIPPED = Symbol("skipped");
  const ALREADY = Symbol("already");
  const isSkipped = (result: unknown): result is { skipReason: string } =>
    result !== null && typeof result === "object" && "skipReason" in result &&
    typeof result.skipReason === "string";
  async function run(
    key: Switch,
    work: (v: RoleSettingValues) => Promise<unknown>,
    when = true,
    once = true,
    verify?: readonly [condition: number, target: number],
  ) {
    supported.add(key);
    const v = settings();
    if (!v[key]) return;
    if (!when) {
      if (current)
        recordDailyOutcome(
          db,
          id,
          day.replaceAll("/", "-"),
          key,
          "skipped",
          "未满足执行条件或已达设定目标",
        );
      log("未满足执行条件或已达目标，跳过 " + key);
      return;
    }
    if (gameDate() !== day) throw new Error("Task day changed");
    if (verify) toVerify.set(key, verify);
    if (once && !reserve(key)) return;
    try {
      const result = await work(v);
      if (result !== null && typeof result === "object" &&
          "success" in result && result.success === false)
        throw new GameFailure("游戏服务拒绝请求（操作未成功）", true);
      const skipped = result === SKIPPED || isSkipped(result);
      if (result !== ALREADY && !skipped && key !== "daily.welfareCard") observeRewardReceipt(observe, key, result);
      if (result !== ALREADY && !skipped && isDailyProgressKey(key))
        dailyProgressed = true;
      if (current && result !== ALREADY)
        recordDailyOutcome(
          db,
          id,
          day.replaceAll("/", "-"),
          key,
          skipped ? "skipped" : "pending",
          isSkipped(result) ? result.skipReason : skipped
            ? "未满足执行条件或已达设定目标"
            : "等待官方进度确认",
        );
    } catch (error) {
      if (unavailableReward(key, error)) {
        observeRewardError(observe, key, error.message);
        log(key + " 已跳过 · " + error.message, "warn");
        return;
      }
      const isolated = error instanceof ChestDenied || error instanceof PriorityChestIncomplete || error instanceof JarDenied || error instanceof FormationSkipped || error instanceof GongfaCheckPending || error instanceof HangupCheckPending ||
        (key === "daily.arena" && error instanceof InvalidArenaArea);
      observeRewardError(observe, key);
      if (current)
        recordDailyOutcome(
          db,
          id,
          day.replaceAll("/", "-"),
          key,
          "failed",
          isolated
            ? error.message
            : "本次执行失败，请刷新官方进度",
        );
      if (isolated) {
        log(key + " · " + error.message + "，继续其余任务", "warn");
        partialFailure = "本轮部分失败 · " + error.message;
        return;
      }
      log(key + " 执行中断，请核对本轮结果", "warn");
      throw error;
    }
  }
  const v = settings();
  for (const key of ["club.saltWarSignup", "club.peachSignup"] as const) {
    await run(
      key,
      () => signup(send, key, settings, () => reserve(key), result => observe(key, result)),
      !!current,
      false,
    );
  }
  if (
    !current &&
    Object.keys(v).some(
      (k) => k.startsWith("daily.") && v[k as keyof RoleSettingValues] === true,
    )
  )
    log("缺少当日进度，跳过依赖进度的任务", "warn");
  // The resource policy is global; only the existing main task switches
  // authorize work. Legacy per-role options cannot disable this fix.
  const priorityBoxes = () => settings()["daily.openBoxes3"];
  const arenaTicket = () => settings()["daily.arena"];
  const boxTarget = remaining(7, 3);
  await run(
    "daily.openBoxes3",
    async () => {
      const result = await openPriorityDailyChests(send, settings, day, priorityBoxes,
        () => reserve("daily.openBoxes3"), log, wait, chestExecution(db, id, day));
      return result === "attempted" ? ALREADY : result;
    },
    boxTarget > 0,
    false,
  );
  await run(
    "daily.recruitEnable",
    async (s) => {
      let count = remaining(4, Number(s["daily.recruitTimes"]));
      if (count > 0 && stats && available(stats["recruit:one:free"])) {
        await send("hero_recruit", {
          recruitType: 3,
          recruitNumber: 1,
          byClub: false,
        });
        count--;
      }
      if (count)
        await runScheduledResource(
          (cmd, payload) => {
            const latest = settings();
            if (
              gameDate() !== day ||
              !latest["daily.recruitEnable"] ||
              latest["daily.recruitTimes"] !== s["daily.recruitTimes"]
            )
              throw new Error("Recruit plan changed");
            return send(cmd, payload);
          },
          { actionId: "recruit", count },
          wait,
        );
    },
    remaining(4, Number(v["daily.recruitTimes"])) > 0,
    true,
    [4, Number(v["daily.recruitTimes"])],
  );
  await run(
    "daily.arena",
    async (s) => {
      const lineup = "daily.arena.formation." + s["daily.arenaFormation"];
      if (attempted(db, id, "daily.arena", day)) return ALREADY;
      if (attempted(db, id, lineup, day)) return { skipReason: "当日阵容切换结果待核对，不重发切换或挑战" };
      try {
        const res = await runDailyArenaWithTicket(send, settings, day, initial, arenaTicket,
          () => reserve("daily.arena"), log);
        return res === "attempted" ? ALREADY : res;
      } catch (error) {
        if (error instanceof FormationUnconfirmed && !(error instanceof FormationSkipped))
          reserveOnce(db, id, lineup, day);
        throw error;
      }
    },
    !!current && monthlyPeriod().arenaOpen && remaining(13, 1) > 0,
    false,
  );
  await run(
    "living.normalFish",
    async () => {
      if (attempted(db, id, "living.normalFish", day)) return ALREADY;
      const res = await runFreeFishing(
        send,
        settings,
        day,
        () => reserve("living.normalFish"),
        log,
        wait,
        initial,
      );
      if (res === "done") observe("living.normalFish", { status: "completed", detail: "本次免费钓鱼已回读确认" });
      return res === "skipped" ? SKIPPED : res === "attempted" ? ALREADY : undefined;
    },
    !!current && !v["living.normalFishMonthly"],
    false,
  );
  await run(
    "living.normalFishMonthly",
    async () => {
      const result = await fillMonthly(
        send,
        { actionId: "monthly.fill", fish: 320, arena: 0 },
        {
          enabled: () => settings()["living.normalFishMonthly"],
          reserve: () => reserve("living.normalFishMonthly"),
          log: (message) => log(message, "warn"),
        },
        wait,
      );
      if (result.stoppedReason !== "period_changed") observeMonthly(observe, "living.normalFishMonthly", result.progress.fish, MONTHLY_TARGETS.fish);
      log(
        "月度钓鱼已确认 " +
          result.completed.fish +
          " 次，进度 " +
          result.progress.fish +
          "/320",
      );
      if (result.stoppedReason) {
        const reason = result.stoppedReason;
        log("月度钓鱼停止 " + reason, "warn");
        if (reason !== "insufficient_balance")
          partialFailure ??= "本轮部分未完成 · 月度钓鱼停止（" + reason + "）";
        return { skipReason: "月度钓鱼已停止（" + reason + "）" };
      }
    },
    !!current,
    false,
  );
  await run(
    "daily.shareOnce",
    () => send("system_mysharecallback", { type: 3, isSkipShareCard: true }),
    remaining(2, 1) > 0,
    true,
    [2, 1],
  );
  await run(
    "daily.friendGold",
    () => send("friend_batch", { friendId: 0 }),
    remaining(3, 3) > 0,
    true,
    [3, 3],
  );
  await run(
    "living.refillJarClock",
    () =>
      resetJar({ db, role: jarRole(db, id), send,
        enabled: () => settings()["living.refillJarClock"],
        operationId: jarContext?.runId, runId: jarContext?.runId, wait, log }),
    true,
    false,
  );
  await run(
    "daily.collectAnyJar",
    async () => {
      if (attempted(db, id, "daily.collectAnyJar", day)) return ALREADY;
      const done = await collectJar({ send, settings, day, log,
        reserve: () => reserve("daily.collectAnyJar") });
      return done ? undefined : SKIPPED;
    },
    remaining(14, 1) > 0 && !v["daily.jarSaveMode"], false,
  );
  // The scoped plan already checks the parent opt-in; the two switches can
  // have separate cron expressions, so the parent may not be due right now.
  const fillHangup = v["daily.claimHangup5"] && remaining(5, 5) > 0;
  const hangup = { db, id, send, settings, wait, log };
  await run(
    "daily.claimHangup",
    () => claimHangupRewards({ ...hangup, fill: false, initial, observe: result => observe("daily.claimHangup", result) }),
    !fillHangup && (!v["daily.claimHangup5"] || !!current),
    false,
  );
  await run("daily.claimHangup5", () => claimHangupRewards({ ...hangup, fill: true,
    expectedStamp: current?.dailyTime }), fillHangup, false);
  await run("daily.goldTouch", async () => {
    if (attempted(db, id, "daily.goldTouch", day)) return ALREADY;
    const result = await runProgress(send, settings, "daily.goldTouch", current!.dailyTime, (count) => {
      // Only the step for the fresh count can be sent, once. A higher marker
      // blocks a regressing snapshot; a lower one never gets replayed.
      for (let n = count; n < 3; n++)
        if (attempted(db, id, "daily.goldTouch.step." + n, day)) return false;
      return reserveOnce(db, id, "daily.goldTouch.step." + count, day);
    }, wait);
    return result === "attempted" ? ALREADY : undefined;
  }, remaining(6, 3) > 0, false);
  let legacyUnavailable: boolean | undefined;
  for (const key of ["daily.claimGongfa", "daily.gongfaRaiseCap"] as const) {
    await run(
      key,
      async () => {
        if (key === "daily.gongfaRaiseCap" && attempted(db, id, key, day)) {
          log("当日已尝试，跳过 " + key);
          return ALREADY;
        }
        legacyUnavailable ??= await legacyLocked(initial, send, definitions);
        if (legacyUnavailable) {
          log("功法需主公 6000 级且主线达到 8001 关，已跳过 " + key);
          observe(key, { status: "not_applicable", detail: "功法未解锁" });
          return SKIPPED;
        }
        try {
          const ledger = key === "daily.claimGongfa" ? rewardCheckpoint(db, id, "gongfa", day) : undefined;
          const result = await runLegacy(send, settings, key, () => reserve(key), ledger, observation => observe(key, observation));
          if (result?.skipReason) log(result.skipReason);
          else if (ledger) log("已回读确认本轮功法残卷领取");
          return result;
        } catch (error) {
          if (error instanceof GameFailure && error.rejected &&
              error.message === "游戏服务拒绝请求（模块未开启）") {
            log("跳过 " + key + "：" + error.message, "warn");
            return SKIPPED;
          }
          throw error;
        }
      },
      !!current,
      false,
    );
  }
  if (current) await shopClub(send, settings, current.dailyTime, reserve);
  for (const key of stayKeys)
    await run(
      key,
      () =>
        runStay(send, settings, current!.dailyTime, key, () => reserve(key), log),
      !!current,
      false,
    );
  const sign = signIn.safeParse(initial);
  if (v["daily.loginReward"] && !sign.success)
    log(
      "daily.loginReward 签到记录 signInReward 缺失或格式异常，已跳过",
      "warn",
    );
  await run(
    "daily.loginReward",
    () => send("system_signinreward"),
    !!current &&
      sign.success &&
      Object.values(sign.data.role.signInReward).some((stamp) => stamp < 0),
  );
  await run("daily.dailyDeal", () =>
    send("discount_claimreward", { discountId: 1 }),
  );
  await run(
    "daily.welfareCard",
    async () => {
      // Legacy whole-item reservations may represent an uncertain write.
      // Honor them for this day instead of replaying during migration.
      if (attempted(db, id, "daily.welfareCard", day)) return ALREADY;
      for (const cardId of [1, 4003]) {
        const card = data?.cardTime?.[cardId];
        if (!((cardId === 1 || card) && available(card?.lastClaimTime))) continue;
        if (gameDate() !== day) throw new Error("Task day changed");
        if (!settings()["daily.welfareCard"]) return SKIPPED;
        if (!reserveOnce(db, id, "daily.welfareCard." + cardId, day)) continue;
        try {
          const receipt = await send("card_claimreward", { cardId });
          if (receipt !== null && typeof receipt === "object" &&
              "success" in receipt && receipt.success === false)
            throw new GameFailure("游戏服务拒绝请求（操作未成功）", true);
          observeRewardReceipt(observe, "daily.welfareCard", receipt);
        } catch (error) {
          if (!unavailableReward("daily.welfareCard", error)) throw error;
          observeRewardError(observe, "daily.welfareCard", error.message);
          log("福利卡 " + cardId + " 已跳过 · " + error.message, "warn");
        }
      }
    },
    !!current,
    false,
  );
  await run(
    "other.claimMail",
    () => send("mail_claimallattachment", { category: 0 }),
    true,
    false,
  );
  await run("treasure.claimWelfare", async () => {
    if (attempted(db, id, "treasure.claimWelfare", day)) return ALREADY;
    await send("collection_goodslist");
    if (!settings()["treasure.claimWelfare"]) return SKIPPED;
    if (!reserve("treasure.claimWelfare")) return ALREADY;
    return send("collection_claimfreereward");
  }, true, false);
  await run("other.claimCodex", async () => {
    if (attempted(db, id, "other.claimCodex", day)) return ALREADY;
    await claimCodex({ send, settings, day, log,
      reserve: () => reserve("other.claimCodex") }, definitions);
  }, true, false);
  await run(
    "club.sign",
    () => send("legion_signin"),
    !times || available(times["legion:sign:in"]),
  );
  const bossCount = available(times?.["legion:boss"])
    ? 0
    : (stats?.["legion:boss"] ?? 0);
  await run(
    "club.bossEnable",
    (s) =>
      formation(send, s["club.bossFormation"], async () => {
        for (
          let n = bossCount;
          n < Number(s["club.bossTimes"]) && settings()["club.bossEnable"];
          n++
        )
          await send("fight_startlegionboss");
      }),
    !!stats && !!times && !!current && Number(v["club.bossTimes"]) > bossCount,
  );
  const now = new Date(Date.now() + 28800000),
    weekday = now.getUTCDay();
  await run(
    "daily.blackMarket",
    async () => {
      const plan = purchaseConfig.parse(await send("store_getpurchase"));
      const next = settings();
      if (
        !next["daily.blackMarket"] ||
        (next["daily.blackMarketFridayNoon"] &&
          weekday === 5 &&
          now.getUTCHours() < 12)
      )
        return SKIPPED;
      if (!plan.purchaseCnt || !plan.purchaseItemList.length) {
        if (!next["daily.blackMarketFallbackBuy"]) {
          log("游戏内黑市采购清单为空，跳过采购", "warn");
          return SKIPPED;
        }
        if (
          !(await fallbackBuy(
            send,
            settings,
            () => reserve("daily.blackMarket"),
            log,
            current!.dailyTime,
            options,
          ))
        )
          return SKIPPED;
      } else {
        if (!reserve("daily.blackMarket")) return ALREADY;
        await send("store_purchase");
      }
      const after = z
        .object({ role: state })
        .parse(await send("role_getroleinfo")).role.dailyTask;
      if (
        !after ||
        after.dailyTime !== current?.dailyTime ||
        !after.complete[12]
      )
        throw new Error("Black market purchase not confirmed");
    },
    remaining(12, 1) > 0 &&
      !(
        weekday === 5 &&
        v["daily.blackMarketFridayNoon"] &&
        now.getUTCHours() < 12
      ),
    false,
  );
  const bossId = [9904, 9905, 9901, 9902, 9903, 9904, 9905][weekday];
  await run(
    "dungeon.dailyBossTrial",
    (s) =>
      formation(send, s["club.bossFormation"], async () => {
        for (let n = 0; n < 3 && settings()["dungeon.dailyBossTrial"]; n++)
          await send("fight_startboss", { bossId });
      }),
    !!current &&
      !(
        weekday === 5 &&
        v["dungeon.dailyBossFridayNoon"] &&
        now.getUTCHours() < 12
      ),
  );
  await run("dungeon.climbTower", (s) =>
    formation(send, s["dungeon.climbTowerFormation"], () =>
      send("fight_starttower"),
    ),
  );
  await run(
    "dungeon.weirdTowerEnable",
    async () => {
      const refusal = await runTowerSteps({
        send, settings, reserve, log, day, current: !!current, wait, observe,
      });
      if (refusal) partialFailure ??= "本轮部分失败 · " + refusal;
    },
    true,
    false,
  );
  supported.add("dungeon.dreamAutoClear");
  supported.add("dungeon.dreamEnable");
  const shop = [...dreamOptions].some((key) => v[key]);
  if (dreamRequested(v) && (current || shop)) {
    const dreamSend = await openDreamSession(
      send, initial, settings, () => reserve("dungeon.dreamSelectHero"), log,
    );
    if (!dreamSend) {
      log("未核实本期梦境已开启，跳过挑战和商人购买");
    } else {
      await run(
        "dungeon.dreamAutoClear",
        async () => {
          let started = false;
          await dream(dreamSend, undefined, () => {
            const next = settings();
            if (
              !next["dungeon.dreamEnable"] ||
              !next["dungeon.dreamAutoClear"] ||
              day !== gameDate()
            )
              return false;
            if (!started) started = reserve("dungeon.dreamAutoClear");
            return started;
          }, { wait: wait ?? defaultPaceWait, log: message => log(message, "warn") });
        },
        !!current && (data?.levelId ?? 0) >= 4000,
        false,
      );
      if (shop)
        await run(
          "dungeon.dreamEnable",
          () =>
            buyDreamItems(dreamSend, settings, () =>
              reserve("dungeon.dreamEnable"),
            ),
          true,
          false,
        );
    }
  }
  await run(
    "dungeon.lampSweepFree",
    async () => {
      for (let genieId = 1; genieId <= 4; genieId++)
        if (available(times?.["genie:daily:free:" + genieId]))
          await send("genie_sweep", { genieId, sweepCnt: 1 });
    },
    !!current && !!times,
  );
  await run(
    "dungeon.lampClaimCarpet",
    async () => {
      const already = available(times?.["genie:sweep:buy"])
        ? 0
        : (stats?.["genie:sweep:buy"] ?? 0);
      for (let i = already; i < 3; i++) await send("genie_buysweep");
    },
    !!current && !!stats && !!times,
  );
  if (current)
    await runGenie(send, settings, current.dailyTime, reserve, options);
  await run(
    "event.skinEnable",
    () => runSkin(send, settings, () => reserve("event.skinEnable"), definitions, log, wait ?? defaultPaceWait),
    !!current,
    false,
  );
  await run(
    "event.reserveMatchGold",
    () => runMatch(send, settings, current!.dailyTime, reserve, log),
    !!current,
    false,
  );
  await run(
    "event.gachaWorkshop",
    async () =>
      (await runFreeGacha(
        send,
        settings,
        current!.dailyTime,
        weekday,
        () => reserve("event.gachaWorkshop"),
        log,
        definitions,
        initial,
        result => observe("event.gachaWorkshop", result),
      )) === "skipped"
        ? SKIPPED
        : undefined,
    !!current,
    false,
  );
  await run(
    "living.fishPointExchange",
    async () => {
      const res = await runFishPointExchange(
        send,
        settings,
        () => reserve("living.fishPointExchange"),
        log,
      );
      return res === "skipped" ? SKIPPED : res === "attempted" ? ALREADY : undefined;
    },
    true,
    false,
  );
  await run(
    "living.weeklyQuiz",
    () => {
      const fromGame = options()["living.quizFromGameTable"];
      return weeklyQuiz(
        send,
        answers,
        () =>
          settings()["living.weeklyQuiz"] &&
          options()["living.quizFromGameTable"] === fromGame,
        () => reserve("living.weeklyQuiz"),
        log,
        fromGame ? definitions : undefined,
        observation => observe("living.weeklyQuiz", observation),
      );
    },
    !!current,
    false,
  );
  await run(
    "other.claimAchievements",
    () =>
      claimAchievements(
        send,
        initial,
        () => settings()["other.claimAchievements"] && gameDate() === day,
        () => reserve("other.claimAchievements"),
        log,
      ),
    true,
    false,
  );
  const rewardsActive = () => hasDailyProgressSwitch(settings());
  if ((toVerify.size || catchupDay) && gameDate() !== day) throw new Error("Task day changed");
  if (current && gameDate() === day && (toVerify.size || rewardsActive())) {
    // Use the same read-back for completion and for reward eligibility.
    const progressRaw = dailyProgressed ? await send("role_getroleinfo") : initial;
    const progress = progressToday(progressRaw, Date.now(), current.dailyTime);
    for (const [key, [condition, target]] of toVerify) {
      const value = progress?.[condition] ?? 0;
      if (progress && (value === -1 || value >= target)) continue;
      const detail = progress
        ? `官方进度 ${value}/${target}，结果待核验`
        : "未取得同一任务周期的官方进度，结果待核验";
      log(key + " · " + detail, "warn");
      partialFailure ??= "本轮部分未完成 · " + key + "：" + detail;
    }
    if (rewardsActive()) await claimDailyTaskRewards({
      db, roleId: id, day, stamp: current.dailyTime, progressRaw,
      hasDailyProgressWrite: dailyProgressed, active: rewardsActive,
      send, definitions, log, wait,
    });
    if (catchupDay) {
      for (const [condition, key, target] of dailyProgressConditions) {
        if (!settings()[key]) continue;
        const count = progress?.[condition] ?? 0;
        if (progress && (count === -1 || count >= target)) continue;
        const detail = progress ? "官方进度 " + count + "/" + target : "官方进度未知";
        log("日常补跑未完成 · " + key + " · " + detail, "warn");
        partialFailure ??= "日常补跑未完成 · " + key + " · " + detail;
      }
    }
  }
  const skipped = Object.entries(settings()).filter(
    ([key, value]) =>
      value === true && !key.startsWith("login.") && !supported.has(key),
  );
  if (skipped.length)
    log("尚未接入，已跳过 " + skipped.map(([name]) => name).join("、"), "warn");
  return partialFailure;
}
