// SPDX-License-Identifier: MPL-2.0

import { parseProject, type Project } from '../core';
import { importPwh } from './pwh';
import { readJson } from './readJson';

interface Writable {
  write(contents: Blob): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}
export interface ProjectFileHandle {
  readonly name: string;
  getFile(): Promise<File>;
  isSameEntry(other: ProjectFileHandle): Promise<boolean>;
  requestPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>;
  createWritable(): Promise<Writable>;
}

export interface ProjectFileOrigin {
  name: string;
  fingerprint: string;
}

export interface ProjectFileBinding extends ProjectFileOrigin {
  handle: ProjectFileHandle;
}

type SavePicker = (options: {
  suggestedName: string;
  excludeAcceptAllOption: boolean;
  types: { description: string; accept: { 'application/json': string[] } }[];
}) => Promise<ProjectFileHandle>;

function errorNamed(error: unknown, name: string) {
  return error instanceof DOMException && error.name === name;
}

export function chooseProjectFile(): Promise<File | undefined> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.pwh,application/json';
    input.hidden = true;
    function finish(file?: File) {
      input.remove();
      resolve(file);
    }
    input.addEventListener('change', () => finish(input.files?.[0]), { once: true });
    input.addEventListener('cancel', () => finish(), { once: true });
    document.body.append(input);
    input.click();
  });
}

function hasPwhName(name: string) {
  return /\.pwh$/i.test(name);
}

async function isPwh(file: File) {
  return hasPwhName(file.name) || await file.slice(0, 3).text() === 'pwh';
}

export async function readProjectFile(file: File) {
  if (await isPwh(file)) return { project: await importPwh(file), legacy: true, origin: undefined };
  const bytes = await file.arrayBuffer();
  const project = parseProject(readJson(new TextDecoder().decode(bytes)));
  const origin = crypto.subtle ? { name: file.name, fingerprint: await fingerprint(bytes) } : undefined;
  return { project, legacy: false, origin };
}

export function projectFileName(name?: string) {
  return name ? `${name.replace(/\.(json|pwh)$/i, '') || '轮司工程'}.json` : '轮司工程.json';
}

export async function chooseSaveTarget(suggestedName: string): Promise<ProjectFileHandle | undefined> {
  const browser = window as Window & { showSaveFilePicker?: SavePicker };
  if (!browser.showSaveFilePicker || !navigator.locks || !crypto.subtle) {
    throw new Error('此浏览器无法授权安全写回，请下载副本。');
  }
  try {
    return await browser.showSaveFilePicker({
      suggestedName,
      excludeAcceptAllOption: true,
      types: [{ description: '轮司工程 JSON', accept: { 'application/json': ['.json'] } }],
    });
  } catch (error) {
    if (errorNamed(error, 'AbortError')) return undefined;
    if (errorNamed(error, 'NotAllowedError') || errorNamed(error, 'SecurityError')) {
      throw new Error('未获文件写入授权，请允许访问或下载副本。', { cause: error });
    }
    throw error;
  }
}

async function fingerprint(contents: ArrayBuffer) {
  const digest = await crypto.subtle.digest('SHA-256', contents);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function diskFile(handle: ProjectFileHandle) {
  try {
    return await handle.getFile();
  } catch (error) {
    if (errorNamed(error, 'NotAllowedError')) throw new Error('文件访问未获授权，请重新授权或下载副本。', { cause: error });
    throw new Error('无法核对磁盘文件（可能已被移走），请另存或下载副本。', { cause: error });
  }
}

async function diskFingerprint(file: File) {
  try {
    return await fingerprint(await file.arrayBuffer());
  } catch {
    throw new Error('无法核对磁盘文件内容，请重新打开或另存。');
  }
}

/** Lock only the disk transaction; permission requests must run from the user's gesture. */
export async function commitProjectFile(
  handle: ProjectFileHandle,
  contents: Blob,
  origin: ProjectFileOrigin | ProjectFileBinding | undefined,
  confirmReplace: (name: string) => boolean,
): Promise<ProjectFileBinding | undefined> {
  if (hasPwhName(handle.name)) throw new Error('不能覆盖 .pwh 原件，请另存为 JSON 工程。');
  if (!navigator.locks) throw new Error('此浏览器无法协调文件写回，请下载副本。');
  if (handle.requestPermission) {
    try {
      const permission = await handle.requestPermission({ mode: 'readwrite' });
      if (permission === 'denied') throw new DOMException('', 'NotAllowedError');
      if (permission !== 'granted') throw new Error('尚未取得文件写入授权，请授权或下载副本。');
    } catch (error) {
      if (errorNamed(error, 'NotAllowedError') || errorNamed(error, 'SecurityError')) {
        throw new Error('文件写入授权被拒绝，请另存或下载副本。', { cause: error });
      }
      throw error;
    }
  }

  return navigator.locks.request('lunes:project-file-write', { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error('另一标签页正在写入工程，请稍后再保存。');
    const file = await diskFile(handle);
    if (await isPwh(file)) throw new Error('不能覆盖传统 .pwh 盘库，请另存为 JSON 工程。');
    const baseline = await diskFingerprint(file);
    const binding = origin && 'handle' in origin ? origin : undefined;
    const sameTarget = binding && (handle === binding.handle || await handle.isSameEntry(binding.handle));
    const conflict = '磁盘文件已被外部修改，未写回。请打开磁盘版，或保留本稿并另存。';
    if (sameTarget && baseline !== binding.fingerprint) throw new Error(conflict);
    if (!binding && origin && file.size > 0 && handle.name === origin.name && baseline !== origin.fingerprint) {
      throw new Error('同名目标与打开时的文件内容不同，未写回。请打开磁盘版，或换名另存。');
    }
    if (!sameTarget && file.size > 0 && !confirmReplace(handle.name)) return undefined;

    const nextFingerprint = await fingerprint(await contents.arrayBuffer());
    let stream: Writable | undefined;
    try {
      stream = await handle.createWritable();
      await stream.write(contents);
    } catch (error) {
      if (stream) {
        try { await stream.abort(); }
        catch { throw new Error('无法确认文件写回结果，请重新打开磁盘版核对，或另存副本。'); }
      }
      if (errorNamed(error, 'NotAllowedError')) throw new Error('文件写入授权被拒绝，未保存。', { cause: error });
      throw new Error('写入文件失败，未保存。请另存或下载副本。', { cause: error });
    }
    try {
      if (await diskFingerprint(await diskFile(handle)) !== baseline) throw new Error(conflict);
    } catch (error) {
      try { await stream.abort(); }
      catch { throw new Error('无法确认文件写回结果，请重新打开磁盘版核对，或另存副本。'); }
      throw error;
    }
    try {
      await stream.close();
    } catch {
      throw new Error('无法确认文件写回结果，请重新打开磁盘版核对，或另存副本。');
    }
    return { handle, name: handle.name, fingerprint: nextFingerprint };
  });
}

export function projectBlob(project: Project) {
  return new Blob([JSON.stringify(project, null, 2), '\n'], { type: 'application/json' });
}

export function requestProjectDownload(contents: Blob, name: string) {
  const url = URL.createObjectURL(contents);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    // The browser may consume the object URL after the click task returns.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
