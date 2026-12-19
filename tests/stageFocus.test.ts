// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import { focusNeighbors, pointerFocus } from '../src/app/StageFocusPane';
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
    const { previous, next } = focusNeighbors(sectors, current);
    expect([previous?.ordinal, current.ordinal, next?.ordinal]).toEqual([3, 1, 5]);
    expect([current.item.id, next?.item.id]).toEqual(['echo-a', 'echo-b']);
    expect(pointerFocus(sectors, -sectors[3].center, null, false)).toBe(next);
    expect(focusNeighbors(sectors, next!)).toEqual({ previous: current, next: sectors[2] });
  });

  it('一项或两项时不会重复展示同一项', () => {
    const single = layoutWheel(layout.items.slice(0, 1)).sectors;
    expect(focusNeighbors(single, single[0])).toEqual({ previous: undefined, next: undefined });
    const pair = layoutWheel(layout.items.slice(0, 3)).sectors;
    expect(focusNeighbors(pair, pair[1])).toEqual({ previous: undefined, next: pair[0] });
  });

  it('高速和不可读减速阶段无候选；暂停、可读减速、停稳都只认实际指针', () => {
    const spin = startWheelSpin(layout, -sectors[0].center, 0, () => .99, false, .5)!;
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
    const spin = startWheelSpin(layout, -sectors[0].center, 0, () => .99, true, .5)!;
    expect(focusAt(spin, 999)).toBeUndefined();
    expect(focusAt(spin, 1_000)?.item.id).toBe('echo-b');
  });
});
