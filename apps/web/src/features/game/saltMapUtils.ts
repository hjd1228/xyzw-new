import type { z } from "zod";
import type { SaltMapSchema } from "@xyzw/contracts";

export type SaltMapData = z.infer<typeof SaltMapSchema>;
export type SaltBuilding = SaltMapData["buildings"][number];

export interface PositionedBuilding extends SaltBuilding {
  x: number;
  y: number;
}

export interface SaltMapBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export function parseSaltBuildingCoords(id: string): { x: number; y: number } {
  const parts = id.split("_");
  return {
    x: Number(parts[0]) || 0,
    y: Number(parts[1]) || 0,
  };
}

export function computeSaltMapBounds(
  buildings: ReadonlyArray<{ x: number; y: number }>
): SaltMapBounds {
  if (buildings.length === 0) {
    return { minX: 0, maxX: 10, minY: 0, maxY: 10, width: 10, height: 10 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const b of buildings) {
    if (b.x < minX) minX = b.x;
    if (b.x > maxX) maxX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.y > maxY) maxY = b.y;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const padX = Math.max(1, spanX * 0.08);
  const padY = Math.max(1, spanY * 0.08);
  return {
    minX: minX - padX,
    maxX: maxX + padX,
    minY: minY - padY,
    maxY: maxY + padY,
    width: spanX + padX * 2,
    height: spanY + padY * 2,
  };
}

export function aggregateBuildingsByClub(
  buildings: readonly SaltBuilding[]
): Map<string, { count: number; points: number }> {
  const map = new Map<string, { count: number; points: number }>();
  for (const b of buildings) {
    if (!b.clubId) continue;
    const cur = map.get(b.clubId) ?? { count: 0, points: 0 };
    cur.count += 1;
    cur.points += b.point;
    map.set(b.clubId, cur);
  }
  return map;
}
