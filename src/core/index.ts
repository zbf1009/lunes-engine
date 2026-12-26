// SPDX-License-Identifier: MPL-2.0

export type WheelItem = { id: string; text: string; weight?: number };
export type Wheel = { id: string; title: string; items: WheelItem[] };
export type Project = { version: 1; wheels: Wheel[] };

type Unavailable = { ok: false; reason: 'empty' | 'invalid' | 'zero' };
type WeightSummary = Unavailable | { ok: true; total: number; scale: number; lastPositive: WheelItem };

function isWeight(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function weightOf(item: WheelItem): number {
  return item.weight === undefined ? 1 : item.weight;
}

function summarize(items: readonly WheelItem[]): WeightSummary {
  let total = 0;
  let lastPositive: WheelItem | undefined;
  let smallest = Infinity;
  for (const item of items) {
    const weight = weightOf(item);
    if (!isWeight(weight)) return { ok: false, reason: 'invalid' };
    total += weight;
    if (weight > 0) {
      lastPositive = item;
      smallest = Math.min(smallest, weight);
    }
  }
  if (!lastPositive) return { ok: false, reason: items.length === 0 ? 'empty' : 'zero' };

  let scale = 1;
  if (!Number.isFinite(total)) {
    scale = 2 ** 1023;
    total = 0;
    for (const item of items) total += weightOf(item) / scale;
  }
  // 若正权重区间可能被浮点舍入吞没，拒绝整次判定，避免排序决定可抽性。
  if (smallest / scale / total < Number.EPSILON) return { ok: false, reason: 'invalid' };
  return { ok: true, total, scale, lastPositive };
}

export function analyze(items: readonly WheelItem[]): Unavailable | { ok: true; probabilities: number[] } {
  const summary = summarize(items);
  if (!summary.ok) return summary;
  const { scale, total } = summary;
  const probabilities = items.map((item) => {
    const weight = weightOf(item);
    return weight === 0 ? 0 : (weight / scale) / total;
  });
  return { ok: true, probabilities };
}

export function pick(items: readonly WheelItem[], point: number): WheelItem {
  if (!Number.isFinite(point) || point < 0 || point >= 1) {
    throw new RangeError('抽取输入必须在 [0, 1) 内');
  }
  const summary = summarize(items);
  if (!summary.ok) throw new RangeError(`转盘无法抽取：${summary.reason}`);

  const { scale, total, lastPositive } = summary;
  let cumulative = 0;
  for (const item of items) {
    const weight = weightOf(item);
    if (weight === 0) continue;
    if (point === 0) return item;
    cumulative += weight / scale;
    // 先累加权重，再换算边界，避免叠加逐项概率的舍入误差。
    if (point < cumulative / total) return item;
  }
  return lastPositive;
}

const projectFields = ['version', 'wheels'];
const wheelFields = ['id', 'title', 'items'];
const itemFields = ['id', 'text', 'weight'];

function requireRecord(data: unknown, path: string, fields: readonly string[]): Record<string, unknown> {
  if (typeof data !== 'object' || data === null) throw new TypeError(`${path} 必须是对象`);
  const prototype: unknown = Object.getPrototypeOf(data);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError(`${path} 必须是普通对象`);
  const unknownField = Object.keys(data).find((key) => !fields.includes(key));
  if (unknownField !== undefined) throw new TypeError(`${path} 包含不支持的字段 ${unknownField}`);
  return data as Record<string, unknown>;
}

function requireList(data: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(data)) throw new TypeError(`${path} 必须是数组`);
  return data;
}

function requireId(id: unknown, used: Set<string>, path: string): string {
  if (typeof id !== 'string' || id.trim() === '') throw new TypeError(`${path}.id 必须是非空字符串`);
  if (used.has(id)) throw new TypeError(`${path}.id 重复：${id}`);
  used.add(id);
  return id;
}

export function parseProject(data: unknown): Project {
  const project = requireRecord(data, '工程', projectFields);
  if (project.version !== 1) throw new TypeError('不支持的工程版本');

  const wheelIds = new Set<string>();
  const itemIds = new Set<string>();
  const wheels: Wheel[] = [];
  for (const entry of requireList(project.wheels, 'wheels')) {
    const path = `wheels[${wheels.length}]`;
    const wheel = requireRecord(entry, path, wheelFields);
    const id = requireId(wheel.id, wheelIds, path);
    const { title } = wheel;
    if (typeof title !== 'string') throw new TypeError(`${path}.title 必须是字符串`);

    const items: WheelItem[] = [];
    for (const entry of requireList(wheel.items, `${path}.items`)) {
      const itemPath = `${path}.items[${items.length}]`;
      const item = requireRecord(entry, itemPath, itemFields);
      const itemId = requireId(item.id, itemIds, itemPath);
      const { text, weight } = item;
      if (typeof text !== 'string') throw new TypeError(`${itemPath}.text 必须是字符串`);
      if (Object.hasOwn(item, 'weight')) {
        if (!isWeight(weight)) throw new TypeError(`${itemPath}.weight 必须是非负有限数`);
        items.push({ id: itemId, text, weight });
      } else {
        items.push({ id: itemId, text });
      }
    }
    wheels.push({ id, title, items });
  }
  return { version: 1, wheels };
}
