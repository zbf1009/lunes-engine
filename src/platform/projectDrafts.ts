// SPDX-License-Identifier: MPL-2.0

import { parseProject, type Project } from '../core';

const prefix = 'lunes:project-draft:';

export interface RecoveryDraft {
  key: string;
  name: string;
  createdAt: number;
}

export function projectDrafts(storage: () => Storage) {
  return {
    list() {
      const store = storage();
      const drafts: RecoveryDraft[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (!key?.startsWith(prefix)) continue;
        const metadata: unknown = JSON.parse(key.slice(prefix.length));
        if (Array.isArray(metadata) && typeof metadata[0] === 'number' && typeof metadata[2] === 'string') {
          drafts.push({ key, createdAt: metadata[0], name: metadata[2] });
        }
      }
      return drafts.sort((a, b) => b.createdAt - a.createdAt);
    },
    read(key: string) {
      const contents = storage().getItem(key);
      if (contents === null) throw new Error('此恢复稿已不存在。');
      return parseProject(JSON.parse(contents));
    },
    write(key: string | undefined, name: string, project: Project) {
      const store = storage();
      if (key === undefined) {
        const now = Date.now();
        let sequence = 0;
        do {
          key = prefix + JSON.stringify([now, sequence++, name]);
        } while (store.getItem(key) !== null);
      }
      store.setItem(key, JSON.stringify(project));
      return key;
    },
    remove(key: string) {
      storage().removeItem(key);
    },
  };
}
