// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import {
  advanceFlow, answerDraw, createRun, drawNext, flowProblem, parseProject, previewWheel, startDraw, startFlow, wheelNeedsTarget,
  type FlowCursor, type FlowStep, type Project, type RunState,
} from '../src/core';

function story(): Extract<Project, { version: 3 }> {
  return {
    version: 3,
    entities: [{ id: 'a', name: '值班员' }, { id: 'b', name: '值班员' }],
    facts: [
      { id: 'flag', name: '持有信号旗', scope: 'target' },
      { id: 'lamp', name: '持有油灯', scope: 'target' },
      { id: 'ready', name: '已开库' },
    ],
    wheels: [
      { id: 'tools', title: '工具', items: [{ id: 'takeFlag', text: '信号旗' }, { id: 'takeLamp', text: '油灯' }] },
      { id: 'reply', title: '回应远船', items: [{ id: 'wave', text: '挥旗' }, { id: 'wait', text: '等待' }] },
      { id: 'log', title: '值班记录', items: [{ id: 'lit', text: '点灯' }] },
    ],
    rules: [
      { id: 'getFlag', kind: 'set', itemId: 'takeFlag', factId: 'flag', value: true },
      { id: 'open', kind: 'set', itemId: 'takeFlag', factId: 'ready', value: true },
      { id: 'getLamp', kind: 'set', itemId: 'takeLamp', factId: 'lamp', value: true },
      { id: 'checkFlag', kind: 'fact', itemId: 'wave', factId: 'flag', mode: 'require' },
      { id: 'noFlag', kind: 'fact', itemId: 'wait', factId: 'flag', mode: 'exclude' },
      { id: 'checkOpen', kind: 'fact', itemId: 'lit', factId: 'ready', mode: 'require' },
      { id: 'lastTool', kind: 'result', itemId: 'lit', sourceWheelId: 'tools', sourceItemId: 'takeLamp', mode: 'require' },
    ],
    flows: [
      { id: 'night', name: '夜班', steps: [
        { id: 'ask', kind: 'call', flowId: 'relay', targetId: 'b' },
        { id: 'replyA', kind: 'wheel', wheelId: 'reply' },
        { id: 'record', kind: 'wheel', wheelId: 'log' },
      ] },
      { id: 'relay', name: '交班', steps: [
        { id: 'pick', kind: 'call', flowId: 'equip' },
        { id: 'replyB', kind: 'wheel', wheelId: 'reply' },
      ] },
      { id: 'equip', name: '挑选工具', steps: [{ id: 'choose', kind: 'wheel', wheelId: 'tools' }] },
    ],
  };
}

function enter(project: Project, cursor: FlowCursor, run: RunState) {
  const wheel = project.wheels.find(entry => entry.id === cursor.wheelId)!;
  const step = cursor.flows.get(cursor.flowId)!.steps[cursor.stepIndex];
  if (step.kind !== 'wheel') throw new Error('未进入转盘');
  return startDraw(project, wheel, run, cursor.targetId, step.choose);
}

function draw(project: Project, cursor: FlowCursor, run: RunState, point: number) {
  const outcome = drawNext(enter(project, cursor, run), () => point);
  expect(outcome.draw.status).toBe('done');
  return { item: outcome.item, run: outcome.draw.run, next: advanceFlow(cursor) };
}

