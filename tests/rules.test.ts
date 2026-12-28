// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import {
  analyze, createRun, drawNext, parseProject, previewWheel, startDraw,
  type Project, type RunState, type Wheel,
} from '../src/core';

function story() {
  const weather: Wheel = { id: 'sea', title: '海况', items: [
    { id: 'clear', text: '晴朗', weight: 3 }, { id: 'mist', text: '起雾' },
  ] };
  const tools: Wheel = { id: 'tools', title: '工具', items: [
    { id: 'scope', text: '望远镜' }, { id: 'lamp', text: '油灯' },
    { id: 'rope', text: '绳索', weight: 0 }, { id: 'flag', text: '信号旗' }, { id: 'horn', text: '雾笛' },
  ] };
  const reply: Wheel = { id: 'reply', title: '回应远船', items: [
    { id: 'signal', text: '挥旗' }, { id: 'wait', text: '等待' }, { id: 'warn', text: '发出雾警' },
  ] };
  const drinks: Wheel = { id: 'drinks', title: '喝什么', items: [{ id: 'tea', text: '茶' }] };
  const project: Extract<Project, { version: 2 }> = {
    version: 2, wheels: [weather, tools, reply, drinks],
    facts: [{ id: 'hasFlag', name: '持有信号旗' }, { id: 'hasLamp', name: '持有油灯' }],
    rules: [
      { id: 'hide', kind: 'result', itemId: 'scope', sourceWheelId: 'sea', sourceItemId: 'mist', mode: 'exclude' },
      { id: 'fog', kind: 'result', itemId: 'horn', sourceWheelId: 'sea', sourceItemId: 'mist', mode: 'require' },
      { id: 'takeFlag', kind: 'set', itemId: 'flag', factId: 'hasFlag', value: true },
      { id: 'takeLamp', kind: 'set', itemId: 'lamp', factId: 'hasLamp', value: true },
      { id: 'wave', kind: 'fact', itemId: 'signal', factId: 'hasFlag', mode: 'require' },
      { id: 'noFlag', kind: 'fact', itemId: 'wait', factId: 'hasFlag', mode: 'exclude' },
      { id: 'fogWarning', kind: 'result', itemId: 'warn', sourceWheelId: 'sea', sourceItemId: 'mist', mode: 'require' },
      { id: 'flagWarning', kind: 'fact', itemId: 'warn', factId: 'hasFlag', mode: 'require' },
      { id: 'giveBack', kind: 'set', itemId: 'signal', factId: 'hasFlag', value: false },
    ],
  };
  function draw(wheel: Wheel, run: RunState, point: number) {
    return drawNext(startDraw(project, wheel, run), () => point).draw.run;
  }
  return { project, weather, tools, reply, drinks, draw };
}

