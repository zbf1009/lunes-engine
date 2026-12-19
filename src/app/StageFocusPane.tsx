// SPDX-License-Identifier: MPL-2.0

import { useImperativeHandle, useRef, type Ref } from 'react';
import { sectorAtPointer, type WheelFrame, type WheelSector } from './wheelPerformance';

export function pointerFocus(
  sectors: readonly WheelSector[], rotation: number, frame: WheelFrame | null, paused: boolean,
): WheelSector | undefined {
  if (!frame) return sectorAtPointer(sectors, rotation);
  return paused || frame.phase === 'settled' || (frame.phase === 'braking' && frame.readable) ? frame.current : undefined;
}

export function focusNeighbors(sectors: readonly WheelSector[], current: WheelSector) {
  const count = sectors.length;
  // Clockwise rotor motion sends decreasing sector indices past the fixed pointer.
  return {
    previous: count > 2 ? sectors[(current.index + 1) % count] : undefined,
    next: count > 1 ? sectors[(current.index + count - 1) % count] : undefined,
  };
}

export type FocusPainter = (current: WheelSector | undefined, sectors: readonly WheelSector[]) => void;

function describeNeighbor(label: string, sector: WheelSector | undefined): string {
  return sector ? `${label} · 第 ${sector.ordinal} 项 · ${sector.item.text}` : '';
}

export function StageFocusPane({ ref }: { ref: Ref<FocusPainter> }) {
  const previousRow = useRef<HTMLParagraphElement>(null);
  const ordinal = useRef<HTMLSpanElement>(null);
  const name = useRef<HTMLElement>(null);
  const nextRow = useRef<HTMLParagraphElement>(null);

  useImperativeHandle(ref, () => {
    let last: WheelSector | null | undefined = null;
    return (current: WheelSector | undefined, sectors: readonly WheelSector[]) => {
      if (current === last) return;
      last = current;
      const neighbors = current && focusNeighbors(sectors, current);
      previousRow.current!.textContent = describeNeighbor('上一项', neighbors?.previous);
      ordinal.current!.textContent = current ? ` · 第 ${current.ordinal} 项` : '';
      name.current!.textContent = current ? current.item.text : '旋转中';
      nextRow.current!.textContent = describeNeighbor('下一项', neighbors?.next);
    };
  }, []);

  return <div className="stage-focus-pane">
    <div className="stage-focus-pane__rows">
      <p ref={previousRow} className="stage-focus-pane__neighbor" />
      <div className="stage-focus-pane__current">
        <h2>指针所指<span ref={ordinal} /></h2>
        <strong ref={name} className="stage-focus-pane__name" />
      </div>
      <p ref={nextRow} className="stage-focus-pane__neighbor" />
    </div>
  </div>;
}
