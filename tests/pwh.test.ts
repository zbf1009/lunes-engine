// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { parseProject } from '../src/core';
import { importPwh } from '../src/platform/pwh';
import { readJson } from '../src/platform/readJson';

async function encode(version: number, wheels: unknown[]) {
  const body = new Blob([JSON.stringify({ version, wheels })]);
  const gzip = await new Response(body.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return new Blob(['pwh', gzip]);
}

const base = { title: '海岸', dbId: 7, items: [{ text: '返航（再抽一次）' }, { text: '靠岸', weight: 0 }] };

describe('迁移传统盘库', () => {
  it('按原数组顺序保留同名盘和显式零，不把文字解读为指令', async () => {
    const source = Array.from({ length: 1000 }, (_, i) => ({
      ...base, dbId: 1000 - i, order: i % 5,
      items: [...base.items, { text: `潮位 ${i}`, weight: i / 10 }],
    }));
    const original = await encode(6, source);
    const project = await importPwh(original);
    const saved = parseProject(JSON.parse(JSON.stringify(project)));
    expect(saved.wheels.map(w => ({
      title: w.title, dbId: Number(w.id.split(':').at(-1)),
      items: w.items.map(({ text, weight }) => weight === undefined ? { text } : { text, weight }),
    }))).toStrictEqual(source.map(({ title, dbId, items }) => ({ title, dbId, items })));
    expect(saved.wheels[0].items[0]).not.toHaveProperty('weight');
    expect(await importPwh(original)).toStrictEqual(saved);
  });

  it('两份不同来源中相同的编号不冲突', async () => {
    const old = await importPwh(await encode(5, [base]));
    const newer = await importPwh(await encode(6, [{ ...base, title: '灯塔' }]));
    expect(parseProject({ version: 1, wheels: [...old.wheels, ...newer.wheels] })
      .wheels.map(w => w.title)).toEqual(['海岸', '灯塔']);
  });

  it('不能将超出精度的非零数导入为禁止抽取', () => {
    expect(() => readJson('{"weight":1e-400}')).toThrow(/权重太小/);
    expect(readJson('{"weight":0e-400}')).toEqual({ weight: 0 });
  });

  it('拒绝错误文件头、截断、未知格式以及同来源重复编号', async () => {
    await expect(importPwh(new Blob(['bad']))).rejects.toThrow(/文件头/);
    const valid = await encode(5, [base]);
    await expect(importPwh(valid.slice(0, -5))).rejects.toThrow();
    await expect(importPwh(await encode(9, [base]))).rejects.toThrow(/第 5/);
    await expect(importPwh(await encode(5, [base, base]))).rejects.toThrow();
  });
});
