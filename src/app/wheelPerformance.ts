// SPDX-License-Identifier: MPL-2.0

import { analyze, pick, type WheelItem } from '../core/index';

export type WheelSector = {
  item: WheelItem;
  index: number;
  ordinal: number;
  start: number;
  end: number;
  center: number;
  sameName: boolean;
};

type WheelLayout = {
  items: readonly WheelItem[];
  sectors: readonly WheelSector[];
  nonProportional: boolean;
  unavailable?: 'empty' | 'invalid' | 'zero';
};

export function layoutWheel(items: readonly WheelItem[]): WheelLayout {
  const availability = analyze(items);
  if (!availability.ok) return { items, sectors: [], nonProportional: false, unavailable: availability.reason };

  const names = new Map<string, number>();
  let firstWeight: number | undefined;
  let count = 0;
  let nonProportional = false;
  for (const item of items) {
    names.set(item.text, (names.get(item.text) ?? 0) + 1);
    const weight = item.weight ?? 1;
    if (weight <= 0) continue;
    firstWeight ??= weight;
    if (weight !== firstWeight) nonProportional = true;
    count++;
  }

  const sectors: WheelSector[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if ((item.weight ?? 1) <= 0) continue;
    const index = sectors.length;
    const start = index * 360 / count;
    const end = (index + 1) * 360 / count;
    sectors.push({ item, index, ordinal: i + 1, start, end, center: (start + end) / 2, sameName: names.get(item.text)! > 1 });
  }
  return { items, sectors, nonProportional };
}

function wrap(degrees: number): number {
  const remainder = degrees % 360;
  // 负角非常接近零时，加 360 可能舍入到边界；它仍位于最后一个扇区。
  return remainder < 0 ? Math.min(360 - 2 ** -44, remainder + 360) : remainder || 0;
}

function sectorAtAngle(sectors: readonly WheelSector[], angle: number): WheelSector | undefined {
  let lo = 0;
  let hi = sectors.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (angle < sectors[mid].end) hi = mid;
    else lo = mid + 1;
  }
  return sectors[lo];
}

/** 盘面以十二点为零，顺时针为正；固定指针读到的是反方向的盘面角。 */
export function sectorAtPointer(sectors: readonly WheelSector[], rotation: number): WheelSector | undefined {
  return sectorAtAngle(sectors, wrap(-rotation));
}

export function wheelPoint(angle: number, radius: number) {
  const radians = angle * Math.PI / 180;
  return { x: Math.sin(radians) * radius, y: -Math.cos(radians) * radius };
}

/** 用文字外接圆测试任意朝向，保证保持水平的文字不越过扇区边。 */
export function fitsWheelLabel(count: number, radius: number, width: number, height: number): boolean {
  const center = radius * 0.63;
  const edge = count === 1 ? radius : center * Math.sin(Math.min(Math.PI / 2, Math.PI / count));
  return Math.hypot(width, height) / 2 + 2 <= Math.min(radius - center, edge);
}

const fastMs = 1000;
const speed = 0.54; // 度/毫秒；与减速段起速相等。
const readableMs = 230;

type SpinPlan = {
  layout: WheelLayout;
  start: number;
  brakeStart: number;
  travel: number;
  brakeMs: number;
  landing: number;
  reducedMotion: boolean;
};

export type WheelSpin = { plan: SpinPlan } & (
  | { status: 'running'; startedAt: number }
  | { status: 'paused'; elapsed: number }
  | { status: 'settled' }
);

export type WheelFrame = { rotation: number; current: WheelSector } & (
  | { phase: 'fast' }
  | { phase: 'braking'; readable: boolean }
  | { phase: 'settled'; result: WheelSector }
);

export function startWheelSpin(
  layout: WheelLayout,
  rotation: number,
  now: number,
  sample: () => number,
  reducedMotion: boolean,
): WheelSpin | null {
  if (!layout.sectors.length) return null;
  const picked = pick(layout.items, sample());
  const target = layout.sectors.find((sector) => sector.item.id === picked.id)!;
  const start = wrap(rotation);
  const brakeStart = start + speed * fastMs;
  const landing = wrap(-target.center);
  const travel = 360 + wrap(landing - brakeStart);
  const brakeMs = reducedMotion ? 0 : 2 * travel / speed;
  return { status: 'running', startedAt: now, plan: { layout, start, brakeStart, travel, brakeMs, landing, reducedMotion } };
}

export function stopWheelSpin(spin: WheelSpin): WheelSpin {
  return { status: 'settled', plan: spin.plan };
}

export function toggleWheelPause(spin: WheelSpin, now: number): WheelSpin {
  if (spin.status === 'paused') return { status: 'running', startedAt: now - spin.elapsed, plan: spin.plan };
  if (spin.status === 'settled') return spin;
  const elapsed = now - spin.startedAt;
  return elapsed >= fastMs + spin.plan.brakeMs
    ? stopWheelSpin(spin)
    : { status: 'paused', elapsed, plan: spin.plan };
}

// 反求距离落点还有多少时间；超出减速距离的部分仍由高速段跑完。
function timeLeft(plan: SpinPlan, distance: number): number {
  return distance > plan.travel
    ? plan.brakeMs + (distance - plan.travel) / speed
    : plan.brakeMs * Math.sqrt(distance / plan.travel);
}

export function wheelFrame(spin: WheelSpin, now: number): WheelFrame {
  const { plan } = spin;
  const { sectors } = plan.layout;
  const elapsed = spin.status === 'running' ? now - spin.startedAt : spin.status === 'paused' ? spin.elapsed : Infinity;
  if (elapsed >= fastMs + plan.brakeMs) {
    const current = sectorAtPointer(sectors, plan.landing)!;
    return { phase: 'settled', rotation: plan.landing, current, result: current };
  }
  if (elapsed < fastMs) {
    const rotation = plan.reducedMotion ? plan.start : plan.start + speed * Math.max(0, elapsed);
    return { phase: 'fast', rotation, current: sectorAtPointer(sectors, rotation)! };
  }

  const remaining = plan.travel * (1 - (elapsed - fastMs) / plan.brakeMs) ** 2;
  const rotation = plan.brakeStart + (plan.travel - remaining);
  const angle = wrap(-rotation);
  const current = sectorAtAngle(sectors, angle)!;
  const entry = remaining + (current.end - angle);
  const exit = Math.max(0, remaining - (angle - current.start));
  const readable = timeLeft(plan, entry) - timeLeft(plan, exit) >= readableMs;
  return { phase: 'braking', rotation, current, readable };
}