describe('流程调用与目标事实', () => {
  it('自由主持交还后同一局启动夜班：嵌套调用继承新目标，逐层返回各自下一步和原目标', () => {
    const project = story();
    const original = structuredClone(project);
    const start = createRun();
    const first = draw(project, startFlow(project, 'equip', 'a'), start, 0);
    expect(first.next).toBeNull();
    expect(first.run.entityFacts).toEqual(new Map([['a', new Set(['flag'])]]));
    expect(first.run.facts).toEqual(new Set(['ready']));

    const nested = startFlow(project, 'night', 'a');
    expect(nested).toMatchObject({ flowId: 'equip', wheelId: 'tools', targetId: 'b' });
    const second = draw(project, nested, first.run, 0.5);
    expect(second.run.entityFacts).toEqual(new Map([['a', new Set(['flag'])], ['b', new Set(['lamp'])]]));
    expect(second.run.facts).toEqual(new Set(['ready']));
    expect(second.next).toMatchObject({ flowId: 'relay', stepIndex: 1, targetId: 'b' });
    const relay = draw(project, second.next!, second.run, 0);
    expect(relay.item.id).toBe('wait');
    expect(relay.next).toMatchObject({ flowId: 'night', stepIndex: 1, targetId: 'a' });
    const answer = draw(project, relay.next!, relay.run, 0.99);
    expect(answer.item.id).toBe('wave');
    // 甲能读取乙最近一次抽取的油灯和本局开库事实，但自己并不持有油灯。
    const end = draw(project, answer.next!, answer.run, 0);
    expect(end.item.id).toBe('lit');
    expect(end.next).toBeNull();
    expect(end.run.results).toEqual(new Map([['tools', 'takeLamp'], ['reply', 'wave'], ['log', 'lit']]));
    expect(end.run.entityFacts).toEqual(second.run.entityFacts);
    expect(first.run.entityFacts).toEqual(new Map([['a', new Set(['flag'])]]));
    expect(start).toEqual(createRun());
    expect(project).toStrictEqual(original);
  });

  it('只用工程和固定输入无界面逐步推进，与主持人按相同次序单盘判定一致', () => {
    const project = parseProject(JSON.parse(JSON.stringify(story())));
    const [tools, reply, log] = project.wheels;
    let hosted = createRun();
    let headless = createRun();
    for (const [flowId, draws] of [
      ['equip', [[tools, 'a', 0.1]]],
      ['night', [[tools, 'b', 0.8], [reply, 'b', 0.2], [reply, 'a', 0.7], [log, 'a', 0]]],
    ] as const) {
      let cursor: FlowCursor | null = startFlow(project, flowId, 'a');
      for (const [wheel, target, point] of draws) {
        const direct = drawNext(startDraw(project, wheel, hosted, target), () => point);
        const result = draw(project, cursor!, headless, point);
        expect(result.item).toEqual(direct.item);
        expect(result.run).toEqual(direct.draw.run);
        cursor = result.next;
        hosted = direct.draw.run;
        headless = result.run;
      }
      expect(cursor).toBeNull();
    }
  });

  it('同一盘在子流程二选一，选中项只结算给子流程目标，返回后仍按调用处单抽', () => {
    const project = story();
    project.flows[2].steps = [{ id: 'choose', kind: 'wheel', wheelId: 'tools', choose: 2 }];
    project.flows[0].steps = [
      { id: 'invite', kind: 'call', flowId: 'equip', targetId: 'b' },
      { id: 'self', kind: 'wheel', wheelId: 'tools' },
    ];
    const opened = parseProject(JSON.parse(JSON.stringify(project)));
    const child = startFlow(opened, 'night', 'a');
    const first = drawNext(enter(opened, child, createRun()), () => 0);
    const second = drawNext(first.draw, () => 0);
    expect(second.draw.status).toBe('waiting');
    expect(second.draw.run).toEqual(createRun());
    const answer = answerDraw(second.draw, 'takeLamp');
    expect(answer.status).toBe('done');
    expect(answer.run.entityFacts).toEqual(new Map([['b', new Set(['lamp'])]]));
    expect(answer.run.facts.size).toBe(0);
    const parent = advanceFlow(child)!;
    expect(parent).toMatchObject({ flowId: 'night', stepIndex: 1, targetId: 'a' });
    const last = draw(opened, parent, answer.run, 0);
    expect(last.run.entityFacts).toEqual(new Map([['a', new Set(['flag'])], ['b', new Set(['lamp'])]]));
    expect(last.next).toBeNull();
  });

  it('同一流程连续两次调用后撤销甲的持有事实，不撤销乙的同名事实和本局事实', () => {
    const project = story();
    project.flows.push({ id: 'both', name: '分发', steps: [
      { id: 'first', kind: 'call', flowId: 'equip', targetId: 'a' },
      { id: 'second', kind: 'call', flowId: 'equip', targetId: 'b' },
    ] });
    project.rules.push({ id: 'return', kind: 'set', itemId: 'wave', factId: 'flag', value: false });
    const first = draw(project, startFlow(project, 'both'), createRun(), 0);
    const both = draw(project, first.next!, first.run, 0);
    expect(both.next).toBeNull();
    const reply = project.wheels[1];
    const after = drawNext(startDraw(project, reply, both.run, 'a'), () => 0).draw.run;
    expect(after.entityFacts.get('a')?.has('flag')).toBeFalsy();
    expect(after.entityFacts.get('b')).toEqual(new Set(['flag']));
    expect(after.facts).toEqual(new Set(['ready']));
    expect(both.run.entityFacts.get('a')).toEqual(new Set(['flag']));
  });

  it('无目标时要求、排除和写入均不放行；仍可独立抽取不涉及目标的选项', () => {
    const project = story();
    const [tools, reply, log] = project.wheels;
    const run = createRun();
    expect(wheelNeedsTarget(project, tools)).toBe(true);
    expect(wheelNeedsTarget(project, reply)).toBe(true);
    expect(wheelNeedsTarget(project, log)).toBe(false);
    const missing = previewWheel(project, reply, run);
    expect(missing.items).toEqual([]);
    expect(missing.excluded.get('wait')).toContain('指定目标');
    expect(missing.excluded.get('wave')).toContain('指定目标');
    tools.items.push({ id: 'skip', text: '不领取' });
    const safe = startDraw(project, tools, run);
    expect(safe.preview.excluded.get('takeFlag')).toContain('指定目标');
    const result = drawNext(safe, () => 0);
    expect(result.item.id).toBe('skip');
    expect(result.draw.run.facts.size).toBe(0);
    expect(result.draw.run.entityFacts.size).toBe(0);
    const bound = startDraw(project, tools, run, 'a');
    expect(drawNext(bound, () => 0).draw.run.entityFacts).toEqual(new Map([['a', new Set(['flag'])]]));
    expect(() => startDraw(project, tools, run, 'missing')).toThrow(/目标/);
  });
});

