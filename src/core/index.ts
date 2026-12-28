// SPDX-License-Identifier: MPL-2.0

export type WheelItem = { id: string; text: string; weight?: number };
export type Wheel = { id: string; title: string; items: WheelItem[] };
export type Fact = { id: string; name: string };
export type Rule = { id: string; itemId: string } & (
  | { kind: 'result'; sourceWheelId: string; sourceItemId: string; mode: 'require' | 'exclude' }
  | { kind: 'fact'; factId: string; mode: 'require' | 'exclude' }
  | { kind: 'set'; factId: string; value: boolean }
);
export type Project =
  | { version: 1; wheels: Wheel[]; facts?: never; rules?: never }
  | { version: 2; wheels: Wheel[]; facts: Fact[]; rules: Rule[] };

export type RunState = { results: ReadonlyMap<string, string>; facts: ReadonlySet<string> };
export type WheelPreview = { items: readonly WheelItem[]; excluded: ReadonlyMap<string, string> };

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

export function createRun(): RunState {
  return { results: new Map(), facts: new Set() };
}

function positions(entries: readonly { id: string }[]) {
  const index = new Map<string, number>();
  for (const [i, entry] of entries.entries()) index.set(entry.id, i);
  return index;
}

export function previewWheel(project: Project, wheel: Wheel, run: RunState): WheelPreview {
  const excluded = new Map<string, string>();
  if (project.version === 1 || !project.rules.length) return { items: wheel.items, excluded };

  const targets = new Set<string>();
  for (const item of wheel.items) targets.add(item.id);
  // 只有需要解释排除原因时才索引盘库；每个来源盘的选项至多索引一次。
  let wheels: Map<string, number> | undefined;
  let facts: Map<string, number> | undefined;
  const options = new Map<string, Map<string, number>>();
  for (const rule of project.rules) {
    if (rule.kind === 'set' || !targets.has(rule.itemId)) continue;
    let reason: string;
    if (rule.kind === 'fact') {
      const present = run.facts.has(rule.factId);
      if (present === (rule.mode === 'require')) continue;
      facts ??= positions(project.facts);
      const i = facts.get(rule.factId)!;
      const name = project.facts[i].name.trim() || '未命名事实';
      reason = `第 ${i + 1} 条事实「${name}」${present ? '已成立' : '尚未成立'}`;
    } else {
      const result = run.results.get(rule.sourceWheelId);
      const matched = result === rule.sourceItemId;
      if (matched === (rule.mode === 'require')) continue;
      wheels ??= positions(project.wheels);
      const i = wheels.get(rule.sourceWheelId)!;
      const source = project.wheels[i];
      let items = options.get(source.id);
      if (!items) {
        items = positions(source.items);
        options.set(source.id, items);
      }
      const j = items.get(rule.sourceItemId)!;
      const title = source.title.trim() || '未命名转盘';
      const text = source.items[j].text.trim() || '空白选项';
      const status = result === undefined ? '尚未判定，需要抽中' : matched ? '已抽中' : '未抽中';
      reason = `第 ${i + 1} 盘「${title}」${status}第 ${j + 1} 项「${text}」`;
    }
    const previous = excluded.get(rule.itemId);
    excluded.set(rule.itemId, previous ? `${previous}；${reason}` : reason);
  }
  const items = excluded.size ? wheel.items.filter((item) => !excluded.has(item.id)) : wheel.items;
  return { items, excluded };
}

export function resolveWheel(
  project: Project, wheel: Wheel, run: RunState, preview: WheelPreview, point: number,
): { item: WheelItem; run: RunState } {
  const item = pick(preview.items, point);
  const results = run.results.get(wheel.id) === item.id ? run.results : new Map(run.results).set(wheel.id, item.id);
  // 重新抽取只覆盖该盘的结果；事实只由命中选项的写入规则改变。
  let facts: Set<string> | undefined;
  if (project.rules) {
    for (const rule of project.rules) {
      if (rule.kind !== 'set' || rule.itemId !== item.id || run.facts.has(rule.factId) === rule.value) continue;
      facts ??= new Set(run.facts);
      if (rule.value) facts.add(rule.factId);
      else facts.delete(rule.factId);
    }
  }
  return { item, run: { results, facts: facts ?? run.facts } };
}

const projectFields = ['version', 'wheels'];
const rulesProjectFields = [...projectFields, 'facts', 'rules'];
const wheelFields = ['id', 'title', 'items'];
const itemFields = ['id', 'text', 'weight'];

const factFields = ['id', 'name'];
const resultRuleFields = ['id', 'itemId', 'kind', 'sourceWheelId', 'sourceItemId', 'mode'];
const factRuleFields = ['id', 'itemId', 'kind', 'factId', 'mode'];
const setRuleFields = ['id', 'itemId', 'kind', 'factId', 'value'];

function requireFields(data: object, path: string, fields: readonly string[]) {
  const unknownField = Object.keys(data).find((key) => !fields.includes(key));
  if (unknownField !== undefined) throw new TypeError(`${path} 包含不支持的字段 ${unknownField}`);
}

