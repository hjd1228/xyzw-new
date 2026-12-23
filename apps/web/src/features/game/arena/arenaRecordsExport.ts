import type { ArenaRecordItem } from "@xyzw/contracts";
import {
  buildArenaRecordOpponentRateViews,
  buildArenaRecordWinRateSummary,
  formatArenaScoreDelta,
  resolveCorrectedRecordLineupType,
} from "./arenaLogic";

function readCssToken(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const val = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return val || fallback;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

export function exportArenaRecordsPng(params: {
  roleName: string;
  server: string;
  records: readonly ArenaRecordItem[];
  manualLookup: ReadonlyMap<string, string>;
}): { ok: boolean; error?: string } {
  const { roleName, server, records, manualLookup } = params;
  if (records.length === 0) {
    return { ok: false, error: "当前暂无可导出的竞技场记录。" };
  }
  if (typeof document === "undefined") {
    return { ok: false, error: "当前环境不支持图片导出。" };
  }

  const maxRows = Math.min(records.length, 40);
  const rows = records.slice(0, maxRows);
  const summary = buildArenaRecordWinRateSummary(records);
  const opponents = buildArenaRecordOpponentRateViews(records, 6);

  const width = 920;
  const padding = 28;
  const headerH = 92;
  const summaryH = 56;
  const oppRows = opponents.length > 0 ? Math.ceil(opponents.length / 3) : 0;
  const oppH = oppRows > 0 ? oppRows * 38 + 20 : 0;
  const rowH = 44;
  const tableHeaderH = 34;
  const footerH = 34;
  const height =
    padding * 2 +
    headerH +
    summaryH +
    oppH +
    tableHeaderH +
    rows.length * rowH +
    footerH;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { ok: false, error: "浏览器画布初始化失败。" };
  }

  ctx.scale(dpr, dpr);

  const surfaceCanvas = readCssToken("--surface-canvas", "#f5f9f7");
  const surfacePanel = readCssToken("--surface-panel", "#ffffff");
  const surfaceTinted = readCssToken("--surface-tinted", "#f7faf8");
  const borderSubtle = readCssToken("--border-subtle", "#e0eae4");
  const inkPrimary = readCssToken("--ink-primary", "#1f2328");
  const inkSecondary = readCssToken("--ink-secondary", "#4c5b53");
  const inkMuted = readCssToken("--ink-muted", "#7a8880");
  const accentPrimary = readCssToken("--accent-primary", "#297756");
  const statusOk = readCssToken("--status-ok", "#008c60");
  const statusDanger = readCssToken("--status-danger", "#cf414b");
  const statusWarn = readCssToken("--status-warn", "#a96a24");

  ctx.fillStyle = surfaceCanvas;
  ctx.fillRect(0, 0, width, height);

  // Header Banner
  const y0 = padding;
  drawRoundedRect(ctx, padding, y0, width - padding * 2, headerH - 12, 16);
  ctx.fillStyle = accentPrimary;
  ctx.fill();

  ctx.fillStyle = "rgba(255,255,255,0.82)";
  ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText("XYZW · ARENA BATTLE RECORDS", padding + 20, y0 + 26);

  ctx.fillStyle = "#ffffff";
  ctx.font = '700 20px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(
    truncateCanvasText(ctx, `竞技场对战记录 · ${roleName} (${server})`, width - 220),
    padding + 20,
    y0 + 54
  );

  ctx.fillStyle = "rgba(255,255,255,0.86)";
  ctx.font = '500 12px ui-monospace, Menlo, monospace';
  const exportedLabel = new Date().toLocaleString("zh-CN", { hour12: false });
  ctx.textAlign = "right";
  ctx.fillText(exportedLabel, width - padding - 20, y0 + 52);
  ctx.textAlign = "left";

  // Summary bar
  let cursorY = y0 + headerH;
  drawRoundedRect(ctx, padding, cursorY, width - padding * 2, summaryH - 12, 12);
  ctx.fillStyle = surfacePanel;
  ctx.fill();
  ctx.strokeStyle = borderSubtle;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillStyle = inkPrimary;
  ctx.fillText(`记录胜率：${summary.rate}%`, padding + 18, cursorY + 27);
  ctx.fillStyle = inkSecondary;
  ctx.fillText(`总场次：${summary.total}`, padding + 190, cursorY + 27);
  ctx.fillStyle = statusOk;
  ctx.fillText(`胜：${summary.wins}`, padding + 330, cursorY + 27);
  ctx.fillStyle = statusDanger;
  ctx.fillText(`负：${summary.losses}`, padding + 430, cursorY + 27);
  ctx.fillStyle = inkMuted;
  ctx.textAlign = "right";
  ctx.fillText(
    records.length > maxRows ? `展示最近 ${maxRows} / ${records.length} 条` : `共 ${records.length} 条`,
    width - padding - 18,
    cursorY + 27
  );
  ctx.textAlign = "left";
  cursorY += summaryH;

  // Opponent Win Rates grid
  if (opponents.length > 0) {
    const colW = (width - padding * 2 - 16) / 3;
    opponents.forEach((opp, index) => {
      const col = index % 3;
      const row = Math.floor(index / 3);
      const x = padding + col * (colW + 8);
      const y = cursorY + row * 38;
      drawRoundedRect(ctx, x, y, colW, 30, 8);
      ctx.fillStyle = surfacePanel;
      ctx.fill();
      ctx.strokeStyle = borderSubtle;
      ctx.stroke();

      ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillStyle = inkPrimary;
      ctx.fillText(truncateCanvasText(ctx, opp.name, colW - 110), x + 10, y + 19);

      ctx.font = '700 12px ui-monospace, Menlo, monospace';
      ctx.fillStyle = statusOk;
      ctx.textAlign = "right";
      ctx.fillText(`${opp.rate}% (${opp.wins}/${opp.total})`, x + colW - 10, y + 19);
      ctx.textAlign = "left";
    });
    cursorY += oppH;
  }

  // Table Container
  const tableH = tableHeaderH + rows.length * rowH;
  drawRoundedRect(ctx, padding, cursorY, width - padding * 2, tableH, 12);
  ctx.fillStyle = surfacePanel;
  ctx.fill();
  ctx.strokeStyle = borderSubtle;
  ctx.stroke();

  // Table header
  ctx.fillStyle = surfaceTinted;
  ctx.fillRect(padding + 1, cursorY + 1, width - padding * 2 - 2, tableHeaderH - 1);
  ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillStyle = inkMuted;
  ctx.fillText("方向", padding + 16, cursorY + 21);
  ctx.fillText("对手 / 流派", padding + 80, cursorY + 21);
  ctx.fillText("结果 / 积分", padding + 470, cursorY + 21);
  ctx.fillText("时间", padding + 610, cursorY + 21);
  ctx.fillText("来源", width - padding - 60, cursorY + 21);
  cursorY += tableHeaderH;

  rows.forEach((item, index) => {
    const ry = cursorY + index * rowH;
    ctx.strokeStyle = borderSubtle;
    ctx.beginPath();
    ctx.moveTo(padding, ry);
    ctx.lineTo(width - padding, ry);
    ctx.stroke();

    const dirLabel =
      item.direction === "attack" ? "攻" : item.direction === "defense" ? "守" : "?";
    ctx.font = '700 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillStyle = item.direction === "attack" ? statusWarn : accentPrimary;
    ctx.fillText(dirLabel, padding + 22, ry + 26);

    const oppName = item.opponentName ?? "未知玩家";
    const detected = item.detectedLineupType ?? "未知";
    const corrected = resolveCorrectedRecordLineupType(item, manualLookup);
    const lineupDisplay = corrected ? `${detected} → 修正:${corrected}` : detected;

    ctx.fillStyle = inkPrimary;
    ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(truncateCanvasText(ctx, oppName, 190), padding + 80, ry + 26);

    ctx.fillStyle = inkSecondary;
    ctx.font = '500 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(truncateCanvasText(ctx, lineupDisplay, 175), padding + 280, ry + 26);

    const scoreText = formatArenaScoreDelta(item.scoreDelta, "");
    const outcomeText =
      item.isWin === true ? "胜" : item.isWin === false ? "负" : "—";
    ctx.font = '700 12px ui-monospace, Menlo, monospace';
    ctx.fillStyle =
      item.isWin === true
        ? statusOk
        : item.isWin === false
          ? statusDanger
          : inkMuted;
    ctx.fillText(
      scoreText ? `${outcomeText} ${scoreText}` : outcomeText,
      padding + 470,
      ry + 26
    );

    const timeText = new Date(item.foughtAt).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    ctx.font = '500 12px ui-monospace, Menlo, monospace';
    ctx.fillStyle = inkMuted;
    ctx.fillText(timeText, padding + 610, ry + 26);

    const srcLabel =
      item.source === "game" ? "游戏" : item.source === "manual" ? "手动" : "自动";
    ctx.fillText(srcLabel, width - padding - 60, ry + 26);
  });

  // Footer
  ctx.fillStyle = inkMuted;
  ctx.font = '500 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(
    "XYZW 竞技场战报摘要 · 按上海时间统计",
    padding,
    height - padding + 6
  );

  const safeRole = roleName.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, "_").slice(0, 24);
  const stamp = new Date().toISOString().slice(0, 10);
  const link = document.createElement("a");
  link.download = `arena-records-${safeRole || "role"}-${stamp}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();

  return { ok: true };
}
