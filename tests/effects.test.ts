// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import {
  analyze, answerDraw, continueDraw, createRun, drawAside, drawNext, flowProblem, parseProject,
  previewWheel, startDraw, wheelNeedsTarget, type Draw, type Project, type Rule, type RunState, type Wheel,
} from '../src/core';

function regatta() {
  const wheel: Wheel = { id: 'leg', title: '航段', items: [
    { id: 'sail', text: '扬帆', weight: 2 }, { id: 'row', text: '划桨' }, { id: 'rest', text: '休整' },
  ] };
  const other: Wheel = { id: 'other', title: '题外', items: [{ id: 'tea', text: '喝茶' }] };
  const boost: Rule = { id: 'wind', kind: 'boost', itemId: 'sail', factId: 'wind', factor: 3 };
  const gain: Rule = { id: 'gain', kind: 'gain', itemId: 'sail', statId: 'speed', amount: 2 };
  const extra: Rule = { id: 'more', kind: 'extra', itemId: 'sail', count: 2 };
  const project: Extract<Project, { version: 3 }> = {
    version: 3, wheels: [wheel, other], entities: [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }],
    facts: [{ id: 'wind', name: '顺风' }, { id: 'crew', name: '齐心', scope: 'target' }],
    stats: [{ id: 'speed', name: '航速', scope: 'target' }, { id: 'food', name: '补给' }],
    flows: [{ id: 'race', name: '赛艇', steps: [{ id: 'go', kind: 'wheel', wheelId: 'leg' }] }],
    rules: [boost, gain, extra],
  };
  const run: RunState = { ...createRun(), facts: new Set(['wind']), entityFacts: new Map([['a', new Set(['crew'])]]) };
  return { project, wheel, other, run, boost, gain, extra };
}

function done(draw: Draw) {
  if (draw.status !== 'done') throw new Error(draw.problem ?? '未完成结算');
  return draw;
}

function only(): never {
  throw new Error('不应读取随机输入');
}

