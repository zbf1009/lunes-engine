// SPDX-License-Identifier: MPL-2.0

import type { WheelSector } from './wheelPerformance';

export const viewSize = 440;
export const wheelRadius = 184;
export const labelRadius = 124;
export const labelLineHeight = 1.18;

export const innerRadius = 64;
export const pointerRadius = 166;
const innerClearance = innerRadius + 2;
const outerClearance = pointerRadius - 2;
const edgeClearance = 4;

export type LabelMode = 'tangent' | 'radial' | 'numbers' | 'none';
export type WheelLabels = { mode: LabelMode; size: number };
type MeasureLabel = (text: string, size: number) => { width: number; height: number };

/** 测量值是以行中心为原点的 CSS 像素；返回的字号是 SVG 单位。 */
export function chooseWheelLabels(sectors: readonly WheelSector[], width: number, measure: MeasureLabel): WheelLabels {
  if (!sectors.length || width <= 0) return { mode: 'none', size: 0 };
  const scale = width / viewSize;
  const halfAngle = Math.PI / sectors.length;
  const edgeSin = Math.sin(halfAngle);
  const edgeCos = Math.cos(halfAngle);

  function fitsLine(text: string, size: number, radius: number, radial: boolean) {
    const { width, height } = measure(text, size * scale);
    const halfDepth = (radial ? width : height) / (2 * scale);
    const halfSpan = (radial ? height : width) / (2 * scale);
    const inner = radius - halfDepth;
    const outer = radius + halfDepth;
    // 靠近盘心的是内沿中点；指针和分隔线各自需要检查外侧和内侧两个角。
    return inner >= innerClearance && outer * outer + halfSpan * halfSpan <= outerClearance ** 2 &&
      (sectors.length === 1 || inner * edgeSin - halfSpan * edgeCos >= edgeClearance);
  }

  function fitsName(text: string, size: number, radial: boolean) {
    if (!text.includes('\n')) return fitsLine(text, size, labelRadius, radial);
    const lines = text.split('\n');
    const middle = (lines.length - 1) / 2;
    // 切向排版字顶朝外，后续行更靠近盘心。
    return lines.every((line, index) => !/\S/u.test(line) ||
      fitsLine(line, size, labelRadius - (index - middle) * size * labelLineHeight, false));
  }

  function fittingSize(target: number, minimumPx: number, fits: (size: number) => boolean) {
    let minimum = minimumPx / scale;
    let maximum = Math.max(target, minimum);
    if (fits(maximum)) return maximum;
    if (minimum === maximum || !fits(minimum)) return 0;
    while (maximum - minimum > .5) {
      const size = (minimum + maximum) / 2;
      if (fits(size)) minimum = size;
      else maximum = size;
    }
    return minimum;
  }

  if (sectors.every(({ item, sameName }) => !sameName && /\S/u.test(item.text) && !/[\t\r\u2028\u2029]/u.test(item.text))) {
    const tangent = fittingSize(20, 12, (size) => sectors.every(({ item }) => fitsName(item.text, size, false)));
    if (tangent) return { mode: 'tangent', size: tangent };
    if (sectors.every(({ item }) => !item.text.includes('\n'))) {
      const radial = fittingSize(20, 12, (size) => sectors.every(({ item }) => fitsLine(item.text, size, labelRadius, true)));
      if (radial) return { mode: 'radial', size: radial };
    }
  }

  const numbers = fittingSize(16, 11, (size) => sectors.every(({ ordinal }) => fitsLine(String(ordinal), size, labelRadius, false)));
  return numbers ? { mode: 'numbers', size: numbers } : { mode: 'none', size: 0 };
}
