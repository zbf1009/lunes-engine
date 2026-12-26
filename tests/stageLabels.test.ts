// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import { chooseWheelLabels, viewSize } from '../src/app/stageLabels';
import { layoutWheel } from '../src/app/wheelPerformance';

function measure(text: string, size: number) {
  return { width: Array.from(text).reduce((width, char) => width + (/[0-9]/u.test(char) ? .6 : 1) * size, 0), height: size };
}

function sectors(...names: string[]) {
  return layoutWheel(names.map((text, index) => ({ text, id: String(index) }))).sectors;
}

describe('盘面印字', () => {
  it('短全名优先切向，按实际盘宽测量字体并返回 SVG 字号', () => {
    const measuredSizes: number[] = [];
    const labels = chooseWheelLabels(sectors('雨', '远行', '留在城中'), 288, (text, size) => {
      measuredSizes.push(size);
      return measure(text, size);
    });
    expect(labels.mode).toBe('tangent');
    expect(labels.size * (288 / viewSize)).toBeGreaterThanOrEqual(12);
    expect(measuredSizes.every((size) => size === labels.size * (288 / viewSize))).toBe(true);
  });

  it('切向逐行印刷作者的换行，空行也占行距', () => {
    const neighbors = ['雨', '远行', '露水', '山坡', '林间'];
    expect(chooseWheelLabels(sectors(...neighbors, '等到下雨\n再去远方\n或者留下'), viewSize, measure).mode).toBe('tangent');
    expect(chooseWheelLabels(sectors(...neighbors, '等到下雨\n\n\n\n\n\n离开这里'), viewSize, measure).mode).toBe('numbers');
  });

  it('切向放不下的单行可以全盘改用径向；有换行则不用径向', () => {
    const neighbors = Array.from({ length: 10 }, (_, index) => String(index));
    expect(chooseWheelLabels(sectors(...neighbors, '第一条路线', '山间'), viewSize, measure).mode).toBe('radial');
    expect(chooseWheelLabels(sectors(...neighbors, '第一条路线', '山\n间'), viewSize, measure).mode).toBe('numbers');
  });

  it('同名或过长候选改用编号，不用重复或截短的全名', () => {
    expect(chooseWheelLabels(sectors('回声', '晴朗', '回声'), 400, measure).mode).toBe('numbers');
    expect(chooseWheelLabels(sectors('雨', '这条很长的路线只有翻过山岭穿过峡谷才能抵达终点'), viewSize, measure).mode).toBe('numbers');
  });

  it('利用每行实测高度检查扇区间隙，而不是只看标签中心', () => {
    const names = sectors(...Array.from({ length: 8 }, (_, index) => String(index)), '四字名字');
    const short = chooseWheelLabels(names, viewSize, (text, size) => ({ ...measure(text, size), height: size / 4 }));
    const tall = chooseWheelLabels(names, viewSize, measure);
    expect(short.mode).toBe('tangent');
    expect(tall.mode).toBe('tangent');
    expect(tall.size).toBeLessThan(short.size);
  });

  it('外侧角点给指针留出空隙，即使标签外侧中点已避开指针', () => {
    const labels = chooseWheelLabels(sectors('一二三四五六七八九十'), viewSize, measure);
    expect(labels.mode).toBe('tangent');
    expect(labels.size).toBeLessThan(20);
  });

  it('同一密集盘随实际可用空间退让，不把字号压到看不清', () => {
    const dense = sectors(...Array.from({ length: 30 }, (_, index) => `第${index + 1}条调查路线`));
    expect(chooseWheelLabels(dense, 480, measure).mode).toBe('numbers');
    expect(chooseWheelLabels(dense, 220, measure)).toEqual({ mode: 'none', size: 0 });
  });
});
