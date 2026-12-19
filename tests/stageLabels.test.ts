// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import { chooseWheelLabels } from '../src/app/stageLabels';
import { layoutWheel } from '../src/app/wheelPerformance';

function measure(text: string, size: number) {
  return { width: Array.from(text).reduce((width, char) => width + (/[0-9]/u.test(char) ? .6 : 1) * size, 0), height: size };
}

function sectors(...names: string[]) {
  return layoutWheel(names.map((text, index) => ({ text, id: String(index) }))).sectors;
}

describe('盘面印字', () => {
  it('能印短全名时保留全名；一条多行长文不会抹掉其余候选线索', () => {
    expect(chooseWheelLabels(sectors('雨', '远行', '留在城中'), 288, measure)).toBe('names');
    expect(chooseWheelLabels(sectors('雨', '远行', '第一行\n第二行'), 288, measure)).toBe('ordinals');
  });

  it('同名候选不用重复的全名充当盘上标识', () => {
    expect(chooseWheelLabels(sectors('回声', '晴朗', '回声'), 400, measure)).toBe('ordinals');
  });

  it('同一密集盘随实际可用空间退让，不把字号压到看不清', () => {
    const dense = sectors(...Array.from({ length: 30 }, (_, index) => `第${index + 1}条调查路线`));
    expect(chooseWheelLabels(dense, 480, measure)).toBe('ordinals');
    expect(chooseWheelLabels(dense, 220, measure)).toBe('none');
  });
});
