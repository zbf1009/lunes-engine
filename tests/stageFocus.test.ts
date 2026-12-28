// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import { focusPhase, focusRow, pointerFocus } from '../src/app/StageFocusPane';
import { layoutWheel, sectorAtPointer, startWheelSpin, toggleWheelPause, wheelFrame, type WheelSpin } from '../src/app/wheelPerformance';

const layout = layoutWheel([
  { id: 'echo-a', text: '回声' },
  { id: 'excluded', text: '风暴', weight: 0 },
  { id: 'mist', text: '薄雾' },
  { id: 'rain', text: '骤雨' },
  { id: 'echo-b', text: '回声' },
]);
const { sectors } = layout;

function focusAt(spin: WheelSpin, now: number) {
  const frame = wheelFrame(spin, now);
  return pointerFocus(spin.plan.layout.sectors, frame.rotation, frame, spin.status === 'paused');
}

describe('指针聚焦窗', () => {
  it('待机沿真实指针定位；环绕顺序跳过零权重，保留同名项的原序号', () => {
    const current = pointerFocus(sectors, -sectors[0].center, null, false)!;
    const previous = focusRow(sectors, current.index, -1);
    const next = focusRow(sectors, current.index, 1);
    expect([previous?.ordinal, current.ordinal, next?.ordinal]).toEqual([3, 1, 5]);
    expect([current.item.id, next?.item.id]).toEqual(['echo-a', 'echo-b']);
    expect(pointerFocus(sectors, -sectors[3].center, null, false)).toBe(next);
    expect(focusRow(sectors, next!.index, -1)).toBe(current);
    expect(focusRow(sectors, next!.index, 1)).toBe(sectors[2]);
  });

  it('一项或两项时不会重复展示同一项', () => {
    const single = layoutWheel(layout.items.slice(0, 1)).sectors;
    expect(focusRow(single, 0, -1)).toBeUndefined();
    expect(focusRow(single, 0, 1)).toBeUndefined();
    const pair = layoutWheel(layout.items.slice(0, 3)).sectors;
    expect(focusRow(pair, 1, -1)).toBeUndefined();
    expect(focusRow(pair, 1, 1)).toBe(pair[0]);
  });

  it('扇区内连续向上经过读数线，跨过首尾边界时同一候选不跳行', () => {
    const start = sectors[0];
    const end = sectors[sectors.length - 1];
    const center = 720 - start.center;
    expect(focusPhase(start, center, false)).toBeCloseTo(0);
    expect(focusPhase(start, center - 10, false)).toBeLessThan(0);
    expect(focusPhase(start, center + 10, false)).toBeGreaterThan(0);
    expect(focusRow(sectors, start.index, 1)).toBe(end);
    expect(1 - focusPhase(start, 720 - 1e-7, false)).toBeCloseTo(-focusPhase(end, 720 + 1e-7, false));
  });

  it('经过每格中心时放慢，任意偏心落点都回到读数线，不改变盘面命中项', () => {
    const sector = sectors[0];
    const size = sector.end - sector.start;
    const at = (fraction: number) => focusPhase(sector, -sector.center + size * fraction, false);
    expect(at(.1) - at(0)).toBeLessThan(at(.5) - at(.4));
    for (const side of [-1, 1]) {
      const rotation = -sector.center + side * size * .35;
      expect(focusPhase(sector, rotation, false)).not.toBe(0);
      expect(focusPhase(sector, rotation, true)).toBe(0);
      expect(sectorAtPointer(sectors, rotation)).toBe(sector);
    }
  });

  it('五行可见区按实际顺序跨圈，不重复或反转', () => {
    const dense = layoutWheel(Array.from({ length: 57 }, (_, i) => ({ id: String(i), text: '港口' }))).sectors;
    expect([-2, -1, 0, 1, 2].map(i => focusRow(dense, 0, i)?.ordinal)).toEqual([3, 2, 1, 57, 56]);
    for (const sector of dense) {
      expect(focusPhase(sector, -sector.center + 360 * 6, false)).toBeCloseTo(0);
    }
  });

  it('高速和不可读减速阶段无候选；暂停、可读减速、停稳都只认实际指针', () => {
    const spin = startWheelSpin(layout, -sectors[0].center, 0, () => layout.items[4], false, .5)!;
    expect(focusAt(spin, 0)).toBeUndefined();
    expect(focusAt(spin, 420)).toBeUndefined();

    const paused = toggleWheelPause(spin, 30);
    expect(focusAt(paused, 9_000)?.item.id).toBe('echo-a');

    const slow = wheelFrame(spin, 3_900);
    expect(slow.phase).toBe('braking');
    expect(focusAt(spin, 3_900)).toBe(sectorAtPointer(sectors, slow.rotation));
    expect(focusAt(spin, 4_000)?.item.id).toBe('echo-b');
  });

  it('减少动效时也不在揭晓前展示目标', () => {
    const spin = startWheelSpin(layout, -sectors[0].center, 0, () => layout.items[4], true, .5)!;
    expect(focusAt(spin, 999)).toBeUndefined();
    expect(focusAt(spin, 1_000)?.item.id).toBe('echo-b');
  });
});