describe('流程工程与发起前检查', () => {
  it('向后引用、名称相同及重排不影响调用；打开工程不共享输入的可写定义', () => {
    const project = story();
    const copy = parseProject(project);
    expect(copy).toStrictEqual(project);
    if (copy.version !== 3) throw new Error('未保留流程工程');
    copy.flows.reverse();
    copy.entities.reverse();
    copy.entities[0].name = '新名字';
    copy.flows[0].steps[0].id = 'renamed';
    expect(startFlow(copy, 'night', 'a')).toMatchObject({ flowId: 'equip', targetId: 'b' });
    expect(project).toStrictEqual(story());
  });

  it.each([
    { step: { kind: 'call', flowId: 'absent' }, field: 'flowId' },
    { step: { kind: 'call', flowId: 'equip', targetId: 'absent' }, field: 'targetId' },
    { step: { kind: 'wheel', wheelId: 'absent' }, field: 'wheelId' },
    { step: { kind: 'wheel', wheelId: 'tools', targetId: 'a' }, field: 'targetId' },
    { step: { kind: 'call', flowId: 'equip', choose: 2 }, field: 'choose' },
    ...[1, 0, -1, 2.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null, undefined, '3'].map(choose => ({
      step: { kind: 'wheel', wheelId: 'tools', choose }, field: 'choose',
    })),
    { step: { kind: 'call', flowId: 'equip', targetId: null }, field: 'targetId' },
    { step: { kind: 'unknown' }, field: 'kind' },
  ])('打开时在调用处指出失效引用或无效字段 $step', ({ step, field }) => {
    const project = story();
    const flows = [...project.flows, { id: 'bad', name: '', steps: [{ id: 'badStep', ...step }] }];
    expect(() => parseProject({ ...project, flows })).toThrow(new RegExp(`flows\\[3\\]\\.steps\\[0\\].*${field}`));
  });

  it('拒绝重复标识、未知事实范围和编辑布局字段', () => {
    const project = story();
    expect(() => parseProject({ ...project, facts: [{ id: 'flag', name: '', scope: 'global' }] })).toThrow(/scope/);
    expect(() => parseProject({ ...project, layout: {} })).toThrow(/layout/);
    expect(() => parseProject({ ...project, entities: [...project.entities, project.entities[0]] })).toThrow(/entities\[2\].id/);
    expect(() => parseProject({ ...project, flows: [...project.flows, project.flows[1]] })).toThrow(/flows\[3\].id/);
    project.flows[0].steps.push(project.flows[0].steps[0]);
    expect(() => parseProject(project)).toThrow(/flows\[0\].steps\[3\].id/);
  });

  it.each<{ steps: FlowStep[]; message: RegExp }>([
    { steps: [], message: /夜班.*交班.*步骤/ },
    { steps: [{ id: 'blank', kind: 'wheel', wheelId: '' }], message: /夜班.*交班.*第 1 步.*指定转盘/ },
    { steps: [{ id: 'blank', kind: 'call', flowId: '' }], message: /交班.*第 1 步.*指定子流程/ },
    { steps: [{ id: 'blank', kind: 'call', flowId: 'equip', targetId: '' }], message: /交班.*第 1 步.*指定目标/ },
    { steps: [{ id: 'loop', kind: 'call', flowId: 'night', targetId: 'a' }], message: /交班.*第 1 步.*循环.*夜班/ },
  ])('允许保存未完成或循环调用的草稿，只拦截可达入口 $steps', ({ steps, message }) => {
    const project = story();
    project.flows[1].steps = steps;
    const draft = parseProject(project);
    expect(flowProblem(draft, 'equip', 'a')).toBeUndefined();
    expect(flowProblem(draft, 'night', 'a')).toMatch(message);
    expect(() => startFlow(draft, 'night', 'a')).toThrow(message);
  });

  it('较早的有目标调用通过后仍能定位后续缺参的调用；坏入口和失效对象也不能执行', () => {
    const project = story();
    project.flows[0].steps[1] = { id: 'second', kind: 'call', flowId: 'equip' };
    expect(flowProblem(project, 'night')).toMatch(/夜班.*第 2 步.*挑选工具.*指定目标/);
    expect(flowProblem(project, 'night', 'a')).toBeUndefined();
    expect(() => startFlow(project, 'missing')).toThrow(/找不到流程/);
    expect(() => startFlow(project, 'equip', 'absent')).toThrow(/找不到目标/);
    project.entities.pop();
    expect(flowProblem(project, 'night', 'a')).toMatch(/夜班.*第 1 步.*找不到目标/);
  });

  it('大量重复的嵌套调用只推进到请求的那次判定，返回帧可独立继续', () => {
    const project = story();
    let child = 'equip';
    for (let i = 0; i < 40; i++) {
      const id = `parent${i}`;
      project.flows.push({ id, name: id, steps: [
        { id: 'left', kind: 'call', flowId: child }, { id: 'right', kind: 'call', flowId: child },
      ] });
      child = id;
    }
    const first = startFlow(project, child, 'b');
    const result = draw(project, first, createRun(), 0);
    expect(result.item.id).toBe('takeFlag');
    expect(draw(project, result.next!, result.run, 0.5).run.entityFacts.get('b')).toEqual(new Set(['flag', 'lamp']));
  });
});
