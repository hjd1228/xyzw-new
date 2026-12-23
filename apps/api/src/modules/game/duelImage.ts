import { DuelImageSchema, type Report } from "@xyzw/contracts";

type Match = Exclude<Report, { kind: "standings" }>;
const time = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const segments = new Intl.Segmenter("zh-CN", { granularity: "grapheme" });

function textValue(value: string | number | null | undefined, limit = 48) {
  const clean =
    String(value ?? "未知")
      .normalize("NFC")
      .replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\uFFFE\uFFFF]/gu, " ")
      .trim() || "未知";
  const chars = Array.from(segments.segment(clean), (entry) => entry.segment);
  return (
    chars.length > limit ? chars.slice(0, limit - 1).join("") + "…" : clean
  )
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

// Every dynamic label is a text node. No external resources, CSS, HTML or URLs.
export function duelImage(report: Match) {
  const { duel, result } = report;
  const status =
    result === "win" ? "本方胜" : result === "loss" ? "本方负" : "胜负未知";
  const accent =
    result === "win" ? "#93E7C5" : result === "loss" ? "#FFB394" : "#D0D9E8";
  const text = (
    x: number,
    y: number,
    label: string,
    size: number,
    fill: string,
    weight = 500,
    anchor = "start",
  ) =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}" text-anchor="${anchor}">${label}</text>`;
  function team(x: number, own: boolean) {
    const power = own ? report.powerSelf : report.powerOpponent;
    const name = own ? duel?.selfName : report.opponentName;
    const server = own ? duel?.selfServer : report.opponentServer;
    const fallen = own ? duel?.selfDefeated : duel?.opponentDefeated;
    const p = textValue(power);
    const tint = own ? "#207365" : "#945038";
    const powerSize = Math.min(36, Math.floor(660 / Math.max(1, p.length)));
    return `<g transform="translate(${x} 236)">
      <rect width="496" height="334" rx="22" fill="#FFFFFF"/>
      <rect x="32" y="30" width="8" height="22" rx="4" fill="${tint}"/>
      ${text(52, 49, own ? "本方" : "对手", 21, tint, 700)}
      ${text(32, 107, textValue(name, 11), 34, "#142440", 700)}
      ${text(32, 145, "区服  " + textValue(server, 32), 19, "#586981")}
      <path d="M32 172H464" stroke="#DCE3EC" stroke-width="2"/>
      ${text(32, 211, "战力", 19, "#586981")}
      ${text(32, 257, p, powerSize, "#142440", 700)}
      ${text(32, 304, "倒下武将", 20, "#586981")}
      ${text(464, 304, fallen == null ? "未知" : fallen + " 人", 23, tint, 700, "end")}
    </g>`;
  }
  const target = duel
    ? (duel.targetVerified ? "已核对对手 ID  " : "请求目标 ID（未核实）  ") +
      textValue(duel.targetId)
    : "旧战报 · 未记录目标 ID";
  const initiator = duel?.selfVerified ? "已核对发起者" : "发起者未核实";
  const clock =
    duel?.timeSource === "observed"
      ? "采集时间"
      : duel
        ? "对战时间"
        : "记录时间";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="704" viewBox="0 0 1120 704" font-family="system-ui, PingFang SC, Microsoft YaHei, sans-serif">
    <title>单场切磋 · ${status}</title>
    <rect width="1120" height="704" rx="30" fill="#EDF2F7"/>
    <path d="M0 30Q0 0 30 0H1090Q1120 0 1120 30V295H0Z" fill="#142440"/>
    <path d="M800 0H880L714 236H634ZM914 0H938L772 236H748Z" fill="#203452"/>
    ${text(56, 68, "XYZW   /   单场切磋", 25, "#D0D9E8", 600)}
    ${text(52, 177, status, 78, accent, 750)}
    ${text(1064, 70, "战斗回合", 22, "#D0D9E8", 500, "end")}
    ${text(1064, 174, textValue(report.rounds), 60, "#FFFFFF", 700, "end")}
    ${team(52, true)}${team(572, false)}
    ${text(56, 625, target, 21, "#354866", 600)}
    ${duel ? text(1064, 625, initiator, 19, "#586981", 500, "end") : ""}
    ${text(56, 664, clock + "（上海）  " + time.format(new Date(report.foughtAt)), 19, "#586981")}
    ${text(1064, 664, "单场记录   /   " + textValue(report.id.slice(0, 8)), 18, "#586981", 500, "end")}
  </svg>`;
  return DuelImageSchema.parse(svg);
}