function requireRecord(data: unknown, path: string, fields?: readonly string[]): Record<string, unknown> {
  if (typeof data !== 'object' || data === null) throw new TypeError(`${path} 必须是对象`);
  const prototype: unknown = Object.getPrototypeOf(data);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError(`${path} 必须是普通对象`);
  if (fields) requireFields(data, path, fields);
  return data as Record<string, unknown>;
}

function requireList(data: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(data)) throw new TypeError(`${path} 必须是数组`);
  return data;
}

function requireId(id: unknown, used: ReadonlySet<string> | ReadonlyMap<string, string>, path: string): string {
  if (typeof id !== 'string' || id.trim() === '') throw new TypeError(`${path}.id 必须是非空字符串`);
  if (used.has(id)) throw new TypeError(`${path}.id 重复：${id}`);
  return id;
}

function parseRules(data: unknown, owners: ReadonlyMap<string, string>, factIds: ReadonlySet<string>): Rule[] {
  const rules: Rule[] = [];
  const ruleIds = new Set<string>();
  const writes = new Map<string, Set<string>>();
  for (const entry of requireList(data, 'rules')) {
    const path = `rules[${rules.length}]`;
    const rule = requireRecord(entry, path);
    const id = requireId(rule.id, ruleIds, path);
    ruleIds.add(id);
    const { itemId, kind, factId, value, mode, sourceWheelId, sourceItemId } = rule;
    if (typeof itemId !== 'string' || !owners.has(itemId)) throw new TypeError(`${path}.itemId 未指向已有选项`);
    if (kind !== 'result' && kind !== 'fact' && kind !== 'set') throw new TypeError(`${path}.kind 不支持此规则类型`);
    if (kind === 'set') {
      requireFields(rule, path, setRuleFields);
      if (typeof factId !== 'string' || !factIds.has(factId)) throw new TypeError(`${path}.factId 未指向已有事实`);
      if (typeof value !== 'boolean') throw new TypeError(`${path}.value 必须是布尔值`);
      const written = writes.get(itemId) ?? new Set<string>();
      if (written.has(factId)) throw new TypeError(`${path} 同一选项不能重复写入同一事实`);
      written.add(factId);
      writes.set(itemId, written);
      rules.push({ id, itemId, kind, factId, value });
    } else {
      if (mode !== 'require' && mode !== 'exclude') throw new TypeError(`${path}.mode 必须是 require 或 exclude`);
      if (kind === 'fact') {
        requireFields(rule, path, factRuleFields);
        if (typeof factId !== 'string' || !factIds.has(factId)) throw new TypeError(`${path}.factId 未指向已有事实`);
        rules.push({ id, itemId, kind, factId, mode });
      } else {
        requireFields(rule, path, resultRuleFields);
        if (typeof sourceWheelId !== 'string' || typeof sourceItemId !== 'string' || owners.get(sourceItemId) !== sourceWheelId) {
          throw new TypeError(`${path}.sourceItemId 必须指向 sourceWheelId 盘内的选项`);
        }
        rules.push({ id, itemId, kind, sourceWheelId, sourceItemId, mode });
      }
    }
  }
  return rules;
}

export function parseProject(data: unknown): Project {
  const project = requireRecord(data, '工程');
  const { version } = project;
  if (version !== 1 && version !== 2) throw new TypeError('不支持的工程版本');
  requireFields(project, '工程', version === 1 ? projectFields : rulesProjectFields);

  const wheelIds = new Set<string>();
  const owners = new Map<string, string>();
  const wheels: Wheel[] = [];
  for (const entry of requireList(project.wheels, 'wheels')) {
    const path = `wheels[${wheels.length}]`;
    const wheel = requireRecord(entry, path, wheelFields);
    const id = requireId(wheel.id, wheelIds, path);
    wheelIds.add(id);
    const { title } = wheel;
    if (typeof title !== 'string') throw new TypeError(`${path}.title 必须是字符串`);

    const items: WheelItem[] = [];
    for (const entry of requireList(wheel.items, `${path}.items`)) {
      const itemPath = `${path}.items[${items.length}]`;
      const item = requireRecord(entry, itemPath, itemFields);
      const itemId = requireId(item.id, owners, itemPath);
      owners.set(itemId, id);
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
  if (version === 1) return { version, wheels };

  const factIds = new Set<string>();
  const facts: Fact[] = [];
  for (const entry of requireList(project.facts, 'facts')) {
    const path = `facts[${facts.length}]`;
    const fact = requireRecord(entry, path, factFields);
    const id = requireId(fact.id, factIds, path);
    factIds.add(id);
    if (typeof fact.name !== 'string') throw new TypeError(`${path}.name 必须是字符串`);
    facts.push({ id, name: fact.name });
  }
  return { version, wheels, facts, rules: parseRules(project.rules, owners, factIds) };
}
