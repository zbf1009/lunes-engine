// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import { analyze, parseProject, pick, type WheelItem } from '../src/core/index';

const weather: readonly WheelItem[] = [
  { id: 'clear', text: '晴朗', weight: 3 },
  { id: 'mist', text: '起雾' },
  { id: 'storm', text: '风暴', weight: 0 },
];

describe('加权判定', () => {
  it('解释海况盘的缺省、显式零和改权重后的概率', () => {
    expect(analyze(weather)).toEqual({ ok: true, probabilities: [0.75, 0.25, 0] });
    expect(analyze(weather.map((item) => item.id === 'mist' ? { ...item, weight: 3 } : item)))
      .toEqual({ ok: true, probabilities: [0.5, 0.5, 0] });
  });

  it('在左闭右开的区间判定，跳过首尾的零权重', () => {
    const items = [{ id: 'none', text: '无', weight: 0 }, ...weather];
    expect(pick(items, 0).id).toBe('clear');
    expect(pick(items, 0.7499999999999999).id).toBe('clear');
    expect(pick(items, 0.75).id).toBe('mist');
    expect(pick(items, 1 - Number.EPSILON / 2).id).toBe('mist');
  });

  it('同名选项保持各自身份，浮点边界不因逐项概率舍入而提前', () => {
    const items = Array.from({ length: 7 }, (_, index) => ({ id: String(index), text: '晴朗' }));
    expect(pick(items, 0.857142857142857).id).toBe('5');
    expect(pick(items, 6 / 7).id).toBe('6');
  });

  it('总权重超出有限数值范围时仍保留比例与判定边界', () => {
    const items = weather.map((item) => item.id === 'storm' ? item : { ...item, weight: Number.MAX_VALUE });
    expect(analyze(items)).toEqual({ ok: true, probabilities: [0.5, 0.5, 0] });
    expect(pick(items, 0.49999999999999994).id).toBe('clear');
    expect(pick(items, 0.5).id).toBe('mist');
    expect(pick(items, 1 - Number.EPSILON / 2).id).toBe('mist');
  });

  it('超出可判定精度的正权重不得因排序而变成零概率', () => {
    const items = [
      { id: 'tiny', text: '极小', weight: Number.MIN_VALUE },
      { id: 'huge', text: '极大', weight: Number.MAX_VALUE },
    ];
    for (const order of [items, items.toReversed()]) {
      expect(analyze(order)).toEqual({ ok: false, reason: 'invalid' });
      expect(() => pick(order, 0)).toThrow(/invalid/);
    }
  });

  it.each([
    { reason: 'empty', items: [] },
    { reason: 'zero', items: [{ id: 'storm', text: '风暴', weight: 0 }] },
    ...[-1, NaN, Infinity].map((weight) => ({ reason: 'invalid', items: [{ id: 'storm', text: '风暴', weight }] })),
  ])('不能抽取时报告 $reason，且不会返回选项', ({ reason, items }) => {
    expect(analyze(items)).toEqual({ ok: false, reason });
    expect(() => pick(items, 0)).toThrow();
  });

  it.each([-0.001, 1, 2, NaN, Infinity, -Infinity])('拒绝区间外的输入 %s', (point) => {
    expect(() => pick(weather, point)).toThrow();
  });
});

describe('工程文件', () => {
  it('中文工程往返保留顺序、同名项的标识以及缺省和显式零', () => {
    const data = {
      version: 1,
      wheels: [
        { id: 'tonight', title: '海况', items: weather },
        { id: 'tomorrow', title: '海况', items: [{ id: 'clear-copy', text: '晴朗' }] },
      ],
    };
    const reopened = parseProject(JSON.parse(JSON.stringify(data)));
    expect(reopened).toStrictEqual(data);
    const tonight = reopened.wheels.find((wheel) => wheel.id === 'tonight');
    const tomorrow = reopened.wheels.find((wheel) => wheel.id === 'tomorrow');
    expect(tonight && pick(tonight.items, 0.75).id).toBe('mist');
    expect(tomorrow && pick(tomorrow.items, 0.75).id).toBe('clear-copy');
  });

  it('修改解析后的同名副本，不影响原盘或传入工程', () => {
    const data = {
      version: 1,
      wheels: [
        { id: 'original', title: '海况', items: [{ id: 'clear', text: '晴朗' }] },
        { id: 'copy', title: '海况', items: [{ id: 'clear-copy', text: '晴朗' }] },
      ],
    };
    const reopened = parseProject(data);
    const option = reopened.wheels.find((wheel) => wheel.id === 'copy')?.items[0];
    if (!option) throw new Error('找不到副本选项');
    option.text = '大雨';
    expect(reopened.wheels.find((wheel) => wheel.id === 'original')?.items)
      .toEqual([{ id: 'clear', text: '晴朗' }]);
    expect(data.wheels.find((wheel) => wheel.id === 'copy')?.items)
      .toEqual([{ id: 'clear-copy', text: '晴朗' }]);
  });

  it('打开没有转盘的工程，以及带空盘和全零盘的草稿', () => {
    const emptyProject = { version: 1, wheels: [] };
    const draft = {
      version: 1,
      wheels: [
        { id: 'empty', title: '', items: [] },
        { id: 'zero', title: '明夜海况', items: [{ id: 'storm', text: '', weight: 0 }] },
      ],
    };
    expect(parseProject(emptyProject)).toStrictEqual(emptyProject);
    expect(parseProject(draft)).toStrictEqual(draft);
  });

  it.each([
    { data: null },
    { data: [] },
    { data: { version: 1, wheels: {} } },
    { data: { version: 2, wheels: [] } },
    { data: { version: '1', wheels: [] } },
  ])('拒绝不支持的工程格式 $data', ({ data }) => {
    expect(() => parseProject(data)).toThrow();
  });

  it.each([
    { items: [{ id: 1, text: '晴朗' }] },
    { items: [{ id: '', text: '晴朗' }] },
    { items: [{ id: 'clear', text: 1 }] },
    { items: [{ id: 'clear', text: '晴朗', weight: -1 }] },
    { items: [{ id: 'clear', text: '晴朗', weight: Infinity }] },
    { items: [{ id: 'clear', text: '晴朗', weight: undefined }] },
    { items: [{ id: 'clear', text: '晴朗', weight: null }] },
    { items: [{ id: 'clear', text: '晴朗', weight: '1' }] },
    { items: [{ ref: 'clear' }] },
    { items: [{ id: 'clear', text: '晴朗', ref: 'missing' }] },
    { items: 'clear' },
    { title: 1 },
  ])('拒绝无效的转盘字段 %j', (fields) => {
    const wheel = { id: 'weather', title: '海况', items: [], ...fields };
    expect(() => parseProject({ version: 1, wheels: [wheel] })).toThrow();
  });

  it('拒绝没有更新标识的转盘副本和跨盘重复的选项标识', () => {
    const original = { id: 'original', title: '海况', items: weather };
    const copy = { id: 'copy', title: '海况', items: weather };
    expect(() => parseProject({ version: 1, wheels: [original, { ...copy, id: 'original', items: [] }] })).toThrow();
    expect(() => parseProject({ version: 1, wheels: [original, copy] })).toThrow();
  });
});
