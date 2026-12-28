// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import {
  answerDraw, createRun, drawNext, flowProblem, parseProject, startDraw, wheelNeedsTarget,
  type Project, type Rule, type Wheel,
} from '../src/core';

function tools() {
  const wheel: Wheel = { id: 'tools', title: '工具', items: [
    { id: 'rope', text: '绳索' }, { id: 'lamp', text: '油灯' },
    { id: 'flag', text: '信号旗' }, { id: 'kit', text: '药箱' },
  ] };
  const redraw: Rule = { id: 'duplicate', itemId: 'rope', kind: 'redraw', factId: 'rope', when: true, remove: true };
  const project: Extract<Project, { version: 3 }> = {
    version: 3, wheels: [wheel], entities: [],
    flows: [{ id: 'equip', name: '领取工具', steps: [{ id: 'pick', kind: 'wheel', wheelId: 'tools', choose: 3 }] }],
    facts: wheel.items.map(({ id, text }) => ({ id, name: `持有${text}` })),
    rules: [redraw, ...wheel.items.map(({ id }): Rule => ({
      id: `take-${id}`, kind: 'set', itemId: id, factId: id, value: id !== 'rope',
    }))],
  };
  const run = { ...createRun(), facts: new Set(['rope']), results: new Map([['tools', 'kit']]) };
  return { project, wheel, redraw, run };
}

function unexpectedPoint(): never {
  throw new Error('没有需要随机决定的落点');
}

describe('抽后作废、不放回和选择结算', () => {
  it('先揭晓绳索再移除，按药箱、油灯、信号旗的顺序供选择，只结算回答的一件', () => {
    const { project, run } = tools();
    const opened = parseProject(JSON.parse(JSON.stringify(project)));
    expect(opened).toStrictEqual(project);
    const wheel = opened.wheels[0];
    const points = [0.1, 0.8, 0.2];
    const next = () => points.shift() ?? unexpectedPoint();
    const first = startDraw(opened, wheel, run, undefined, 3);
    expect(first.preview.items.map(item => item.id)).toEqual(['rope', 'lamp', 'flag', 'kit']);
    expect(first.preview.redraw?.get('rope')).toMatchObject({ remove: true, reason: expect.stringMatching(/持有绳索.*作废/) });
    const rope = drawNext(first, next);
    expect(rope.item.id).toBe('rope');
    expect(rope.voidReason).toMatch(/持有绳索.*已成立.*移除/);
    expect(rope.draw.preview.excluded.get('rope')).toBe(rope.voidReason);
    expect(rope.draw.preview.items.map(item => item.id)).toEqual(['lamp', 'flag', 'kit']);
    expect(rope.draw.options).toEqual([]);
    const kit = drawNext(rope.draw, next);
    expect(kit.item.id).toBe('kit');
    expect(() => answerDraw(kit.draw, 'kit')).toThrow(/等待选择/);
    const lamp = drawNext(kit.draw, next);
    expect(lamp.item.id).toBe('lamp');
    expect(points).toEqual([]);
    const flag = drawNext(lamp.draw, next);
    expect(flag.item.id).toBe('flag');
    const waiting = flag.draw;
    expect(waiting.status).toBe('waiting');
    expect(waiting.options.map(item => item.id)).toEqual(['kit', 'lamp', 'flag']);
    for (const draw of [rope.draw, kit.draw, lamp.draw, waiting]) expect(draw.run).toEqual(run);
    expect(() => drawNext(waiting, unexpectedPoint)).toThrow(RangeError);
    expect(() => answerDraw(waiting, 'rope')).toThrow(/入选/);
    const answer = answerDraw(waiting, 'lamp');
    expect(answer.status).toBe('done');
    expect(answer.run.facts).toEqual(new Set(['rope', 'lamp']));
    expect(answer.run.results.get('tools')).toBe('lamp');
    expect(() => answerDraw(answer, 'flag')).toThrow(/等待选择/);
    expect(() => drawNext(answer, unexpectedPoint)).toThrow(RangeError);
    expect(waiting.run).toEqual(tools().run);
    expect(startDraw(opened, wheel, answer.run).preview.items).toEqual(project.wheels[0].items);
    expect(opened).toStrictEqual(project);
  });

  it('原池重抽保持不等权区间，重新命中仍可作废，普通抽取首次有效即结算', () => {
    const { project, wheel, redraw, run } = tools();
    redraw.remove = false;
    wheel.items[0].weight = 9;
    const first = drawNext(startDraw(project, wheel, run), () => 0.7);
    expect(first.item.id).toBe('rope');
    expect(first.voidReason).toMatch(/原池/);
    const again = drawNext(first.draw, () => 0.7);
    expect(again.item.id).toBe('rope');
    expect(again.draw.run).toEqual(run);
    const last = drawNext(again.draw, () => 0.75);
    expect(last.item.id).toBe('lamp');
    expect(last.voidReason).toBeUndefined();
    expect(last.draw.status).toBe('done');
    expect(last.draw.run.facts).toEqual(new Set(['rope', 'lamp']));
    expect(last.draw.run.results.get('tools')).toBe('lamp');
  });

  it('抽后条件只读取指定目标；未指定目标不等于目标尚未持有', () => {
    const { project, wheel, redraw, run } = tools();
    project.entities = [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }];
    project.facts[0].scope = 'target';
    project.rules = [redraw];
    redraw.when = false;
    const bound = { ...run, entityFacts: new Map([['a', new Set(['rope'])]]) };
    expect(wheelNeedsTarget(project, wheel)).toBe(true);
    expect(flowProblem(project, 'equip')).toMatch(/领取工具.*指定目标/);
    const missing = startDraw(project, wheel, bound);
    expect(missing.preview.excluded.get('rope')).toContain('指定目标');
    expect(missing.preview.redraw?.has('rope')).toBeFalsy();
    expect(drawNext(missing, () => 0).item.id).toBe('lamp');
    const a = drawNext(startDraw(project, wheel, bound, 'a'), () => 0);
    expect(a.draw.status).toBe('done');
    expect(a.draw.run.results.get('tools')).toBe('rope');
    const b = drawNext(startDraw(project, wheel, bound, 'b'), () => 0);
    expect(b.item.id).toBe('rope');
    expect(b.voidReason).toMatch(/持有绳索.*尚未成立/);
    expect(b.draw.run).toEqual(bound);
  });
});

