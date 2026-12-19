// SPDX-License-Identifier: MPL-2.0

import { useImperativeHandle, useRef, type Ref } from 'react';
import { sectorAtPointer, type WheelFrame, type WheelSector } from './wheelPerformance';

export function pointerFocus(
  sectors: readonly WheelSector[], rotation: number, frame: WheelFrame | null, paused: boolean,
): WheelSector | undefined {
  if (!frame) return sectorAtPointer(sectors, rotation);
  return paused || frame.phase === 'settled' || (frame.phase === 'braking' && frame.readable) ? frame.current : undefined;
}

// 顺时针旋转时，较小的扇区编号从下方进入。首尾各多留一行，越界时在遮罩外换字。
const offsets = [-3, -2, -1, 0, 1, 2, 3];

export function focusRow(sectors: readonly WheelSector[], index: number, offset: number) {
  const n = sectors.length;
  if (offset < -Math.floor((n - 1) / 2) || offset > Math.floor(n / 2)) return undefined;
  return sectors[(index - offset + n) % n];
}

export function focusPhase(current: WheelSector, rotation: number, settled: boolean) {
  if (settled) return 0;
  // 每格中心慢、越界快，边界两侧的位移和速度连续。
  const delta = (rotation + current.center) % 360;
  const turns = delta - 360 * Math.round(delta / 360);
  const t = turns / (current.end - current.start);
  return t - .85 * Math.sin(2 * Math.PI * t) / (2 * Math.PI);
}

export type FocusPainter = (current: WheelSector, rotation: number, time: number, state: 'moving' | 'still' | 'settled') => void;

export function StageFocusPane({ ref, sectors }: { ref: Ref<FocusPainter>; sectors: readonly WheelSector[] }) {
  const drum = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, () => {
    const root = drum.current!;
    const rows = offsets.map((offset, i) => ({ offset, el: root.children[i] as HTMLElement }));
    let last: WheelSector | undefined;
    let previousTime = 0;
    let previousAngle = 0;
    return (current, rotation, time, state) => {
      const moving = state === 'moving';
      const phase = focusPhase(current, rotation, state === 'settled');
      // 只在同一格内回正，跳帧越过边界时不能把上一项拖到中央。
      root.classList.toggle('stage-drum--settling', state === 'settled' && last === current);
      const dt = time - previousTime;
      const rate = moving && previousTime && dt > 0 ? Math.abs(rotation - previousAngle) * sectors.length / (360 * dt) : 0;
      previousTime = moving ? time : 0;
      previousAngle = rotation;
      // 每秒掠过几十项时只保留刻度和纵向拖影，避免高速闪读文字。
      const smear = Math.min(1, Math.max(0, (rate - .012) / .025));
      root.style.setProperty('--smear', String(smear));
      for (const { offset, el } of rows) {
        if (current !== last) {
          const sector = focusRow(sectors, current.index, offset);
          el.hidden = !sector;
          if (sector) {
            const number = String(sector.ordinal).padStart(2, '0');
            el.children[0].textContent = number;
            el.children[1].textContent = sector.item.text;
            el.dataset.trail = `${number}    ${sector.item.text.slice(0, 18).replace(/\s/g, ' ')}`;
          }
        }
        if (el.hidden) continue;
        const position = offset - phase;
        const distance = Math.abs(position);
        const scale = 1 - .16 * Math.min(1, distance) - .1 * Math.max(0, distance - 1);
        el.style.transform = `translateY(${(position - .5) * 100}%) scale(${scale})`;
      }
      last = current;
    };
  }, [sectors]);

  return <div className="stage-focus-pane">
    <div className="stage-drum" ref={drum}>
      {offsets.map(offset => <div className="stage-drum__row" key={offset} aria-current={offset === 0 ? 'true' : undefined}>
        <span /><strong />
      </div>)}
    </div>
  </div>;
}