describe('自由主持中的资格与结算', () => {
  it('未判定不触发命中排除；起雾后只从预览抽取，插盘不影响海况，再晴恢复资格', () => {
    const { project, weather, tools, drinks, draw } = story();
    const original = structuredClone(project);
    const start = createRun();
    const pending = previewWheel(project, tools, start);
    expect(pending.items.map(item => item.id)).toEqual(['scope', 'lamp', 'rope', 'flag']);
    expect(pending.excluded.get('horn')).toMatch(/海况.*尚未判定.*起雾/);
    const fog = draw(weather, start, 0.75);
    const pendingTools = startDraw(project, tools, fog);
    const preview = pendingTools.preview;
    expect(preview.items.map(item => item.id)).toEqual(['lamp', 'rope', 'flag', 'horn']);
    expect(preview.excluded.get('scope')).toMatch(/海况.*已抽中.*起雾/);
    expect(analyze(preview.items)).toEqual({ ok: true, probabilities: [1 / 3, 0, 1 / 3, 1 / 3] });
    const lamp = drawNext(pendingTools, () => 0);
    expect(lamp.item.id).toBe('lamp');
    expect(lamp.draw.run.facts).toEqual(new Set(['hasLamp']));
    const tea = draw(drinks, lamp.draw.run, 0);
    expect(previewWheel(project, tools, tea)).toEqual(preview);
    const clear = draw(weather, tea, 0);
    const again = previewWheel(project, tools, clear);
    expect(again.items).toEqual(pending.items);
    expect(again.excluded.get('horn')).toMatch(/海况.*未抽中.*起雾/);
    expect(clear.results).toEqual(new Map([['sea', 'clear'], ['tools', 'lamp'], ['drinks', 'tea']]));
    expect(clear.facts).toEqual(lamp.draw.run.facts);
    expect(fog).toEqual({ results: new Map([['sea', 'mist']]), facts: new Set(), entityFacts: new Map() });
    expect(start).toEqual(createRun());
    expect(project).toStrictEqual(original);
  });

  it('几项条件须同时满足，重新抽工具不收回先前所得，只有明确的结算才取消事实', () => {
    const { project, weather, tools, reply, draw } = story();
    const start = createRun();
    expect(previewWheel(project, reply, start).excluded.get('warn')).toMatch(/尚未判定.*持有信号旗/);
    const flag = draw(tools, start, 0.9);
    expect(previewWheel(project, reply, flag).items.map(item => item.id)).toEqual(['signal']);
    const fog = draw(weather, flag, 0.75);
    const both = draw(tools, fog, 0);
    expect(both.facts).toEqual(new Set(['hasFlag', 'hasLamp']));
    const preview = previewWheel(project, reply, both);
    expect(preview.items.map(item => item.id)).toEqual(['signal', 'warn']);
    expect(preview.excluded.get('wait')).toMatch(/持有信号旗.*已成立/);
    const after = draw(reply, both, 0);
    expect(after.facts).toEqual(new Set(['hasLamp']));
    expect(both.facts.has('hasFlag')).toBe(true);
    expect(previewWheel(project, reply, after).items.map(item => item.id)).toEqual(['wait']);
    expect(previewWheel(project, reply, createRun()).items.map(item => item.id)).toEqual(['wait']);
  });

  it('挥旗改成举灯：改名不改变资格，改前置后两局的资格反转', () => {
    const { project, weather, tools, reply, draw } = story();
    const fog = draw(weather, createRun(), 0.75);
    const lamp = draw(tools, fog, 0);
    const flag = draw(tools, fog, 0.5);
    const eligible = (run: RunState) => previewWheel(project, reply, run).items.some(item => item.id === 'signal');
    reply.items[0].text = '举灯';
    expect([eligible(flag), eligible(lamp)]).toEqual([true, false]);
    const rule = project.rules.find(rule => rule.id === 'wave');
    if (rule?.kind !== 'fact') throw new Error('缺少挥旗条件');
    rule.factId = 'hasLamp';
    expect([eligible(flag), eligible(lamp)]).toEqual([false, true]);
    expect(previewWheel(project, reply, flag).excluded.get('signal')).toContain('持有油灯');
  });

  it('同名盘、同名选项和同名事实按标识匹配，原因按当前名称与位置区分', () => {
    const { project, weather, tools, drinks, reply, draw } = story();
    const clear = draw(weather, createRun(), 0);
    weather.title = drinks.title = '今晚';
    weather.items[0].text = weather.items[1].text = '风平浪静';
    project.facts[0].name = project.facts[1].name = '装备';
    project.wheels.reverse();
    const tea = draw(drinks, clear, 0);
    expect(previewWheel(project, tools, tea).excluded.get('horn')).toMatch(/第 4 盘.*今晚.*第 2 项.*风平浪静/);
    const fog = draw(weather, tea, 0.75);
    expect(previewWheel(project, tools, fog).excluded.has('scope')).toBe(true);
    const lamp = draw(tools, fog, 0);
    expect(previewWheel(project, reply, lamp).excluded.get('signal')).toMatch(/第 1 条.*装备/);
  });

  it.each([
    { reason: 'empty', items: [] },
    { reason: 'zero', items: [{ id: 'off', text: '不抽', weight: 0 }] },
    { reason: 'invalid', items: [{ id: 'tiny', text: '极小', weight: Number.MIN_VALUE }, { id: 'other', text: '普通' }] },
  ])('过滤后 $reason 不得回退到原盘或结算', ({ reason, items }) => {
    const { project, reply } = story();
    reply.items = [reply.items[0], ...items];
    project.rules = project.rules.filter(rule => rule.itemId === 'signal');
    project.rules.push({ id: 'grant', itemId: 'signal', kind: 'set', factId: 'hasLamp', value: true });
    const run = createRun();
    const pending = startDraw(project, reply, run);
    expect(analyze(pending.preview.items)).toEqual({ ok: false, reason });
    expect(pending.status).toBe('blocked');
    expect(() => drawNext(pending, () => 0)).toThrow(RangeError);
    expect(run).toEqual(createRun());
  });
});

