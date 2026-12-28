// SPDX-License-Identifier: MPL-2.0

export { advanceFlow, flowProblem, startFlow, wheelNeedsTarget, type FlowCursor } from './flow.ts';

export type WheelItem = { id: string; text: string; weight?: number };
export type Wheel = { id: string; title: string; items: WheelItem[] };
export type Fact = { id: string; name: string; scope?: 'target' };
export type Entity = { id: string; name: string };
export type FlowStep =
  | { id: string; kind: 'wheel'; wheelId: string; choose?: number }
  | { id: string; kind: 'call'; flowId: string; targetId?: string };
export type Flow = { id: string; name: string; steps: FlowStep[] };
export type Rule = { id: string; itemId: string } & (
  | { kind: 'result'; sourceWheelId: string; sourceItemId: string; mode: 'require' | 'exclude' }
  | { kind: 'fact'; factId: string; mode: 'require' | 'exclude' }
  | { kind: 'set'; factId: string; value: boolean }
  | { kind: 'redraw'; factId: string; when: boolean; remove: boolean }
);
export type Project =
  | { version: 1; wheels: Wheel[]; facts?: never; rules?: never; entities?: never; flows?: never }
  | { version: 2; wheels: Wheel[]; facts: Fact[]; rules: Rule[]; entities?: never; flows?: never }
  | { version: 3; wheels: Wheel[]; facts: Fact[]; rules: Rule[]; entities: Entity[]; flows: Flow[] };

export type RunState = {
  results: ReadonlyMap<string, string>;
  facts: ReadonlySet<string>;
  entityFacts: ReadonlyMap<string, ReadonlySet<string>>;
};
type Redraw = { reason: string; remove: boolean };
export type WheelPreview = {
  items: readonly WheelItem[];
  excluded: ReadonlyMap<string, string>;
  redraw?: ReadonlyMap<string, Redraw>;
  targetId?: string;
};

type Unavailable = { ok: false; reason: 'empty' | 'invalid' | 'zero' };
type Weights = { ok: true; total: number; scale: number; lastPositive: WheelItem; positive: number };