describe('资格、临时权重和消耗时机', () => {
  it('按首次入池的全部来源结算，未被抽中的正权项也消耗，各事实只扣一次', () => {
    const { project, wheel, other, run, boost } = regatta();
    project.rules = [boost, { ...boost, id: 'team', factId: 'crew', factor: 0.5 },
      { ...boost, id: 'row', itemId: 'row', factor: 2 }];
    const original = structuredClone(project);
    const preview = previewWheel(project, wheel, run, 'a');
    expect(preview.items.map(item => item.weight)).toEqual([3, 2, undefined]);
    expect(analyze(preview.items)).toEqual({ ok: true, probabilities: [3 / 6, 2 / 6, 1 / 6] });
    expect(preview.adjustments?.get('sail')).toMatch(/2 → 3.*顺风.*齐心/);
    expect(preview.adjustments?.get('row')).toMatch(/1 → 2.*顺风/);
    const tea = drawNext(startDraw(project, other, run, 'a'), only).draw;
    expect(tea.run.facts).toEqual(run.facts);
    expect(tea.run.entityFacts).toEqual(run.entityFacts);
    const result = done(drawNext(startDraw(project, wheel, tea.run, 'a'), () => 0.9).draw);
    expect(result.run.results.get('leg')).toBe('rest');
    expect(result.run.facts.size).toBe(0);
    expect(result.run.entityFacts.has('a')).toBe(false);
    expect(result.changes?.filter(line => line.includes('消耗'))).toHaveLength(2);
    expect(result.changes?.join('；')).toMatch(/消耗.*顺风.*扬帆.*划桨.*甲.*消耗.*齐心/);
    expect(previewWheel(project, wheel, result.run, 'a').items).toEqual(wheel.items);
    expect(run).toStrictEqual(regatta().run);
    expect(project).toStrictEqual(original);
  });

  it('先判资格，已排除、权重为零以及其他目标都不能消费修正', () => {
    const { project, wheel, run, boost } = regatta();
    project.rules = [boost, { ...boost, id: 'team', itemId: 'row', factId: 'crew' },
      { id: 'no', kind: 'fact', itemId: 'sail', factId: 'wind', mode: 'exclude' }];
    wheel.items[1].weight = 0;
    const start = startDraw(project, wheel, run, 'a');
    expect(start.preview.excluded.get('sail')).toContain('顺风');
    expect(start.preview.items.map(item => item.id)).toEqual(['row', 'rest']);
    expect(start.preview.adjustments).toBeUndefined();
    const rest = done(drawNext(start, only).draw);
    expect(rest.run.facts).toEqual(new Set(['wind']));
    expect(rest.run.entityFacts).toEqual(run.entityFacts);
    wheel.items[1].weight = 1;
    const other = done(drawNext(startDraw(project, wheel, rest.run, 'b'), () => 0).draw);
    expect(other.run.entityFacts).toEqual(run.entityFacts);
    expect(previewWheel(project, wheel, other.run, 'a').items[0].weight).toBe(3);
  });

  it.each(['boost', 'gain'])('仅 %s 涉及目标时，流程要目标，自由主持缺参只排除对应项', kind => {
    const { project, wheel, run, gain, boost } = regatta();
    project.rules = [kind === 'gain' ? gain : { ...boost, factId: 'crew' }];
    expect(wheelNeedsTarget(project, wheel)).toBe(true);
    expect(flowProblem(project, 'race')).toMatch(/赛艇.*航段.*指定目标/);
    expect(flowProblem(project, 'race', 'a')).toBeUndefined();
    const start = startDraw(project, wheel, run);
    expect(start.preview.excluded.get('sail')).toContain('指定目标');
    expect(drawNext(start, () => 0).item.id).toBe('row');
  });

  it.each([true, false])('作废时不发奖、不扣修正，直至本盘有效结算（移除：%s）', remove => {
    const { project, wheel, run } = regatta();
    project.rules.push({ id: 'void', kind: 'redraw', itemId: 'sail', factId: 'wind', when: true, remove });
    const first = drawNext(startDraw(project, wheel, run, 'a'), () => 0.7);
    expect(first.item.id).toBe('sail');
    expect(first.voidReason).toContain('作废');
    expect(first.draw.run).toEqual(run);
    const next = done(drawNext(first.draw, () => 0.8).draw);
    expect(next.run.facts.size).toBe(0);
    expect(next.run.entityStats).toBeUndefined();
    expect(next.extra).toBeUndefined();
    expect(next.changes?.join('')).toMatch(/消耗.*顺风/);
  });

  it('先扣除再按选中项显式恢复同一事实，下一盘仍可使用', () => {
    const { project, wheel, run, boost } = regatta();
    project.rules = [{ id: 'reset', kind: 'set', itemId: 'row', factId: 'wind', value: true }, boost];
    const result = done(drawNext(startDraw(project, wheel, run), () => 0.75).draw);
    expect(result.changes?.join('；')).toMatch(/消耗.*顺风.*确立.*顺风/);
    expect(previewWheel(project, wheel, result.run).items[0].weight).toBe(6);
  });

  it.each([[Number.MAX_VALUE, 2], [Number.MIN_VALUE, 0.1]])('正权重 %s × %s 超出范围时整盘停止', (weight, factor) => {
    const { project, wheel, run, boost } = regatta();
    wheel.items[0].weight = weight;
    project.rules = [{ ...boost, factor }];
    const start = startDraw(project, wheel, run);
    expect(start.status).toBe('blocked');
    expect(start.problem).toContain('权重');
    expect(start.run).toEqual(run);
  });
});

