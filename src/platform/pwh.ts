// SPDX-License-Identifier: MPL-2.0
import { parseProject, type Project } from '../core/index.ts';
import { readJson } from './readJson.ts';

const maxDecodedBytes = 32 * 1024 * 1024;

async function unpack(file: Blob): Promise<unknown> {
  if (await file.slice(0, 3).text() !== 'pwh') throw new Error('无法识别盘库文件头。');
  const reader = file.slice(3).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxDecodedBytes) {
        await reader.cancel();
        throw new Error('解压后的盘库超过 32 MiB。');
      }
      chunks.push(value);
    }
    return readJson(new TextDecoder('utf-8', { fatal: true }).decode(await new Blob(chunks).arrayBuffer()));
  } finally {
    reader.releaseLock();
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 原始数组决定顺序。旧格式的 order 可能重复，不能用它排重或重新排序。 */
export async function importPwh(file: Blob): Promise<Project> {
  if (file.size > maxDecodedBytes) throw new Error('盘库文件超过 32 MiB。');
  const source = await unpack(file);
  if (!record(source) || (source.version !== 5 && source.version !== 6) || !Array.isArray(source.wheels)) {
    throw new Error('需要第 5 或第 6 版 .pwh 盘库。');
  }
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const origin = Array.from(new Uint8Array(digest, 0, 16), b => b.toString(16).padStart(2, '0')).join('');
  const wheels = source.wheels.map((wheel: unknown, index: number) => {
    if (!record(wheel) || !Number.isSafeInteger(wheel.dbId) || !Array.isArray(wheel.items)) {
      throw new Error(`第 ${index + 1} 个转盘缺少有效编号或选项列表。`);
    }
    const id = `pwh:${origin}:${wheel.dbId}`;
    const items = wheel.items.map((item: unknown, pos: number) => {
      if (!record(item)) throw new Error(`第 ${index + 1} 盘的第 ${pos + 1} 项无效。`);
      return { id: `${id}:${pos}`, text: item.text, ...('weight' in item ? { weight: item.weight } : {}) };
    });
    return { id, title: wheel.title, items };
  });
  return parseProject({ version: 1, wheels });
}
