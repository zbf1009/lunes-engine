// SPDX-License-Identifier: MPL-2.0

import { expect, it } from 'vitest';
import lighthouse from '../examples/lighthouse.json';
import {
  advanceFlow, answerDraw, createRun, drawAside, drawNext, parseProject, previewWheel, startDraw, startFlow,
} from '../src/core';
import { layoutWheel, startWheelSpin, wheelFrame } from '../src/app/wheelPerformance';

it('灯塔值夜：作废仍能揭晓，候选顺序与扣除的输入不受演出影响，仅确认的工具决定回应', () => {
  const project = parseProject(lighthouse);
  const [watch, weather, tools, reply] = project.wheels;
  const inputs = [0.75, 0.1, 0.8, 0.2];
  const next = () => inputs.shift()!;
  const start = startFlow(project, 'shift', 'keeper');
  const equipped = drawNext(startDraw(project, watch, createRun(), start.targetId), next);
  const sea = drawNext(startDraw(project, weather, equipped.draw.run, start.targetId), next);
  expect(sea.item.id).toBe('fog');
  const cursor = advanceFlow(advanceFlow(start)!)!;
  const step = cursor.flows.get(cursor.flowId)!.steps[cursor.stepIndex];
  if (step.kind !== 'wheel') throw new Error('未进入工具盘');
  let draw = startDraw(project, tools, sea.draw.run, cursor.targetId, step.choose);
  for (const id of ['rope', 'kit', 'lamp', 'flag']) {
    const layout = layoutWheel(tools.items, draw.preview);
    expect(layout.sectors.some(sector => sector.item.id === 'scope')).toBe(false);
    const spin = startWheelSpin(layout, 0, 0, () => {
      const result = drawNext(draw, next);
      expect(Boolean(result.voidReason)).toBe(id === 'rope');
      draw = result.draw;
      return result.item;
    }, false, 0.2)!;
    expect(wheelFrame(spin, 5000)).toMatchObject({ phase: 'settled', result: { item: { id } } });
    expect(draw.run).toEqual(sea.draw.run);
  }
  expect(inputs).toEqual([]);
  expect(draw.status).toBe('waiting');
  expect(draw.options.map(item => item.id)).toEqual(['kit', 'lamp', 'flag']);
  expect(advanceFlow(cursor)).toMatchObject({ flowId: 'shift', wheelId: reply.id, targetId: 'keeper' });
  for (const [id, fact, response] of [['flag', 'hasFlag', 'wave'], ['lamp', 'hasLamp', 'wait']]) {
    const { run } = answerDraw(draw, id);
    expect(run.entityFacts.get('keeper')).toEqual(new Set(['hasRope', fact]));
    expect(run.results.get('tools')).toBe(id);
    expect(previewWheel(project, reply, run, 'keeper').items.map(item => item.id)).toEqual([response]);
  }
});

it('插盘按基础权重独立揭晓，不读写主线的事实、随机位置、选择或返回步骤', () => {
  const project = parseProject({ ...lighthouse, rules: [...lighthouse.rules,
    { id: 'teaNeedsKit', kind: 'fact', itemId: 'tea', factId: 'hasKit', mode: 'require' },
    { id: 'teaGivesFlag', kind: 'set', itemId: 'tea', factId: 'hasFlag', value: true },
  ] });
  const [watch, weather, tools, reply, drink] = project.wheels;
  function play(insert: boolean) {
    const points = [0.75, 0.1, 0.8, 0.2, 0.4];
    const next = () => points.shift()!;
    const first = startFlow(project, 'shift', 'keeper');
    const cursor = advanceFlow(advanceFlow(first)!)!;
    const { targetId } = cursor;
    const equipped = drawNext(startDraw(project, watch, createRun(), targetId), next);
    const sea = drawNext(startDraw(project, weather, equipped.draw.run, targetId), next);
    let draw = startDraw(project, tools, sea.draw.run, targetId, 3);
    for (let i = 0; i < 4; i++) draw = drawNext(draw, next).draw;
    if (insert) {
      expect(drawAside(draw, drink, () => 0.1).id).toBe('tea');
      expect(drawAside(draw, tools, () => 0).id).toBe('rope');
    }
    const { run } = answerDraw(draw, 'lamp');
    const resume = advanceFlow(cursor)!;
    const answer = drawNext(startDraw(project, reply, run, resume.targetId), next);
    return { run: answer.draw.run, options: draw.options, resume, points };
  }
  const baseline = play(false);
  expect(baseline.points).toEqual([0.4]);
  expect(baseline.run.results.get('reply')).toBe('wait');
  expect(play(true)).toEqual(baseline);
});
