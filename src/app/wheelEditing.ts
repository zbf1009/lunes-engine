// SPDX-License-Identifier: MPL-2.0

import type { Wheel } from '../core';

export type WeightInput = { text: string; valid: boolean };

export function readWeight(text: string): number | undefined {
  if (text === '') return undefined;
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return NaN;
  const weight = Number(text);
  // 极小的非零输入不能被悄悄当作明确的零权重。
  if (!Number.isFinite(weight) || (weight === 0 && /[1-9]/.test(text.split(/[eE]/, 1)[0]))) return NaN;
  return weight;
}

export function newId(): string {
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

export function wheelTitle(wheel: Wheel): string {
  return wheel.title.trim() ? wheel.title : '未命名转盘';
}

export function wheelNumber(wheel: Wheel, index: number): string {
  const source = /^pwh:[^:]+:(\d+)$/.exec(wheel.id)?.[1];
  return source === undefined ? `第 ${index + 1} 盘` : `#${source} · 第 ${index + 1} 盘`;
}