function isWeight(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function weightOf(item: WheelItem): number {
  return item.weight === undefined ? 1 : item.weight;
}

function summarize(items: readonly WheelItem[]): Weights | Unavailable {
  let total = 0;
  let positive = 0;
  let lastPositive: WheelItem | undefined;
  let smallest = Infinity;
  for (const item of items) {
    const weight = weightOf(item);
    if (!isWeight(weight)) return { ok: false, reason: 'invalid' };
    total += weight;
    if (weight > 0) {
      positive++;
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
  return { ok: true, total, scale, lastPositive, positive };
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
  const summary = summarize(items);
  if (!summary.ok) throw new RangeError(`转盘无法抽取：${summary.reason}`);
  return pickWeighted(items, point, summary);
}

function pickWeighted(items: readonly WheelItem[], point: number, summary: Weights): WheelItem {
  if (!Number.isFinite(point) || point < 0 || point >= 1) {
    throw new RangeError('抽取输入必须在 [0, 1) 内');
  }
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
  return { results: new Map(), facts: new Set(), entityFacts: new Map() };
}

function positions(entries: readonly { id: string }[]) {
  const index = new Map<string, number>();
  for (const [i, entry] of entries.entries()) index.set(entry.id, i);
  return index;
}

export function previewWheel(project: Project, wheel: Wheel, run: RunState, targetId?: string): WheelPreview {
  if (targetId !== undefined && !project.entities?.some(entity => entity.id === targetId)) {
    throw new RangeError(`找不到目标：${targetId}`);
  }
  const excluded = new Map<string, string>();
  const preview: WheelPreview = { items: wheel.items, excluded };
  if (targetId !== undefined) preview.targetId = targetId;
  if (project.version === 1 || !project.rules.length) return preview;

  const targets = new Set<string>();
  for (const item of wheel.items) targets.add(item.id);
  // 按需索引事实和来源盘；每个来源盘的选项至多索引一次。
  let wheels: Map<string, number> | undefined;
  let facts: Map<string, number> | undefined;
  const options = new Map<string, Map<string, number>>();
  let redraw: Map<string, Redraw> | undefined;
  for (let index = 0; index < project.rules.length; index++) {
    const rule = project.rules[index];
    if (!targets.has(rule.itemId)) continue;
    let reason: string;
    if (rule.kind !== 'result') {
      if (rule.kind === 'set' && (project.version !== 3 || targetId !== undefined)) continue;
      facts ??= positions(project.facts);
      const i = facts.get(rule.factId)!;
      const fact = project.facts[i];
      const scoped = fact.scope === 'target';
      let status: string;
      if (scoped && targetId === undefined) {
        // 未传目标不等于目标不持有：排除条件和结算同样不能放行。
        status = '需要指定目标';
      } else {
        if (rule.kind === 'set') continue;
        const present = scoped ? run.entityFacts.get(targetId!)?.has(fact.id) ?? false : run.facts.has(fact.id);
        status = present ? '已成立' : '尚未成立';
        if (rule.kind === 'redraw') {
          if (present === rule.when) {
            const action = rule.remove ? '本次移除后重抽' : '保留在原池重抽';
            const reason = `第 ${index + 1} 条规则：第 ${i + 1} 条事实「${fact.name.trim() || '未命名事实'}」${status}，作废并${action}`;
            redraw ??= new Map();
            redraw.set(rule.itemId, { reason, remove: rule.remove });
          }
          continue;
        }
        if (present === (rule.mode === 'require')) continue;
      }
      reason = `第 ${i + 1} 条事实「${fact.name.trim() || '未命名事实'}」${status}`;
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
  if (excluded.size) preview.items = wheel.items.filter((item) => !excluded.has(item.id));
  if (redraw) preview.redraw = redraw;
  return preview;
}

export type Draw = Readonly<{
  project: Project;
  wheel: Wheel;
  run: RunState;
  preview: WheelPreview;
  count: number;
  options: readonly WheelItem[];
}> & (
  | { readonly status: 'ready'; readonly weights: Weights; readonly retries: number; problem?: never }
  | { readonly status: 'waiting' | 'done'; problem?: never }
  | { readonly status: 'blocked'; readonly problem: string }
);

function validChoose(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 2;
}

export function startDraw(project: Project, wheel: Wheel, run: RunState, targetId?: string, choose?: number): Draw {
  if (choose !== undefined && (project.version !== 3 || !validChoose(choose))) {
    throw new RangeError('只有版本 3 的工程可以抽取多项供选择，数量须为不小于 2 的安全整数');
  }
  return prepare(project, wheel, run, previewWheel(project, wheel, run, targetId), choose ?? 1, []);
}

function prepare(
  project: Project, wheel: Wheel, run: RunState, preview: WheelPreview, count: number, options: readonly WheelItem[],
): Draw {
  const weights = summarize(preview.items);
  const needed = count - options.length;
  if (weights.ok && weights.positive >= needed) {
    return { project, wheel, run, preview, count, options, status: 'ready', weights, retries: 0 };
  }
  const problem = weights.ok ? `可抽取的选项数量不足：还需 ${needed} 项，只有 ${weights.positive} 项权重大于零`
    : weights.reason === 'empty' ? '没有合法选项，请检查转盘选项和资格条件'
    : weights.reason === 'zero' ? '合法选项的权重全为零，请调整权重'
    : '权重无效或比例超出可判定的精度，请调整权重';
  return { project, wheel, run, preview, count, options, status: 'blocked', problem };
}

function pickNext(items: readonly WheelItem[], weights: Weights, nextPoint: () => number): WheelItem {
  return weights.positive === 1 ? weights.lastPositive : pickWeighted(items, nextPoint(), weights);
}

// 题外插盘只读取基础权重；随机输入由调用处单独提供，不进入主线判定或结算。
export function drawAside(waiting: Draw, wheel: Wheel, nextPoint: () => number): WheelItem {
  if (waiting.status !== 'waiting') throw new RangeError('只有等待选择时才能插盘');
  const weights = summarize(wheel.items);
  if (!weights.ok) throw new RangeError(`题外转盘无法抽取：${weights.reason}`);
  return pickNext(wheel.items, weights, nextPoint);
}

// 移除或入选都严格缩小候选池。只有原池重抽可能无进展，单独限制连续次数。
const maxRetries = 32;

export function drawNext(draw: Draw, nextPoint: () => number): { item: WheelItem; draw: Draw; voidReason?: string } {
  if (draw.status !== 'ready') throw new RangeError(draw.problem ?? '当前判定不能继续抽取');
  const { project, wheel, run, preview, weights, count } = draw;
  const item = pickNext(preview.items, weights, nextPoint);
  const redraw = preview.redraw?.get(item.id);
  let options = draw.options;
  if (!redraw) {
    if (count === 1) return { item, draw: settle(draw, item) };
    options = [...options, item];
    if (options.length === count) return { item, draw: { ...draw, status: 'waiting', options } };
  } else if (!redraw.remove) {
    const retries = draw.retries + 1;
    // 抽到作废项后再检查死局，不因预知规则而跳过首次揭晓。
    const rules = preview.redraw!;
    const stuck = retries === 1 && rules.size >= weights.positive && preview.items.every(entry =>
      weightOf(entry) === 0 || rules.get(entry.id)?.remove === false);
    if (stuck || retries >= maxRetries) {
      const cause = stuck ? '所有可抽取的选项都必定作废且不移除' : `连续 ${retries} 次原池重抽均作废`;
      const problem = `${cause}，已停止重抽。选项「${item.text.trim() || '空白选项'}」的${redraw.reason}`;
      return { item, voidReason: redraw.reason, draw: { ...draw, status: 'blocked', problem } };
    }
    return { item, voidReason: redraw.reason, draw: { ...draw, retries } };
  }

  const remaining: WheelPreview = {
    ...preview, items: preview.items.filter(entry => entry.id !== item.id),
    excluded: new Map(preview.excluded).set(item.id, redraw?.reason ?? '本次已经入选'),
  };
  const next = prepare(project, wheel, run, remaining, count, options);
  return redraw ? { item, draw: next, voidReason: redraw.reason } : { item, draw: next };
}

export function answerDraw(draw: Draw, itemId: string): Draw {
  if (draw.status !== 'waiting') throw new RangeError('当前判定不在等待选择');
  const item = draw.options.find(option => option.id === itemId);
  if (!item) throw new RangeError('请选择本次入选的选项');
  return settle(draw, item);
}

function settle(draw: Draw, item: WheelItem): Draw {
  const { project, wheel, run, preview, count, options } = draw;
  const { targetId } = preview;
  const results = run.results.get(wheel.id) === item.id ? run.results : new Map(run.results).set(wheel.id, item.id);
  // 重新抽取只覆盖该盘的结果；事实只由命中选项的写入规则改变。
  let facts: Set<string> | undefined;
  let owned: Set<string> | undefined;
  if (project.rules) {
    let factIndex: Map<string, number> | undefined;
    for (const rule of project.rules) {
      if (rule.kind !== 'set' || rule.itemId !== item.id) continue;
      let changed: Set<string>;
      if (project.version === 3) factIndex ??= positions(project.facts);
      if (factIndex && project.facts[factIndex.get(rule.factId)!].scope === 'target') {
        if (targetId === undefined) throw new RangeError('结算此选项需要指定目标');
        const current = run.entityFacts.get(targetId);
        if ((current?.has(rule.factId) ?? false) === rule.value) continue;
        changed = owned ??= new Set(current);
      } else {
        if (run.facts.has(rule.factId) === rule.value) continue;
        changed = facts ??= new Set(run.facts);
      }
      if (rule.value) changed.add(rule.factId);
      else changed.delete(rule.factId);
    }
  }
  let entityFacts = run.entityFacts;
  if (owned) {
    const updated = new Map(entityFacts);
    if (owned.size) updated.set(targetId!, owned);
    else updated.delete(targetId!);
    entityFacts = updated;
  }
  return { project, wheel, preview, count, options, status: 'done', run: { results, facts: facts ?? run.facts, entityFacts } };
}

const projectFields = ['version', 'wheels'];
const rulesProjectFields = [...projectFields, 'facts', 'rules'];
const flowProjectFields = [...rulesProjectFields, 'entities', 'flows'];
const wheelFields = ['id', 'title', 'items'];
const itemFields = ['id', 'text', 'weight'];

const namedFields = ['id', 'name'];
const factFields = [...namedFields, 'scope'];
const flowFields = [...namedFields, 'steps'];
const wheelStepFields = ['id', 'kind', 'wheelId', 'choose'];
const callStepFields = ['id', 'kind', 'flowId', 'targetId'];
const resultRuleFields = ['id', 'itemId', 'kind', 'sourceWheelId', 'sourceItemId', 'mode'];
const factRuleFields = ['id', 'itemId', 'kind', 'factId', 'mode'];
const setRuleFields = ['id', 'itemId', 'kind', 'factId', 'value'];
const redrawRuleFields = ['id', 'itemId', 'kind', 'factId', 'when', 'remove'];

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

function parseRules(data: unknown, owners: ReadonlyMap<string, string>, factIds: ReadonlySet<string>, version: 2 | 3): Rule[] {
  const rules: Rule[] = [];
  const ruleIds = new Set<string>();
  const writes = new Map<string, Set<string>>();
  const redraws = new Set<string>();
  for (const entry of requireList(data, 'rules')) {
    const path = `rules[${rules.length}]`;
    const rule = requireRecord(entry, path);
    const id = requireId(rule.id, ruleIds, path);
    ruleIds.add(id);
    const { itemId, kind, factId, value, mode, sourceWheelId, sourceItemId } = rule;
    if (typeof itemId !== 'string' || !owners.has(itemId)) throw new TypeError(`${path}.itemId 未指向已有选项`);
    if (kind === 'redraw' && version === 3) {
      requireFields(rule, path, redrawRuleFields);
      if (typeof factId !== 'string' || !factIds.has(factId)) throw new TypeError(`${path}.factId 未指向已有事实`);
      const { when, remove } = rule;
      if (typeof when !== 'boolean') throw new TypeError(`${path}.when 必须是布尔值`);
      if (typeof remove !== 'boolean') throw new TypeError(`${path}.remove 必须是布尔值`);
      if (redraws.has(itemId)) throw new TypeError(`${path} 同一选项不能重复指定作废重抽规则`);
      redraws.add(itemId);
      rules.push({ id, itemId, kind, factId, when, remove });
    } else if (kind === 'set') {
      requireFields(rule, path, setRuleFields);
      if (typeof factId !== 'string' || !factIds.has(factId)) throw new TypeError(`${path}.factId 未指向已有事实`);
      if (typeof value !== 'boolean') throw new TypeError(`${path}.value 必须是布尔值`);
      const written = writes.get(itemId) ?? new Set<string>();
      if (written.has(factId)) throw new TypeError(`${path} 同一选项不能重复写入同一事实`);
      written.add(factId);
      writes.set(itemId, written);
      rules.push({ id, itemId, kind, factId, value });
    } else {
      if (kind !== 'result' && kind !== 'fact') throw new TypeError(`${path}.kind 不支持此规则类型`);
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

function requireName(name: unknown, path: string): string {
  if (typeof name !== 'string') throw new TypeError(`${path}.name 必须是字符串`);
  return name;
}

// 空串是作者尚未补完的引用，允许保存；非空标识必须能定位到定义。
function reference(id: unknown, ids: ReadonlySet<string>, path: string, kind: string) {
  if (typeof id !== 'string') throw new TypeError(`${path} 必须是字符串`);
  if (id !== '' && !ids.has(id)) throw new TypeError(`${path} 未指向已有${kind}：${id}`);
  return id;
}

function parseFlows(data: unknown, wheels: ReadonlySet<string>, entities: ReadonlySet<string>): Flow[] {
  const flowIds = new Set<string>();
  // 先收集所有流程标识，使调用不依赖定义的排列顺序。
  const definitions = Array.from(requireList(data, 'flows'), (entry, i) => {
    const path = `flows[${i}]`;
    const flow = requireRecord(entry, path, flowFields);
    const id = requireId(flow.id, flowIds, path);
    flowIds.add(id);
    return { id, name: requireName(flow.name, path), steps: requireList(flow.steps, `${path}.steps`) };
  });
  return definitions.map(({ id, name, steps }, i) => {
    const stepIds = new Set<string>();
    const parsed: FlowStep[] = [];
    for (const entry of steps) {
      const path = `flows[${i}].steps[${parsed.length}]`;
      const step = requireRecord(entry, path);
      const stepId = requireId(step.id, stepIds, path);
      stepIds.add(stepId);
      const kind = step.kind;
      if (kind === 'wheel') {
        requireFields(step, path, wheelStepFields);
        const wheelId = reference(step.wheelId, wheels, `${path}.wheelId`, '转盘');
        const draw: FlowStep = { id: stepId, kind, wheelId };
        if (Object.hasOwn(step, 'choose')) {
          if (!validChoose(step.choose)) throw new TypeError(`${path}.choose 必须是不小于 2 的安全整数`);
          draw.choose = step.choose;
        }
        parsed.push(draw);
      } else if (kind === 'call') {
        requireFields(step, path, callStepFields);
        const flowId = reference(step.flowId, flowIds, `${path}.flowId`, '流程');
        const call: FlowStep = { id: stepId, kind, flowId };
        if (Object.hasOwn(step, 'targetId')) {
          call.targetId = reference(step.targetId, entities, `${path}.targetId`, '目标');
        }
        parsed.push(call);
      } else {
        throw new TypeError(`${path}.kind 不支持此步骤类型`);
      }
    }
    return { id, name, steps: parsed };
  });
}

export function parseProject(data: unknown): Project {
  const project = requireRecord(data, '工程');
  const { version } = project;
  if (version !== 1 && version !== 2 && version !== 3) throw new TypeError('不支持的工程版本');
  requireFields(project, '工程', version === 1 ? projectFields : version === 2 ? rulesProjectFields : flowProjectFields);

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
    const fact = requireRecord(entry, path, version === 3 ? factFields : namedFields);
    const id = requireId(fact.id, factIds, path);
    factIds.add(id);
    const name = requireName(fact.name, path);
    if (Object.hasOwn(fact, 'scope')) {
      if (fact.scope !== 'target') throw new TypeError(`${path}.scope 必须是 target`);
      facts.push({ id, name, scope: fact.scope });
    } else {
      facts.push({ id, name });
    }
  }
  const rules = parseRules(project.rules, owners, factIds, version);
  if (version === 2) return { version, wheels, facts, rules };

  const entities: Entity[] = [];
  const entityIds = new Set<string>();
  for (const entry of requireList(project.entities, 'entities')) {
    const path = `entities[${entities.length}]`;
    const entity = requireRecord(entry, path, namedFields);
    const id = requireId(entity.id, entityIds, path);
    entityIds.add(id);
    entities.push({ id, name: requireName(entity.name, path) });
  }
  return { version, wheels, facts, rules, entities, flows: parseFlows(project.flows, wheelIds, entityIds) };
}