describe('停在不能继续的判定，不替作品挑选结果', () => {
  it('区分无合法项、全零、正权数量不足，唯一正权项无需随机输入', () => {
    const { project, wheel, run } = tools();
    project.rules = wheel.items.map(({ id }) => ({ id, itemId: id, kind: 'fact', factId: 'rope', mode: 'exclude' }));
    const excluded = startDraw(project, wheel, run);
    expect(excluded.problem).toContain('没有合法选项');
    project.rules = [];
    for (const item of wheel.items) item.weight = 0;
    const zero = startDraw(project, wheel, run);
    expect(zero.problem).toMatch(/权重.*零/);
    wheel.items[1].weight = 1;
    const short = startDraw(project, wheel, run, undefined, 2);
    expect(short.problem).toMatch(/数量不足.*2.*1/);
    for (const draw of [excluded, zero, short]) {
      expect(draw.status).toBe('blocked');
      expect(() => drawNext(draw, unexpectedPoint)).toThrow(RangeError);
      expect(draw.run).toEqual(run);
    }
    const one = drawNext(startDraw(project, wheel, run), unexpectedPoint);
    expect(one.item.id).toBe('lamp');
    expect(one.draw.status).toBe('done');
  });

  it('入选后才抽到作废项，移除导致数量不足时不发放已入选的工具', () => {
    const { project, wheel, run } = tools();
    wheel.items[3].weight = 0;
    const lamp = drawNext(startDraw(project, wheel, run, undefined, 3), () => 0.4);
    const rope = drawNext(lamp.draw, () => 0);
    expect(rope.item.id).toBe('rope');
    expect(rope.voidReason).toContain('持有绳索');
    expect(rope.draw.status).toBe('blocked');
    expect(rope.draw.problem).toMatch(/数量不足.*2.*1/);
    expect(rope.draw.options.map(item => item.id)).toEqual(['lamp']);
    expect(() => answerDraw(rope.draw, 'lamp')).toThrow(RangeError);
    expect(rope.draw.run).toEqual(run);
  });

  it('唯一正权项必定作废时只揭晓一次，原池重抽中止并指出来源', () => {
    const { project, wheel, redraw, run } = tools();
    redraw.remove = false;
    for (const item of wheel.items.slice(1)) item.weight = 0;
    const result = drawNext(startDraw(project, wheel, run), unexpectedPoint);
    expect(result.item.id).toBe('rope');
    expect(result.draw.status).toBe('blocked');
    expect(result.draw.problem).toMatch(/停止重抽.*绳索.*规则.*持有绳索/);
    expect(result.draw.run).toEqual(run);
  });

  it('不同规则使所有正权选项都只能原池重抽时，保留首次揭晓但不再消耗输入', () => {
    const { project, wheel, redraw, run } = tools();
    project.rules = wheel.items.map(item => ({ ...redraw, id: `skip-${item.id}`, itemId: item.id, remove: false }));
    const result = drawNext(startDraw(project, wheel, run), () => 0.8);
    expect(result.item.id).toBe('kit');
    expect(result.draw.status).toBe('blocked');
    expect(result.draw.problem).toMatch(/停止重抽.*药箱.*持有绳索/);
    expect(result.draw.run).toEqual(run);
  });

  it('即使池内还有有效项，输入持续命中作废项也能中止并定位规则，不改成均匀抽取', () => {
    const { project, wheel, redraw, run } = tools();
    redraw.remove = false;
    wheel.items[0].weight = 99;
    let draw = startDraw(project, wheel, run);
    for (let i = 0; i < 1000 && draw.status === 'ready'; i++) draw = drawNext(draw, () => 0.9).draw;
    expect(draw.status).toBe('blocked');
    expect(draw.problem).toMatch(/停止重抽.*绳索.*规则.*持有绳索/);
    expect(draw.run).toEqual(run);
  });
});

describe('作废规则解析', () => {
  it.each([
    { itemId: 'missing' }, { factId: 'missing' }, { when: 'true' }, { when: undefined },
    { remove: 1 }, { remove: undefined }, { mode: 'require' },
  ])('作废规则的无效引用、非布尔值或额外字段在规则处报错 %j', fields => {
    const { project, redraw } = tools();
    expect(() => parseProject({ ...project, rules: [{ ...redraw, ...fields }] })).toThrow(/rules\[0\]/);
  });

  it('同一选项即使条件或移除方式不同，也不能声明第二条作废规则', () => {
    const { project, redraw } = tools();
    const other = { ...redraw, id: 'another', factId: 'lamp', when: false, remove: false };
    expect(() => parseProject({ ...project, rules: [redraw, other] })).toThrow(/rules\[1\].*重复.*作废/);
  });
});
