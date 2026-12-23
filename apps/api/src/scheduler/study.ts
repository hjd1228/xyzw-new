import {
  dataVersion,
  table,
  id,
  type Definitions,
  type Rules,
} from "./automation/definitions.js";
import { z } from "zod";
import { questionKey } from "../config/gameData.js";
import type { Send } from "../modules/game/actions.js";
import { shanghaiDay } from "../modules/game/reports.js";

const studyId = z.union([z.int().positive(), z.string().min(1).max(64)]);
const progress = z.object({
  beginTime: z.int().nonnegative(),
  maxCorrectNum: z.int().nonnegative(),
});
const start = z.object({
  role: z.object({ study: z.object({ id: studyId }) }),
  questionList: z
    .array(
      z.object({
        id: z.int().positive(),
        question: z.string().min(1).max(512),
      }),
    )
    .min(1)
    .max(10)
    .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length),
});

const question = z.object({
  id,
  questionType: z.literal(1),
  question: z.string().trim().min(1).max(512),
  optionA: z.literal(""),
  optionB: z.literal(""),
  correctOption: z.literal([1, 2]),
});
const reward = z.object({ id, actId: id, correctNum: id, periodType: id });
export function quizTable(rules: Rules) {
  const rewards = table(rules.StudyRewardConf, reward, 256).filter(
    (row) => row.actId === 1,
  );
  if (
    rewards.length !== 10 ||
    rewards.some(
      (row, i) =>
        row.id !== i + 1 || row.correctNum !== i + 1 || row.periodType !== 2,
    )
  )
    throw Error("Unknown quiz thresholds");
  const questions = table(rules.StudyConf, question, 10000);
  const byId = new Map<number, { text: string; answer: number }>();
  const seen = new Set<string>();
  for (const row of questions) {
    const text = questionKey(row.question);
    if (!text || seen.has(text)) throw Error("Ambiguous quiz text");
    seen.add(text);
    byId.set(row.id, { text, answer: row.correctOption });
  }
  return byId;
}

export async function weeklyQuiz(
  send: Send,
  answers: ReadonlyMap<string, number>,
  active: () => boolean,
  reserve: () => boolean,
  log: (text: string, level?: "warn") => void,
  gameTable?: Definitions,
) {
  if (!answers.size && !gameTable) {
    log("每周答题缺少题库，已跳过", "warn");
    return;
  }
  const day = shanghaiDay();
  const today = Date.parse(day);
  const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * 86400000;
  const read = async () =>
    z
      .object({ role: z.object({ study: progress }) })
      .parse(await send("role_getroleinfo")).role.study;
  const previous = await read();
  const thisWeek = (time: number) =>
    time <= Math.floor(Date.now() / 1000) &&
    Date.parse(shanghaiDay(time * 1000)) >= monday;
  if (previous.maxCorrectNum >= 10 && thisWeek(previous.beginTime)) return;
  const enabled = () => day === shanghaiDay() && active();
  let official: ReturnType<typeof quizTable> | undefined;
  if (gameTable) {
    const version = dataVersion.safeParse(
      await send("system_getdatabundlever"),
    ).data;
    if (version)
      try {
        const config = await gameTable(version.dataBundleVer);
        if (config.COMMIT_ID === version.dataBundleVer)
          official = quizTable(config);
      } catch {
        /* Unknown releases cannot be combined with local answers. */
      }
    if (!official) {
      log("当前版本的答题或奖励配置不可核实，已跳过", "warn");
      return;
    }
  }
  if (!enabled() || !reserve()) return;
  const { role, questionList } = start.parse(await send("study_startgame"));
  const options = questionList.map((q) => {
    const text = questionKey(q.question),
      local = answers.get(text);
    if (!official) return local;
    const entry = official.get(q.id);
    if (
      !entry ||
      entry.text !== text ||
      (local !== undefined && local !== entry.answer)
    )
      return;
    return entry.answer;
  });
  if (options.some((v) => !v)) {
    log("题库缺少明确答案，已停止本次答题", "warn");
    return;
  }
  for (const [index, q] of questionList.entries()) {
    if (!enabled()) return;
    await send("study_answer", {
      id: role.study.id,
      questionId: [q.id],
      option: [options[index]],
    });
  }
  const current = await read();
  if (!thisWeek(current.beginTime))
    throw new Error("Study progress unconfirmed");
  const prior = thisWeek(previous.beginTime) ? previous.maxCorrectNum : 0;
  for (
    let rewardId = prior + 1;
    rewardId <= Math.min(10, current.maxCorrectNum);
    rewardId++
  ) {
    if (!enabled()) return;
    await send("study_claimreward", { rewardId });
  }
}