describe('成长与追加判定', () => {
  it('入选、等待、题外都不结算，回答才应用所选项，追加同目标两次单抽并重算候选', () => {
    const { project, wheel, run, gain } = regatta();
    project.rules.push({ ...gain, id: 'cost', statId: 'food', amount: -1 },
      { ...gain, id: 'row', itemId: 'row', amount: 1 },
      { id: 'lock', kind: 'fact', itemId: 'sail', factId: 'wind', mode: 'require' });
    const first = drawNext(startDraw(project, wheel, run, 'a', 2), () => 0.6);
    expect(first.item.id).toBe('sail');
    const waiting = drawNext(first.draw, () => 0).draw;
    expect(waiting.options.map(item => item.id)).toEqual(['sail', 'row']);
    expect(drawAside(waiting, wheel, () => 0.6).id).toBe('row');
    expect(waiting.run).toEqual(run);
    expect(() => continueDraw(waiting)).toThrow(RangeError);
    const row = done(answerDraw(waiting, 'row'));
    expect(row.extra).toBeUndefined();
    expect(row.run.entityStats?.get('a')?.get('speed')).toBe(1);
    expect(row.run.facts.size).toBe(0);
    const answer = done(answerDraw(waiting, 'sail'));
    expect(answer.run.facts.size).toBe(0);
    expect(answer.run.entityStats?.get('a')?.get('speed')).toBe(2);
    expect(answer.run.stats?.get('food')).toBe(-1);
    expect(answer.extra?.remaining).toBe(2);
    expect(answer.changes?.join('；')).toMatch(/消耗.*甲.*航速.*0 → 2.*追加.*2 次.*补给.*0 → -1/);
    const next = continueDraw(answer);
    expect(next.count).toBe(1);
    expect(next.preview.targetId).toBe('a');
    expect(next.preview.items.map(item => item.id)).toEqual(['row', 'rest']);
    const again = done(drawNext(next, () => 0).draw);
    expect(again.extra?.remaining).toBe(1);
    expect(again.changes).toHaveLength(1);
    expect(again.changes?.[0]).toMatch(/航速.*2 → 3/);
    const last = done(drawNext(continueDraw(again), () => 0.8).draw);
    expect(last.extra).toBeUndefined();
    expect(last.run.results.get('leg')).toBe('rest');
    expect(last.run.entityStats?.get('a')?.get('speed')).toBe(3);
    expect(last.run.stats?.get('food')).toBe(-1);
    expect(() => continueDraw(last)).toThrow(RangeError);
    expect(waiting.run).toStrictEqual(regatta().run);
  });

  it('同名属性按标识独立记账，同一目标连续增减，不丢失其他目标和本局的值', () => {
    const { project, wheel, other, run, gain } = regatta();
    project.stats![1].name = '航速';
    project.rules = [gain, { ...gain, id: 'loss', amount: -3 }, { ...gain, id: 'cost', statId: 'food' }];
    const a = done(drawNext(startDraw(project, wheel, run, 'a'), () => 0).draw);
    const b = done(drawNext(startDraw(project, wheel, a.run, 'b'), () => 0).draw);
    const again = done(drawNext(startDraw(project, wheel, b.run, 'a'), () => 0).draw);
    const after = done(drawNext(startDraw(project, other, again.run), only).draw);
    expect(after.run.stats).toEqual(new Map([['food', 6]]));
    expect(after.run.entityStats).toEqual(new Map([['a', new Map([['speed', -2]])], ['b', new Map([['speed', -1]])]]));
    expect(a.run.stats?.get('food')).toBe(2);
    expect(a.run.entityStats?.get('a')?.get('speed')).toBe(-1);
  });

  it.each([1, -1])('成长越过安全整数边界时，整次结算不落账（方向 %s）', sign => {
    const { project, wheel, run, gain } = regatta();
    project.rules.push({ id: 'clear', kind: 'set', itemId: 'sail', factId: 'crew', value: false },
      { ...gain, id: 'overflow', statId: 'food', amount: sign });
    const init = { ...run, stats: new Map([['food', sign * Number.MAX_SAFE_INTEGER]]), results: new Map([['leg', 'rest']]) };
    const before = structuredClone(init);
    const first = drawNext(startDraw(project, wheel, init, 'a', 2), () => 0);
    const waiting = drawNext(first.draw, () => 0).draw;
    for (const result of [answerDraw(waiting, 'sail'), drawNext(startDraw(project, wheel, init, 'a'), () => 0).draw]) {
      expect(result.status).toBe('blocked');
      expect(result.problem).toMatch(/规则.*补给.*安全整数/);
      expect(result.run).toStrictEqual(before);
    }
  });

  it('连续追加穿过作废移除仍受同一上限保护，超限指出首个越界来源，保留此前奖励', () => {
    const { project, wheel, run, gain, extra } = regatta();
    project.rules = [gain, { ...extra, count: 1 },
      { id: 'void', kind: 'redraw', itemId: 'row', factId: 'wind', when: true, remove: true }];
    let current = done(drawNext(startDraw(project, wheel, run, 'a'), () => 0).draw);
    for (let i = 0; i < 32; i++) {
      const retry = drawNext(continueDraw(current), () => 0.6);
      expect(retry.voidReason).toContain('移除');
      current = done(drawNext(retry.draw, () => 0).draw);
    }
    const stopped = continueDraw(current);
    expect(stopped.status).toBe('blocked');
    expect(stopped.problem).toMatch(/32.*停止追加.*扬帆.*第 2 条规则/);
    expect(stopped.run.entityStats?.get('a')?.get('speed')).toBe(66);
    expect(() => continueDraw(stopped)).toThrow(RangeError);
  });

  it('多条追加合计超出安全整数不会产生无法递减的待抽次数', () => {
    const { project, wheel, run, extra } = regatta();
    project.rules.push({ ...extra, id: 'huge', count: Number.MAX_SAFE_INTEGER });
    const result = drawNext(startDraw(project, wheel, run, 'a'), () => 0).draw;
    expect(result.problem).toMatch(/扬帆.*规则.*追加.*安全整数/);
    expect(result.run).toEqual(run);
  });
});

