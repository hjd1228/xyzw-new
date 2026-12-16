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

export async function weeklyQuiz(
  send: Send,
  answers: ReadonlyMap<string, number>,
  active: () => boolean,
  reserve: () => boolean,
  log: (text: string, level?: "warn") => void,
) {
  if (!answers.size) {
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
    Date.parse(shanghaiDay(time * 1000)) >= monday;
  if (previous.maxCorrectNum >= 10 && thisWeek(previous.beginTime)) return;
  const enabled = () => day === shanghaiDay() && active();
  if (!enabled() || !reserve()) return;
  const { role, questionList } = start.parse(await send("study_startgame"));
  const options = questionList.map((q) => answers.get(questionKey(q.question)));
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
