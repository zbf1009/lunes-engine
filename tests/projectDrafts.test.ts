// SPDX-License-Identifier: MPL-2.0
import { expect, it } from 'vitest';
import type { Project } from '../src/core';
import { projectDrafts } from '../src/platform/projectDrafts';

function tabStorage() {
  const data = new Map<string, string>();
  let writable = true;
  const storage: Storage = {
    get length() { return data.size; },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem(key, value) {
      if (!writable) throw new DOMException('', 'QuotaExceededError');
      data.set(key, value);
    },
    removeItem: (key) => { data.delete(key); },
    clear: () => { data.clear(); },
  };
  return { storage, exhaustQuota: () => { writable = false; } };
}

function project(title: string): Project {
  return { version: 1, wheels: [{ id: '盘', title, items: [] }] };
}

it('独立标签同名恢复稿互不覆盖；重开只找到本标签的稿', () => {
  const left = tabStorage();
  const right = tabStorage();
  const first = projectDrafts(() => left.storage);
  const second = projectDrafts(() => right.storage);
  const a = first.write(undefined, '故事.json', project('左稿'));
  const b = second.write(undefined, '故事.json', project('右稿'));
  expect(projectDrafts(() => left.storage).list().map(({ key }) => first.read(key))).toEqual([project('左稿')]);
  first.remove(a);
  expect(second.read(b)).toEqual(project('右稿'));
});

it('暂存失败保留上一份可恢复内容，打开新工程不会替换旧稿', () => {
  const tab = tabStorage();
  const drafts = projectDrafts(() => tab.storage);
  const previous = drafts.write(undefined, '故事.json', project('前一稿'));
  const latest = drafts.write(undefined, '故事.json', project('另一工程'));
  tab.exhaustQuota();
  expect(() => drafts.write(latest, '故事.json', project('未暂存'))).toThrow();
  expect(drafts.read(previous)).toEqual(project('前一稿'));
  expect(drafts.read(latest)).toEqual(project('另一工程'));
});
