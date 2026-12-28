// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it, vi } from 'vitest';
import nightShift from '../examples/night-shift.json';
import {
  createRun, drawFlowStep, parseProject, previewWheel, resolveWheel, startFlow, type FlowCursor, type Project,
} from '../src/core/index';
import {
  layoutWheel, sectorAtPointer, startWheelSpin, stopWheelSpin, toggleWheelPause, wheelFrame, type WheelSpin,
} from '../src/app/wheelPerformance';

const items = [
  { id: 'excluded', text: '风暴', weight: 0 },
  { id: 'first-echo', text: '回声', weight: 70 },
  { id: 'mist', text: '薄雾', weight: 20 },
  { id: 'rain', text: '骤雨', weight: 7 },
  { id: 'stars', text: '星夜', weight: 2 },
  { id: 'second-echo', text: '回声' },
];

const layout = layoutWheel(items);

function traceUntilSettled(spin: WheelSpin, start: number, limitMs: number, stepMs: number) {
  let previous = wheelFrame(spin, start);
  for (let elapsed = stepMs; elapsed <= limitMs; elapsed += stepMs) {
    const frame = wheelFrame(spin, start + elapsed);
    expect(frame.rotation).toBeGreaterThanOrEqual(previous.rotation - 1e-9);
    expect(frame.current).toBe(sectorAtPointer(spin.plan.layout.sectors, frame.rotation));
    if (frame.phase === 'settled') return { frame, elapsed };
    expect(frame).not.toHaveProperty('result');
    previous = frame;
  }
  throw new Error('转盘未在预期时间内停稳');
}

describe('盘面几何', () => {
  it('跳过零权重，为可抽取的低概率项保留完整扇区', () => {
    expect(layout.nonProportional).toBe(true);
    expect(layout.sectors.map(({ item, start, end }) => [item.id, start, end])).toEqual([
      ['first-echo', 0, 72], ['mist', 72, 144], ['rain', 144, 216],
      ['stars', 216, 288], ['second-echo', 288, 360],
    ]);
    const extreme = layoutWheel([
      { id: 'tiny', text: '奇遇', weight: 1e-12 },
      { id: 'huge', text: '晴朗', weight: 1 },
    ]);
    expect(sectorAtPointer(extreme.sectors, -90)?.item.id).toBe('tiny');

    expect(layoutWheel([{ ...items[1], weight: 1 }, items[0], items[5]]).nonProportional).toBe(false);
  });

  it('过滤零权重后，指针与揭晓仍使用编辑器中的原始序号', () => {
    const duplicates = layoutWheel([items[0], items[5], { ...items[5], id: 'third' }]);
    const first = sectorAtPointer(duplicates.sectors, -90);
    const second = sectorAtPointer(duplicates.sectors, -270);
    expect(first).toMatchObject({ item: { id: 'second-echo' }, ordinal: 2 });
    expect(second).toMatchObject({ item: { id: 'third' }, ordinal: 3 });

    const spin = startWheelSpin(duplicates, 0, 0, () => duplicates.items[2], false, 0.25)!;
    expect(wheelFrame(spin, 5000)).toMatchObject({ phase: 'settled', result: second });
  });

  it('按固定指针反方向读角，边界左闭右开，跨圈能区分同名项', () => {
    const { sectors } = layout;
    for (const [rotation, itemId] of [
      [0, 'first-echo'], [360, 'first-echo'], [-720, 'first-echo'],
      [0.01, 'second-echo'], [Number.MIN_VALUE, 'second-echo'],
      [-71.999, 'first-echo'], [-72, 'mist'], [288, 'mist'],
      [36, 'second-echo'], [-36, 'first-echo'],
    ] as const) {
      expect(sectorAtPointer(sectors, rotation)?.item.id).toBe(itemId);
    }
    const seven = layoutWheel(Array.from({ length: 7 }, (_, i) => ({ id: String(i), text: '回声' })));
    expect(sectorAtPointer(seven.sectors, -6 * 360 / 7)?.item.id).toBe('6');
  });
});

