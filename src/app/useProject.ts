// SPDX-License-Identifier: MPL-2.0

import { useEffect, useRef, useState } from 'react';
import type { Project } from '../core';
import { projectDrafts, type RecoveryDraft } from '../platform/projectDrafts';
import {
  chooseProjectFile, chooseSaveTarget, commitProjectFile, projectBlob, projectFileName,
  readProjectFile, requestProjectDownload, type ProjectFileBinding, type ProjectFileOrigin,
} from '../platform/projectFiles';

const drafts = projectDrafts(() => window.sessionStorage);

function availableDrafts(omitKey?: string) {
  try { return drafts.list().filter((draft) => draft.key !== omitKey); }
  catch { return []; }
}

interface Session {
  project: Project;
  source?: string;
  origin?: ProjectFileOrigin | ProjectFileBinding;
  draftKey?: string;
  pending: boolean;
  unsaved: boolean;
}

export function useProject(initialProject: Project) {
  const [project, setProject] = useState(initialProject);
  const [writing, setWriting] = useState(false);
  const [notice, setNotice] = useState<{ text: string }>();
  const [error, setError] = useState('');
  const [persistence, setPersistence] = useState('尚未写入本地文件。');
  const [recoveries, setRecoveries] = useState(availableDrafts);
  const session = useRef<Session>({ project: initialProject, pending: false, unsaved: false });
  const operation = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const record = session.current;
    function leave(event: BeforeUnloadEvent) {
      if (!record.unsaved && availableDrafts().length === 0) return;
      event.preventDefault();
      event.returnValue = true;
    }
    function hide() {
      if (!record.pending) return;
      try {
        record.draftKey = drafts.write(record.draftKey, record.source || '未命名工程', record.project);
        record.pending = false;
      } catch { /* beforeunload warns when the latest revision has not been retained. */ }
    }
    window.addEventListener('beforeunload', leave);
    window.addEventListener('pagehide', hide);
    return () => {
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('pagehide', hide);
      clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(undefined), 2500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function retainDraft() {
    clearTimeout(timer.current);
    const current = session.current;
    if (!current.pending) return true;
    try {
      current.draftKey = drafts.write(current.draftKey, current.source || '未命名工程', current.project);
      current.pending = false;
      setRecoveries(availableDrafts(current.draftKey));
      setPersistence('仅保留了浏览器恢复稿，尚未写入文件。关闭此标签页或清除站点数据可能丢失。');
      return true;
    } catch {
      setPersistence('浏览器暂存失败，当前修改只在内存中；请保存或下载副本。');
      return false;
    }
  }

  function update(next: Project) {
    const current = session.current;
    if (next === current.project) return;
    current.project = next;
    current.pending = current.unsaved = true;
    setProject(next);
    setNotice(undefined);
    setPersistence('当前修改尚未写入文件。');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(retainDraft, 400);
  }

  async function run(action: () => Promise<boolean>): Promise<boolean> {
    if (operation.current) return false;
    operation.current = true;
    setWriting(true);
    setError('');
    setNotice(undefined);
    try {
      return await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '无法处理工程文件。');
      return false;
    } finally {
      operation.current = false;
      setWriting(false);
    }
  }

  function replace(next: Project, source: string, draftKey?: string) {
    const current = session.current;
    if (!retainDraft() && !window.confirm('浏览器未能暂存当前修改。放弃这些修改并继续打开吗？')) return false;
    current.project = next;
    current.source = source;
    current.origin = undefined;
    current.draftKey = draftKey;
    current.pending = false;
    current.unsaved = draftKey !== undefined;
    setRecoveries(availableDrafts(draftKey));
    setProject(next);
    return true;
  }

  function open() {
    return run(async () => {
      const before = session.current.project;
      const chosen = await chooseProjectFile();
      if (!chosen) return false;
      const { project: next, legacy, origin } = await readProjectFile(chosen);
      if (before !== session.current.project) throw new Error('打开期间工程有新修改，未切换工程。请再次打开。');
      if (!replace(next, chosen.name)) return false;
      session.current.origin = origin;
      setNotice({ text: legacy ? `已导入 ${next.wheels.length} 个转盘` : '已打开工程' });
      setPersistence(legacy ? '原盘库只读，保存时将另存为 JSON 工程。' : `「${chosen.name}」尚未授权写回。`);
      return true;
    });
  }

  function recover(draft: RecoveryDraft) {
    return run(async () => {
      const next = drafts.read(draft.key);
      if (!replace(next, draft.name, draft.key)) return false;
      setNotice({ text: '已恢复副本' });
      setPersistence('恢复副本尚未写入文件。');
      return true;
    });
  }

  function write(chooseTarget: boolean) {
    return run(async () => {
      const current = session.current;
      const snapshot = current.project;
      const origin = current.origin;
      const handle = !chooseTarget && origin && 'handle' in origin
        ? origin.handle
        : await chooseSaveTarget(projectFileName(current.source));
      if (!handle) return false;
      const saved = await commitProjectFile(handle, projectBlob(snapshot), origin,
        (name) => window.confirm(`「${name}」已有内容。确认用当前工程替换吗？`));
      if (!saved) return false;
      current.origin = saved;
      current.source = saved.handle.name;
      if (current.project !== snapshot) {
        setNotice({ text: '已保存先前版本，仍有新修改' });
        return true;
      }
      clearTimeout(timer.current);
      current.pending = current.unsaved = false;
      const key = current.draftKey;
      current.draftKey = undefined;
      setNotice({ text: '已保存' });
      setPersistence(`已保存到本地文件「${current.source}」。`);
      if (key) {
        try {
          drafts.remove(key);
          setRecoveries(availableDrafts());
        } catch {
          setError('文件已保存，但未能清理旧恢复稿。');
        }
      }
      return true;
    });
  }

  function download() {
    try {
      const current = session.current;
      requestProjectDownload(projectBlob(current.project), projectFileName(current.source));
      setError('');
      setNotice({ text: '已请求下载副本' });
    } catch {
      setError('无法发起下载，当前工程未变。');
    }
  }

  return {
    project, update, open, save: () => write(false), saveAs: () => write(true), download,
    status: persistence, notice: notice?.text, dismissError: () => setError(''),
    error, writing, recoveries, recover,
  };
}
