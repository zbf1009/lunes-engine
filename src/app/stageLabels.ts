// SPDX-License-Identifier: MPL-2.0

import type { WheelSector } from './wheelPerformance';

export const wheelRadius = 200;
export const viewSize = 440;
export const labelRadius = wheelRadius * .63;

export type LabelMode = 'names' | 'ordinals' | 'none';
type MeasureLabel = (text: string, size: number) => { width: number; height: number };

export function labelSize(mode: LabelMode) {
  return mode === 'names' ? 16 : 13;
}

export function chooseWheelLabels(sectors: readonly WheelSector[], diameter: number, measure: MeasureLabel): LabelMode {
  if (!sectors.length || !diameter) return 'none';
  const scale = diameter / viewSize;
  const halfAngle = Math.min(Math.PI / 2, Math.PI / sectors.length);
  const edgeSin = Math.sin(halfAngle);
  const edgeCos = Math.cos(halfAngle);

  function fits(text: string, mode: LabelMode) {
    const { width, height } = measure(text, labelSize(mode));
    const inner = labelRadius * scale - width / 2;
    const outer = labelRadius * scale + width / 2;
    // Radial text points along the middle of each sector. Test its inner corner
    // against the dividing line and its outer corner against the circular rim.
    return inner >= 16 * scale && Math.hypot(outer, height / 2) + 2 <= wheelRadius * scale &&
      inner * edgeSin - height / 2 * edgeCos >= 2;
  }

  if (sectors.every(({ item, sameName }) => !sameName && item.text.trim() && !/[\t\r\n\u2028\u2029]/u.test(item.text) && fits(item.text, 'names'))) {
    return 'names';
  }
  return sectors.every(({ ordinal }) => fits(String(ordinal), 'ordinals')) ? 'ordinals' : 'none';
}