describe('规则工程解析', () => {
  it('往返保留三种规则并独立于原始数据，旧盘库无需添加规则也可判定', () => {
    const { project, weather } = story();
    const opened = parseProject(JSON.parse(JSON.stringify(project)));
    expect(opened).toStrictEqual(project);
    const copy = parseProject(project);
    if (copy.version !== 2) throw new Error('未保留工程版本');
    copy.facts[0].name = '改名';
    copy.rules[0].itemId = 'lamp';
    expect(project).toStrictEqual(opened);
    const legacy = parseProject({ version: 1, wheels: [weather] });
    const run = createRun();
    const direct = drawNext(startDraw(legacy, legacy.wheels[0], run), () => 0.75);
    expect(direct.item.id).toBe('mist');
    expect(direct.draw.run.results.get('sea')).toBe('mist');
  });

  const { project } = story();
  const [result, , set, , fact] = project.rules;
  it.each([
    { version: 1 }, { version: 3 }, { facts: undefined }, { rules: {} }, { run: {} },
    { entities: [] }, { flows: [] }, { facts: [{ id: 'x', name: '旗', scope: 'target' }], rules: [] },
    { facts: [project.facts[0], project.facts[0]] }, { facts: [{ id: ' ', name: '旗' }], rules: [] },
    { facts: [{ id: 'x', name: 1 }], rules: [] }, { facts: [{ id: 'x', name: '旗', value: true }], rules: [] },
    { rules: [result, result] }, { rules: [{ ...fact, id: '' }] }, { rules: [{ ...result, kind: 'unknown' }] },
    { rules: [{ ...result, itemId: 'missing' }] }, { rules: [{ ...result, sourceWheelId: 'missing' }] },
    { rules: [{ ...result, sourceItemId: 'missing' }] }, { rules: [{ ...result, sourceWheelId: 'drinks' }] },
    { rules: [{ ...fact, factId: 'missing' }] }, { rules: [{ ...set, factId: 'missing' }] },
    { rules: [{ ...set, value: 1 }] }, { rules: [{ ...result, mode: 'maybe' }] },
    { rules: [{ ...fact, mode: undefined }] }, { rules: [{ ...fact, value: true }] },
    { rules: [{ ...set, mode: 'exclude' }] }, { rules: [{ ...result, factId: 'hasFlag' }] },
    { rules: [{ id: 'retry', kind: 'redraw', itemId: 'lamp', factId: 'hasLamp', when: true, remove: true }] },
  ])('拒绝错误字段或失效引用 %j', (changes) => {
    expect(() => parseProject({ ...project, ...changes })).toThrow(TypeError);
  });

  it.each([true, false])('同一选项重复写入同一事实，即使第二次写入 %s 也拒绝', (value) => {
    const duplicate = { ...set, id: 'duplicate', value };
    expect(() => parseProject({ ...project, rules: [set, duplicate] })).toThrow(/重复写入/);
  });
});
