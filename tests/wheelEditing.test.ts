// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core';
import type { WheelItem } from '../src/core';
import { readWeight } from '../src/app/wheelEditing';

describe('编辑器权重输入', () => {
  it('保留缺省与显式零的不同概率含义', () => {
    const items = ['3', '', '0'].map((input, index): WheelItem => {
      const item = { id: String(index), text: `选项 ${index}` };
      const weight = readWeight(input);
      return weight === undefined ? item : { ...item, weight };
    });
    expect(items[1]).not.toHaveProperty('weight');
    expect(items[2]).toHaveProperty('weight', 0);
    expect(analyze(items)).toEqual({ ok: true, probabilities: [.75, .25, 0] });
  });

  it.each([' ', '-1', '.', '2e', '0x10', '1e309', '1e-400'])('不把非法权重 %j 当作有效权重', (text) => {
    expect(readWeight(text)).toBeNaN();
  });

  it('区分仍可表示的极小正数和科学计数法的零', () => {
    expect(readWeight('5e-324')).toBe(Number.MIN_VALUE);
    expect(readWeight('0e-400')).toBe(0);
  });
});
