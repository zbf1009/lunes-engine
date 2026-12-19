// SPDX-License-Identifier: MPL-2.0
import { Blob } from 'node:buffer';
import console from 'node:console';
import { readFile, writeFile } from 'node:fs/promises';
import { argv } from 'node:process';
import { gunzipSync } from 'node:zlib';
import { parseProject } from '../src/core/index.ts';
import { importPwh } from '../src/platform/pwh.ts';

const [, , input, mode, path] = argv;
if (!input || (mode && (!['--write', '--compare'].includes(mode) || !path)) || argv.length > 5) {
  throw new Error('用法：node scripts/check-pwh.mjs 原件.pwh [--write 新工程.json | --compare 已有工程.json]');
}
const bytes = await readFile(input);
const project = await importPwh(new Blob([bytes]));
if (mode === '--write') await writeFile(path, JSON.stringify(project), { flag: 'wx' });
const result = parseProject(JSON.parse(path ? await readFile(path, 'utf8') : JSON.stringify(project)));
const original = JSON.parse(gunzipSync(bytes.subarray(3), { maxOutputLength: 32 * 1024 * 1024 }));
let items = 0, omitted = 0, zeros = 0, differences = 0;
function compare(a, b, location) {
  if (a !== b) {
    if (differences < 10) console.error(location);
    differences++;
  }
}
compare(original.wheels.length, result.wheels.length, '转盘数量');
for (const [i, raw] of original.wheels.entries()) {
  const wheel = result.wheels[i];
  const tag = `第 ${i + 1} 盘`;
  compare(String(raw.dbId), wheel?.id.split(':').at(-1), `${tag} 来源编号`);
  compare(project.wheels[i].id, wheel?.id, `${tag} 标识`);
  compare(raw.title, wheel?.title, `${tag} 标题`);
  compare(raw.items.length, wheel?.items.length, `${tag} 选项数`);
  for (const [j, item] of raw.items.entries()) {
    items++;
    if (!('weight' in item)) omitted++;
    if (item.weight === 0) zeros++;
    const target = wheel?.items[j];
    compare(project.wheels[i].items[j].id, target?.id, `${tag} 第 ${j + 1} 项标识`);
    compare(item.text, target?.text, `${tag} 第 ${j + 1} 项文本`);
    compare(item.weight, target?.weight, `${tag} 第 ${j + 1} 项权重`);
  }
}
console.log({ version: original.version, wheels: original.wheels.length, items, omitted, zeros, differences });
if (differences) throw new Error('工程和原盘库不一致。');
