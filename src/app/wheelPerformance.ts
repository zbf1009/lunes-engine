// SPDX-License-Identifier: MPL-2.0

import { analyze, type WheelItem, type WheelPreview } from '../core/index';

export type WheelSector = {
  item: WheelItem;
  index: number;
  ordinal: number;
  start: number;
  end: number;
  center: number;
  sameName: boolean;
};

export type WheelLayout = {
  items: readonly WheelItem[];
  excluded: ReadonlyMap<string, string>;
  probabilities?: readonly number[];
  adjustments?: ReadonlyMap<string, string>;
  redraw?: WheelPreview['redraw'];
  sectors: readonly WheelSector[];
  nonProportional: boolean;
  unavailable?: 'empty' | 'excluded' | 'invalid' | 'zero';
};

const noExclusions: ReadonlyMap<string, string> = new Map();

export function layoutWheel(items: readonly WheelItem[], preview?: WheelPreview): WheelLayout {
  const eligible = preview?.items ?? items;
  const excluded = preview?.excluded ?? noExclusions;
  const availability = analyze(eligible);
  const { adjustments, redraw } = preview ?? {};
  if (!availability.ok) {
    const unavailable = availability.reason === 'empty' && excluded.size ? 'excluded' : availability.reason;
    return { items, excluded, adjustments, redraw, sectors: [], nonProportional: false, unavailable };
  }

  const names = new Map<string, number>();
  let firstWeight: number | undefined;
  let count = 0;
  let nonProportional = false;
  for (const item of eligible) {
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
    if (excluded.has(item.id) || (item.weight ?? 1) <= 0) continue;
    const index = sectors.length;
    const start = index * 360 / count;
    const end = (index + 1) * 360 / count;
    sectors.push({ item, index, ordinal: i + 1, start, end, center: (start + end) / 2, sameName: names.get(item.text)! > 1 });
  }
  return { items, excluded, adjustments, redraw, probabilities: availability.probabilities, sectors, nonProportional };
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

const pushMs = 180;
const fastMs = 420;
const spinMs = 4000;
const coastMs = spinMs - fastMs;
// 留一小部分行程做匀减速，避免高次幂在揭晓前几百毫秒看起来已经静止。
const coastTail = .05;
const peakSpeed = 6 * 360 / 1000; // 度/毫秒
const fastTravel = peakSpeed * (fastMs - pushMs / 2);
const reducedMs = 1000;
const landingMargin = 0.15;
const readableHalfMs = 90;

type SpinPlan = {
  layout: WheelLayout;
  target: WheelSector;
  start: number;
  landing: number;
} & (
  | { reducedMotion: true }
  | { reducedMotion: false; coastTravel: number; coastPower: number }
);

type Brake = {
  startedAt: number;
  duration: number;
  from: number;
  to: number;
  tangent: number;
};

export type WheelSpin = { plan: SpinPlan } & (
  | { status: 'running'; startedAt: number }
  | { status: 'paused'; elapsed: number }
  | { status: 'stopping'; brake: Brake }
  | { status: 'settled'; rotation: number }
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
  onDraw: () => WheelItem,
  reducedMotion: boolean,
  landingFraction: number,
): WheelSpin | null {
  if (!layout.sectors.length) return null;
  const picked = onDraw();
  const target = layout.sectors.find((sector) => sector.item.id === picked.id)!;
  const interior = landingMargin + landingFraction * (1 - 2 * landingMargin);
  const sectorAngle = target.start + (target.end - target.start) * interior;
  if (reducedMotion) {
    return { status: 'running', startedAt: now, plan: { layout, target, start: rotation, landing: wrap(-sectorAngle), reducedMotion } };
  }

  // 选最接近名义惯性距离的落点，始终向前；调整幂次让起速和时长不变。
  const nominalLanding = rotation + fastTravel + peakSpeed * coastMs / 5;
  const landing = nominalLanding + wrap(-sectorAngle - nominalLanding + 180) - 180;
  const coastTravel = (landing - rotation) - fastTravel;
  // 两段曲线叠加后的初速度仍等于高速段，结束时速度都为零。
  const coastPower = (peakSpeed * coastMs / coastTravel - 2 * coastTail) / (1 - coastTail);
  return {
    status: 'running', startedAt: now,
    plan: { layout, target, start: rotation, landing, reducedMotion, coastTravel, coastPower },
  };
}

function coastTimeLeft(elapsed: number): number {
  return Math.max(0, 1 - (elapsed - fastMs) / coastMs);
}

function spinRotation(plan: SpinPlan, elapsed: number): number {
  if (elapsed <= 0 || plan.reducedMotion) return plan.start;
  if (elapsed < pushMs) {
    const t = elapsed / pushMs;
    // 积分 smoothstep 速度：从静止平滑施力，到高速段保持同一瞬时速度。
    return plan.start + peakSpeed * pushMs * t ** 3 * (1 - t / 2);
  }
  if (elapsed < fastMs) return plan.start + peakSpeed * (elapsed - pushMs / 2);
  const left = coastTimeLeft(elapsed);
  return plan.landing - plan.coastTravel * ((1 - coastTail) * left ** plan.coastPower + coastTail * left ** 2);
}

function spinSpeed(plan: Extract<SpinPlan, { reducedMotion: false }>, elapsed: number): number {
  if (elapsed < pushMs) {
    const t = elapsed / pushMs;
    return peakSpeed * t ** 2 * (3 - 2 * t);
  }
  if (elapsed < fastMs) return peakSpeed;
  const left = coastTimeLeft(elapsed);
  return plan.coastTravel / coastMs * ((1 - coastTail) * plan.coastPower * left ** (plan.coastPower - 1) + 2 * coastTail * left);
}

export function stopWheelSpin(spin: WheelSpin, now: number): WheelSpin {
  const { plan } = spin;
  if (spin.status === 'settled') return spin;
  if (spin.status === 'stopping') {
    return now - spin.brake.startedAt >= spin.brake.duration
      ? { status: 'settled', plan, rotation: spin.brake.to }
      : spin;
  }
  const elapsed = spin.status === 'running' ? Math.max(0, now - spin.startedAt) : spin.elapsed;
  if (plan.reducedMotion || elapsed >= spinMs) return { status: 'settled', plan, rotation: plan.landing };

  const from = spinRotation(plan, elapsed);
  const remaining = plan.landing - from;
  const speed = spin.status === 'running' ? spinSpeed(plan, elapsed) : 0;
  const fullTurns = Math.floor(remaining / 360);
  const nearest = remaining - fullTurns * 360;
  const minimumTravel = speed * 120 / 2;
  const preferredTravel = speed * 420 / 2;
  // 按平均半速估计制动距离；最多保留一圈，且绝不超过原来的落点。
  const keepTurn = fullTurns > 0 && (nearest < minimumTravel || nearest + 180 < preferredTravel);
  const to = plan.landing - (fullTurns - (keepTurn ? 1 : 0)) * 360;
  const travel = to - from;
  if (travel <= 0) return { status: 'settled', plan, rotation: from };
  const duration = Math.min(580, speed > 0 ? 2 * travel / speed : 160 + travel / 0.85);
  return { status: 'stopping', plan, brake: { startedAt: now, duration, from, to, tangent: speed * duration } };
}

export function toggleWheelPause(spin: WheelSpin, now: number): WheelSpin {
  if (spin.status === 'paused') return { status: 'running', startedAt: now - spin.elapsed, plan: spin.plan };
  if (spin.status !== 'running') return spin;
  const elapsed = Math.max(0, now - spin.startedAt);
  return elapsed >= (spin.plan.reducedMotion ? reducedMs : spinMs)
    ? stopWheelSpin(spin, now)
    : { status: 'paused', elapsed, plan: spin.plan };
}

function brakeRotation(brake: Brake, elapsed: number): number {
  if (elapsed <= 0) return brake.from;
  if (elapsed >= brake.duration) return brake.to;
  const t = elapsed / brake.duration;
  // 起速沿用在转的盘，暂停时从静止开始。起始切线最多是位移的两倍，故三次曲线不反转。
  return brake.to - ((brake.to - brake.from) * (1 + 2 * t) - brake.tangent * t) * (1 - t) ** 2;
}

function settledFrame(plan: SpinPlan, rotation: number): WheelFrame {
  return { phase: 'settled', rotation, current: plan.target, result: plan.target };
}

function brakingFrame(plan: SpinPlan, rotation: number, before: number, after: number): WheelFrame {
  const angle = wrap(-rotation);
  const current = sectorAtAngle(plan.layout.sectors, angle)!;
  // 用未取模的位移检查指针两侧的停留时间，避免转过整圈而误判为同一候选。
  const readable = rotation - before < current.end - angle && after - rotation <= angle - current.start;
  return { phase: 'braking', rotation, current, readable };
}

export function wheelFrame(spin: WheelSpin, now: number): WheelFrame {
  const { plan } = spin;
  if (spin.status === 'settled') return settledFrame(plan, spin.rotation);
  if (spin.status === 'stopping') {
    const { brake } = spin;
    const elapsed = now - brake.startedAt;
    if (elapsed >= brake.duration) return settledFrame(plan, brake.to);
    return brakingFrame(plan, brakeRotation(brake, elapsed),
      brakeRotation(brake, elapsed - readableHalfMs), brakeRotation(brake, elapsed + readableHalfMs));
  }
  const elapsed = spin.status === 'running' ? now - spin.startedAt : spin.elapsed;
  if (elapsed >= (plan.reducedMotion ? reducedMs : spinMs)) return settledFrame(plan, plan.landing);
  const rotation = spinRotation(plan, elapsed);
  if (plan.reducedMotion || elapsed < fastMs) {
    return { phase: 'fast', rotation, current: sectorAtPointer(plan.layout.sectors, rotation)! };
  }
  return brakingFrame(plan, rotation,
    spinRotation(plan, elapsed - readableHalfMs), spinRotation(plan, elapsed + readableHalfMs));
}
