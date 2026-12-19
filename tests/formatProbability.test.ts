// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import { formatProbability } from '../src/app/formatProbability';

describe('实际抽取概率显示', () => {
  it.each([
    [0, '0.00%'],
    [.5, '50.00%'],
    [2 / 3, '66.67%'],
    [1, '100.00%'],
    [.0001, '0.01%'],
    [.9999, '99.99%'],
  ] as const)('将 %s 显示为 %s', (probability, label) => {
    expect(formatProbability(probability)).toBe(label);
  });

  it('区分极端概率与不可能或必然抽中', () => {
    expect(formatProbability(.00004)).toBe('<0.01%');
    expect(formatProbability(.99996)).toBe('>99.99%');
  });
});
