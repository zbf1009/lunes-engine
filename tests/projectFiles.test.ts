// SPDX-License-Identifier: MPL-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseProjectFile, commitProjectFile, projectBlob, readProjectFile, type ProjectFileHandle } from '../src/platform/projectFiles';
import type { Project } from '../src/core';

const project: Project = { version: 1, wheels: [{ id: '海岸', title: '海岸', items: [
  { id: '归航', text: '归航' }, { id: '停航', text: '停航', weight: 0 },
] }] };

function disk(contents: BlobPart = '', name = '轮司.json') {
  let data = new File([contents], name, { lastModified: 0 });
  let pending: File | undefined;
  const abort = vi.fn(async () => { pending = undefined; });
  const close = vi.fn(async () => {
    if (!pending) throw new Error('没有待提交内容');
    data = pending;
    pending = undefined;
  });
  const write = vi.fn(async (value: Blob) => { pending = new File([value], name, { lastModified: 0 }); });
  const handle: ProjectFileHandle = {
    name, getFile: async () => data, isSameEntry: async (other) => other === handle,
    requestPermission: vi.fn(async () => 'granted' as const),
    createWritable: vi.fn(async () => ({ abort, close, write })),
  };
  return { handle, abort, close, write, externalChange: (value: string) => {
    data = new File([value], name, { lastModified: 0 });
  } };
}

function locks(available = true) {
  vi.stubGlobal('navigator', { locks: { request: async (
    _name: string, _options: unknown, callback: (lock: object | null) => Promise<unknown>,
  ) => callback(available ? {} : null) } });
}

afterEach(() => vi.unstubAllGlobals());

describe('工程文件', () => {
  it('原生文件输入可取消，也可接收上传的文件', async () => {
    const file = new File(['{"version":1,"wheels":[]}'], '轮司.json');
    const inputs = [[], [file]].map((files) => Object.assign(new EventTarget(), {
      files, click: vi.fn(), remove: vi.fn(),
    }));
    const append = vi.fn();
    vi.stubGlobal('document', { createElement: () => inputs[append.mock.calls.length], body: { append } });
    const cancelled = chooseProjectFile();
    inputs[0].dispatchEvent(new Event('cancel'));
    await expect(cancelled).resolves.toBeUndefined();

    const chosen = chooseProjectFile();
    inputs[1].dispatchEvent(new Event('change'));
    await expect(chosen).resolves.toBe(file);
    expect(append).toHaveBeenCalledWith(expect.objectContaining({ type: 'file' }));
  });

  it.each<Project>([
    project,
    {
      version: 3, wheels: project.wheels, facts: [{ id: 'docked', name: '已靠岸', scope: 'target' }],
      rules: [{ id: 'arrive', kind: 'set', itemId: '归航', factId: 'docked', value: true }],
      entities: [{ id: 'a', name: '小澄' }],
      flows: [
        { id: 'shift', name: '夜班', steps: [{ id: 'first', kind: 'call', flowId: 'return', targetId: 'a' }] },
        { id: 'return', name: '返航', steps: [{ id: 'last', kind: 'wheel', wheelId: '海岸' }] },
      ],
    },
    {
      version: 2, wheels: project.wheels, facts: [{ id: 'docked', name: '已靠岸' }],
      rules: [
        { id: 'arrive', kind: 'set', itemId: '归航', factId: 'docked', value: true },
        { id: 'once', kind: 'fact', itemId: '归航', factId: 'docked', mode: 'exclude' },
      ],
    },
  ])('第 $version 版工程写回再打开保留中文、顺序、标识、缺省权重与规则', async (data) => {
    locks();
    const { handle } = disk();
    await commitProjectFile(handle, projectBlob(data), undefined, () => false);
    const opened = await readProjectFile(await handle.getFile());
    expect(opened.project).toStrictEqual(data);
  });

  it('拒绝改名后的 pwh，不凭扩展名允许覆盖', async () => {
    locks();
    const { handle } = disk('pwh', '传统盘库.json');
    await expect(commitProjectFile(handle, projectBlob(project), undefined, () => true)).rejects.toThrow(/传统 \.pwh/);
    expect(await (await handle.getFile()).text()).toBe('pwh');
  });

  it('已有内容必须确认替换，取消后原件仍在', async () => {
    locks();
    const { handle } = disk('磁盘旧版');
    await expect(commitProjectFile(handle, projectBlob(project), undefined, () => false)).resolves.toBeUndefined();
    expect(await (await handle.getFile()).text()).toBe('磁盘旧版');
  });

  it('第一次授权写回也不会替换与导入内容不同的同名目标', async () => {
    locks();
    const imported = new File(['{"version":1,"wheels":[]}'], '轮司.json');
    const { origin } = await readProjectFile(imported);
    const { handle } = disk('外部新版');
    await expect(commitProjectFile(handle, projectBlob(project), origin, () => true)).rejects.toThrow(/同名目标/);
    expect(await (await handle.getFile()).text()).toBe('外部新版');
  });

  it('检测保存开始前的外部改动，即使大小和修改时间未变', async () => {
    locks();
    const { handle, externalChange } = disk();
    const binding = await commitProjectFile(handle, new Blob(['同长甲']), undefined, () => false);
    externalChange('同长乙');
    await expect(commitProjectFile(handle, projectBlob(project), binding, () => true)).rejects.toThrow(/外部修改/);
    expect(await (await handle.getFile()).text()).toBe('同长乙');
  });

  it('写入暂存流后再次检查，冲突时中止而非关闭提交', async () => {
    locks();
    const { handle, write, abort, externalChange } = disk();
    write.mockImplementationOnce(async () => { externalChange('外部新版'); });
    await expect(commitProjectFile(handle, projectBlob(project), undefined, () => true)).rejects.toThrow(/外部修改/);
    expect(abort).toHaveBeenCalledOnce();
    expect(await (await handle.getFile()).text()).toBe('外部新版');
  });

  it('关闭失败不报告已保存；另一标签持锁时不排队写入', async () => {
    locks();
    const { handle, close } = disk('磁盘旧版');
    close.mockRejectedValueOnce(new Error('关闭失败'));
    await expect(commitProjectFile(handle, projectBlob(project), undefined, () => true)).rejects.toThrow(/无法确认/);
    locks(false);
    await expect(commitProjectFile(handle, projectBlob(project), undefined, () => true)).rejects.toThrow(/另一标签页/);
    expect(await (await handle.getFile()).text()).toBe('磁盘旧版');
  });

  it('拒绝写入授权时保留磁盘文件', async () => {
    locks();
    const { handle } = disk('磁盘旧版');
    const denied = { ...handle, requestPermission: async () => 'denied' as const };
    await expect(commitProjectFile(denied, projectBlob(project), undefined, () => true)).rejects.toThrow(/授权被拒绝/);
    expect(await (await handle.getFile()).text()).toBe('磁盘旧版');
  });
});