describe('转盘演出', () => {
  it('夜班在停盘和正常演出下都按无界面判定揭晓，子流程领到的工具不串给调用者', () => {
    const project = parseProject(nightShift);
    let run = createRun();
    for (const [entry, expected] of [
      ['choose', ['flag']], ['night', ['mist', 'lamp', 'wave']],
    ] as const) {
      let cursor: FlowCursor | null = startFlow(project, entry, 'lan');
      for (const id of expected) {
        const step: FlowCursor = cursor!;
        const wheel = project.wheels.find(wheel => wheel.id === step.wheelId)!;
        const preview = previewWheel(project, wheel, run, step.targetId);
        const direct = drawFlowStep(project, step, run, preview, 0.75);
        const spin = startWheelSpin(layoutWheel(wheel.items, preview), 0, 0, () => {
          const result = drawFlowStep(project, step, run, preview, 0.75);
          run = result.run;
          cursor = result.next;
          return result.item;
        }, false, 0.25)!;
        expect(direct.item.id).toBe(id);
        expect(run).toEqual(direct.run);
        const settled = { phase: 'settled', result: { item: { id } } };
        expect(wheelFrame(spin, 5000)).toMatchObject(settled);
        expect(wheelFrame(stopWheelSpin(spin, 300), 5000)).toMatchObject(settled);
      }
      expect(cursor).toBeNull();
    }
    expect(run.entityFacts).toEqual(new Map([['lan', new Set(['hasFlag'])], ['man', new Set(['hasLamp'])]]));
  });

  it('资格变化不改写已起转的盘面，下一抽才排除命中项，全部排除时不再判定', () => {
    const wheel = { id: 'w', title: '回声', items: [items[1], items[0], items[5]] };
    const project: Project = {
      version: 2, wheels: [wheel], facts: [{ id: 'done', name: '已回应' }],
      rules: [
        { id: 'first', itemId: items[1].id, kind: 'fact', factId: 'done', mode: 'require' },
        { id: 'second', itemId: items[5].id, kind: 'fact', factId: 'done', mode: 'exclude' },
        { id: 'set', itemId: items[5].id, kind: 'set', factId: 'done', value: true },
      ],
    };
    let run = createRun();
    let preview = previewWheel(project, wheel, run);
    const draw = vi.fn(() => {
      const result = resolveWheel(project, wheel, run, preview, 0);
      run = result.run;
      return result.item;
    });
    const before = layoutWheel(wheel.items, preview);
    const spin = startWheelSpin(before, 0, 0, draw, false, .35)!;
    expect(before.probabilities).toEqual([0, 1]);
    preview = previewWheel(project, wheel, run);
    const after = layoutWheel(wheel.items, preview);
    expect(after.sectors.map(sector => sector.ordinal)).toEqual([1]);
    const stopped = wheelFrame(stopWheelSpin(toggleWheelPause(spin, 200), 800), 5000);
    expect(stopped).toMatchObject({ phase: 'settled', result: { ordinal: 3, item: { id: items[5].id } } });
    expect(sectorAtPointer(before.sectors, stopped.rotation)).toBe(stopped.current);
    expect(draw).toHaveBeenCalledTimes(1);
    const next = startWheelSpin(after, stopped.rotation, 6000, draw, true, .7)!;
    expect(wheelFrame(next, 8000)).toMatchObject({ phase: 'settled', result: { ordinal: 1, item: { id: items[1].id } } });
    expect(draw).toHaveBeenCalledTimes(2);

    const blocked = layoutWheel(wheel.items, { items: [], excluded: new Map(wheel.items.map(item => [item.id, '条件不满足'])) });
    expect(blocked.unavailable).toBe('excluded');
    expect(startWheelSpin(blocked, 0, 9000, draw, true, .5)).toBeNull();
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it('空盘、全零和核心不支持的权重比例均没有落点，也不发起判定', () => {
    const sample = vi.fn(() => items[1]);
    const cases = [
      { items: [], reason: 'empty' },
      { items: [items[0]], reason: 'zero' },
      { items: [items[1], { ...items[2], weight: Number.MIN_VALUE }], reason: 'invalid' },
    ];
    for (const entry of cases) {
      const unavailable = layoutWheel(entry.items);
      expect(unavailable.unavailable).toBe(entry.reason);
      expect(sectorAtPointer(unavailable.sectors, 0)).toBeUndefined();
      expect(startWheelSpin(unavailable, 0, 0, sample, false, 0.5)).toBeNull();
    }
    expect(sample).not.toHaveBeenCalled();
  });

  it('一轮只抽一次，暂停、跳帧、继续与制动保留同名选项的原始身份', () => {
    const sample = vi.fn(() => items[5]);
    const start = 200;
    const spin = startWheelSpin(layout, -36, start, sample, false, 0.23)!;
    const pauseAt = 1800;
    const resumeAt = 9100;
    const beforePause = wheelFrame(spin, pauseAt);
    const paused = toggleWheelPause(spin, pauseAt);
    expect(paused.status).toBe('paused');
    expect(wheelFrame(paused, resumeAt)).toEqual(beforePause);
    const resumed = toggleWheelPause(paused, resumeAt);
    expect(wheelFrame(resumed, resumeAt + 200)).toEqual(wheelFrame(spin, pauseAt + 200));

    const settled = wheelFrame(spin, 8000);
    expect(settled).toMatchObject({
      phase: 'settled',
      result: { item: { id: 'second-echo', text: '回声' }, ordinal: 6, sameName: true },
    });
    expect(wheelFrame(resumed, 15000)).toEqual(settled);
    expect(wheelFrame(spin, pauseAt)).toEqual(beforePause);

    const stopping = stopWheelSpin(paused, resumeAt);
    expect(stopping.status).toBe('stopping');
    expect(wheelFrame(stopping, resumeAt).rotation).toBe(beforePause.rotation);
    expect(wheelFrame(stopping, resumeAt + 1).rotation - beforePause.rotation).toBeLessThan(0.03);
    const stopped = traceUntilSettled(stopping, resumeAt, 700, 10).frame;
    expect(stopped.result).toBe(settled.current);
    expect(stopped.rotation - beforePause.rotation).toBeLessThan(360);
    expect(sample).toHaveBeenCalledTimes(1);

    sample.mockReturnValue(items[1]);
    const next = startWheelSpin(layout, stopped.rotation, 15000, sample, false, 0.7)!;
    expect(wheelFrame(next, 15000).rotation).toBe(stopped.rotation);
    expect(wheelFrame(next, 20000).current.item.id).toBe('first-echo');
    expect(sample).toHaveBeenCalledTimes(2);
  });

  it('固定判定时视觉样本可落在密集盘命中扇区的不同安全位置', () => {
    const dense = layoutWheel(Array.from({ length: 127 }, (_, i) => ({ id: String(i), text: '回声' })));
    const sample = vi.fn(() => dense.items[126]);
    const fractions = [0, 0.5, 1 - Number.EPSILON].map((landingFraction) => {
      const spin = startWheelSpin(dense, 719.99, 0, sample, false, landingFraction)!;
      const frame = wheelFrame(spin, 5000);
      expect(frame).toMatchObject({ phase: 'settled', result: { item: { id: '126' } } });
      expect(sectorAtPointer(dense.sectors, frame.rotation)).toBe(frame.current);
      const { start, end } = frame.current;
      const local = (((-frame.rotation % 360 + 360) % 360) - start) / (end - start);
      expect(local).toBeGreaterThan(0.05);
      expect(local).toBeLessThan(0.95);
      return local;
    });
    expect(fractions[2] - fractions[0]).toBeGreaterThan(0.4);
    expect(fractions[1]).toBeGreaterThan(fractions[0]);
    expect(fractions[1]).toBeLessThan(fractions[2]);
    expect(sample).toHaveBeenCalledTimes(3);
  });

  it('短促起速后自然慢出，高速不分叉，减速末段才有可辨候选', () => {
    const first = startWheelSpin(layout, 35, 100, () => items[1], false, 0.02)!;
    const second = startWheelSpin(layout, 35, 100, () => items[5], false, 0.93)!;
    for (const time of [100, 200, 280, 350]) {
      expect(wheelFrame(first, time)).toEqual(wheelFrame(second, time));
      expect(wheelFrame(first, time)).toMatchObject({ phase: 'fast' });
    }
    for (const spin of [first, second]) {
      const { frame, elapsed } = traceUntilSettled(spin, 100, 4600, 10);
      expect(elapsed).toBeGreaterThan(3400);
      expect(elapsed).toBeLessThan(4500);
      expect(frame.result).toBe(frame.current);
      expect(wheelFrame(spin, 900)).toMatchObject({ phase: 'braking', readable: false });
      // 普通手机上距盘心 120px 的外缘，揭晓前最后一小段仍应能看到移动。
      const remaining = frame.rotation - wheelFrame(spin, 100 + elapsed - 400).rotation;
      expect(remaining * Math.PI / 180 * 120).toBeGreaterThan(1);
      expect(wheelFrame(spin, 100 + elapsed - 10).rotation).toBeCloseTo(frame.rotation, 2);
      expect(wheelFrame(stopWheelSpin(spin, 100 + elapsed), 0)).toEqual(frame);

      let previousSpeed = 0;
      let previous = wheelFrame(spin, 100);
      let readable = false;
      for (let t = 5; t < elapsed; t += 5) {
        const current = wheelFrame(spin, 100 + t);
        const speed = (current.rotation - previous.rotation) / 5;
        expect(Math.abs(speed - previousSpeed)).toBeLessThan(0.18);
        if (t > 1500 && current.phase === 'braking' && current.readable) readable = true;
        previousSpeed = speed;
        previous = current;
      }
      expect(readable).toBe(true);
      const rps = (t: number) => (wheelFrame(spin, 100 + t + 5).rotation - wheelFrame(spin, 100 + t - 5).rotation) / 3.6;
      expect(rps(20)).toBeLessThan(1);
      expect(rps(180)).toBeGreaterThan(5);
      expect(rps(180)).toBeLessThan(7);
      expect(rps(1100)).toBeLessThan(rps(180));
      expect(rps(2200)).toBeLessThan(rps(1100));
      expect(rps(elapsed - 60)).toBeLessThan(0.03);
    }
  });

  it.each([45, 240, 900, 2300, 3550])('第 %i 毫秒主动制动时从当刻角度与速度继续向前', (stopAt) => {
    const start = 321;
    const now = start + stopAt;
    const sample = vi.fn(() => items[1]);
    const spin = startWheelSpin(layout, 999, start, sample, false, 0.91)!;
    const beforeStop = wheelFrame(spin, now);
    const stopping = stopWheelSpin(spin, now);
    expect(stopping.status).toBe('stopping');
    expect(wheelFrame(stopping, now).rotation).toBe(beforeStop.rotation);
    expect(wheelFrame(stopping, now)).not.toHaveProperty('result');
    const advance = wheelFrame(stopping, now + 1).rotation - beforeStop.rotation;
    const originalAdvance = wheelFrame(spin, now + 1).rotation - beforeStop.rotation;
    expect(Math.abs(advance - originalAdvance)).toBeLessThan(0.04);
    expect(toggleWheelPause(stopping, now + 1)).toBe(stopping);
    expect(stopWheelSpin(stopping, now + 1)).toBe(stopping);

    const { frame, elapsed } = traceUntilSettled(stopping, now, 650, 5);
    const natural = wheelFrame(spin, start + 5000);
    expect(frame.result).toBe(natural.current);
    expect(frame.rotation).toBeLessThanOrEqual(natural.rotation);
    expect(frame.rotation - beforeStop.rotation).toBeLessThan(stopAt >= 2300 ? 360 : 720);
    if (stopAt >= 2300) expect(frame.rotation).toBe(natural.rotation);
    expect(frame.rotation - wheelFrame(stopping, now + elapsed - 5).rotation).toBeLessThan(1);
    expect(wheelFrame(stopWheelSpin(stopping, now + elapsed), 0)).toEqual(frame);
    expect(sample).toHaveBeenCalledTimes(1);
  });

  it('单项只抽一次，减少动态时静止等揭晓且主动停盘无需制动帧', () => {
    const lone = layoutWheel([items[0], { id: 'only', text: '唯一可抽' }]);
    const sample = vi.fn(() => lone.items[1]);
    const spin = startWheelSpin(lone, 50, 0, sample, true, 0.37)!;
    expect(wheelFrame(spin, 250)).toMatchObject({ rotation: 50, phase: 'fast' });
    expect(wheelFrame(spin, 250)).not.toHaveProperty('result');
    const settled = wheelFrame(spin, 1500);
    expect(settled).toMatchObject({ phase: 'settled', result: { item: { id: 'only' } } });
    expect(wheelFrame(stopWheelSpin(spin, 250), 250)).toEqual(settled);
    expect(sectorAtPointer(lone.sectors, settled.rotation)).toBe(settled.current);
    expect(sample).toHaveBeenCalledTimes(1);
  });
});