describe('版本 3 效果解析', () => {
  const { project, boost, gain, extra } = regatta();
  it('往返保留可选属性与三类规则，未声明属性的旧工程不补字段', () => {
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toStrictEqual(project);
    const { wheels, facts, flows, entities } = project;
    const legacy = { version: 3, wheels, facts, flows, entities, rules: [] };
    expect(parseProject(legacy)).toStrictEqual(legacy);
    expect(() => parseProject({ ...legacy, rules: [gain] })).toThrow(/statId/);
    for (const old of [{ version: 1, wheels }, { version: 2, wheels, facts: [facts[0]], rules: [] }]) {
      expect(() => parseProject({ ...old, stats: [] })).toThrow(/stats/);
    }
    for (const rule of [boost, gain, extra]) {
      expect(() => parseProject({ version: 2, wheels, facts: [facts[0]], rules: [rule] })).toThrow(/kind/);
    }
  });

  it.each([undefined, null, {}, [{ id: ' ', name: '' }], [{ id: 's', name: 1 }],
    [{ id: 's', name: '', scope: 'global' }], [{ id: 's', name: '', initial: 1 }],
    [{ id: 's', name: '' }, { id: 's', name: '另一个' }],
  ].map(stats => ({ stats })))('拒绝无效属性定义 $stats', ({ stats }) => {
    expect(() => parseProject({ ...project, stats })).toThrow(/stats/);
  });

  it.each([
    ...[0, 1.5, Number.MAX_SAFE_INTEGER + 1, undefined, Infinity, '1', null].flatMap(value => [
      { ...gain, amount: value }, { ...extra, count: value },
    ]),
    ...[0, 1, -1, NaN, Infinity, '2', null, undefined].map(factor => ({ ...boost, factor })),
    { ...extra, count: -1 }, { ...extra, itemId: 'missing' }, { ...boost, factId: 'missing' }, { ...gain, statId: 'wind' },
    { ...gain, factId: 'wind' }, { ...boost, amount: 2 }, { ...extra, factor: 2 },
  ])('规则错误定位到对应条目 %j', rule => {
    expect(() => parseProject({ ...project, rules: [rule] })).toThrow(/rules\[0\]/);
  });

  it('同一选项不能对同一事实重复设置倍率', () => {
    expect(() => parseProject({ ...project, rules: [boost, { ...boost, id: 'again', factor: 0.5 }] }))
      .toThrow(/rules\[1\].*重复.*倍率/);
  });
});
