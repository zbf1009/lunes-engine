// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it, vi } from 'vitest';
import {
  fitsWheelLabel, layoutWheel, sectorAtPointer, startWheelSpin, stopWheelSpin, toggleWheelPause, wheelFrame,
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

    const spin = startWheelSpin(duplicates, 0, 0, () => 0.5, false)!;
    expect(wheelFrame(stopWheelSpin(spin), 0)).toMatchObject({ phase: 'settled', result: second });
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

  it('窄盘和密集盘不硬塞水平字，打开阅读空间后允许短名', () => {
    expect(fitsWheelLabel(6, 136, 34, 16)).toBe(true);
    expect(fitsWheelLabel(18, 136, 34, 16)).toBe(false);
    expect(fitsWheelLabel(6, 136, 155, 16)).toBe(false);
    expect(fitsWheelLabel(18, 200, 34, 16)).toBe(true);
  });
});

describe('转盘演出', () => {
  it('空盘、全零和核心不支持的权重比例均没有落点，也不消耗抽样', () => {
    const sample = vi.fn(() => 0);
    const cases = [
      { items: [], reason: 'empty' },
      { items: [items[0]], reason: 'zero' },
      { items: [items[1], { ...items[2], weight: Number.MIN_VALUE }], reason: 'invalid' },
    ];
    for (const entry of cases) {
      const unavailable = layoutWheel(entry.items);
      expect(unavailable.unavailable).toBe(entry.reason);
      expect(sectorAtPointer(unavailable.sectors, 0)).toBeUndefined();
      expect(startWheelSpin(unavailable, 0, 0, sample, false)).toBeNull();
    }
    expect(sample).not.toHaveBeenCalled();
  });

  it('一轮只抽一次，暂停、跳帧、继续与直接停盘都到同一个同名选项', () => {
    const sample = vi.fn(() => 0.995);
    const spin = startWheelSpin(layout, -36, 200, sample, false)!;
    const pauseAt = 1800;
    const beforePause = wheelFrame(spin, pauseAt);
    const paused = toggleWheelPause(spin, pauseAt);
    expect(beforePause.phase).toBe('braking');
    expect(wheelFrame(paused, 9100)).toEqual(beforePause);
    const resumed = toggleWheelPause(paused, 9100);
    expect(wheelFrame(resumed, 9300)).toEqual(wheelFrame(spin, pauseAt + 200));

    const settled = wheelFrame(spin, 8000);
    expect(settled).toMatchObject({
      rotation: 36,
      phase: 'settled',
      result: { item: { id: 'second-echo', text: '回声' }, ordinal: 6, sameName: true },
    });
    expect(settled.current).toBe(sectorAtPointer(layout.sectors, settled.rotation));
    expect(wheelFrame(resumed, 15000)).toEqual(settled);
    expect(wheelFrame(stopWheelSpin(paused), pauseAt)).toEqual(settled);
    expect(wheelFrame(spin, pauseAt)).toEqual(beforePause);
    expect(sample).toHaveBeenCalledTimes(1);

    sample.mockReturnValue(0);
    const next = startWheelSpin(layout, settled.rotation, 15000, sample, false)!;
    expect(wheelFrame(next, 15000).rotation).toBe(settled.rotation);
    expect(wheelFrame(next, 20000).current.item.id).toBe('first-echo');
    expect(sample).toHaveBeenCalledTimes(2);
  });

  it('高速轨迹不随抽中项变化，减速时只公开指针当刻所在项', () => {
    const first = startWheelSpin(layout, 35, 100, () => 0.4, false)!;
    const second = startWheelSpin(layout, 35, 100, () => 0.99, false)!;
    for (const time of [100, 200, 600, 1099]) {
      expect(wheelFrame(first, time)).toEqual(wheelFrame(second, time));
      expect(wheelFrame(first, time)).not.toHaveProperty('result');
    }
    for (const spin of [first, second]) {
      for (const time of [1100, 1200, 1450, 1750]) {
        const frame = wheelFrame(spin, time);
        expect(frame.phase).toBe('braking');
        expect(frame).not.toHaveProperty('result');
        expect(frame.current).toBe(sectorAtPointer(layout.sectors, frame.rotation));
      }
    }
  });

  it('单项抽取一次，减少动态时停在原位直至揭晓', () => {
    const lone = layoutWheel([items[0], { id: 'only', text: '唯一可抽' }]);
    const sample = vi.fn(() => 0.999999);
    const spin = startWheelSpin(lone, 50, 0, sample, true)!;
    expect(sectorAtPointer(lone.sectors, 999)?.item.id).toBe('only');
    expect(wheelFrame(spin, 999)).toMatchObject({ rotation: 50, phase: 'fast' });
    expect(wheelFrame(spin, 999)).not.toHaveProperty('result');
    expect(wheelFrame(spin, 1000)).toMatchObject({ rotation: 180, phase: 'settled', result: { item: { id: 'only' } } });
    expect(sample).toHaveBeenCalledTimes(1);
  });
});
