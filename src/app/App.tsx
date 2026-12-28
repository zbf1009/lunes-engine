// SPDX-License-Identifier: MPL-2.0

import { Disc3, Download, Ellipsis, FolderOpen, Library, Maximize, Plus, Save } from 'lucide-react';
import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  createRun, previewWheel, resolveWheel, startFlow, wheelNeedsTarget,
  type FlowCursor, type Project, type Wheel, type WheelItem,
} from '../core';
import { Editor } from './Editor';
import { FlowEditor } from './FlowEditor';
import { FlowHost } from './FlowHost';
import { TargetSelect } from './TargetSelect';
import { changeRules, forgetResult, removalPlan } from './ruleEditing';
import { Stage } from './Stage';
import { useProject } from './useProject';
import { newId, readWeight, wheelNumber, wheelTitle } from './wheelEditing';
import type { WeightInput } from './wheelEditing';

const WheelLibrary = lazy(() => import('./WheelLibrary').then(({ WheelLibrary }) => ({ default: WheelLibrary })));

class LibraryBoundary extends Component<{ children: ReactNode; onDismiss: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="app-file-notice app-error" role="alert">
      <span>盘库未能加载。请先保存工程，再重新载入页面。</span>
      <button type="button" className="app-button" onClick={this.props.onDismiss}>关闭提示</button>
    </div>;
  }
}

const initialProject: Project = {
  version: 1,
  wheels: [{
    id: 'demo-weather',
    title: '今夜海况',
    items: [
      { id: 'demo-clear', text: '晴朗', weight: 3 },
      { id: 'demo-fog', text: '薄雾', weight: 1 },
      { id: 'demo-rain', text: '急雨', weight: 1 },
      { id: 'demo-wind', text: '长风', weight: 1 },
      { id: 'demo-stars', text: '星夜', weight: 1 },
      { id: 'demo-storm', text: '风暴', weight: 0 },
    ],
  }],
};

export function App() {
  const { project, update, open, save, saveAs, download, recover, recoveries,
    status, notice, error, dismissError, writing } = useProject(initialProject);
  const [selection, setSelection] = useState<string>();
  const [view, setView] = useState<'stage' | 'editor' | 'flows'>('stage');
  const [flowId, setFlowId] = useState<string>();
  const [targetId, setTargetId] = useState<string>();
  const [entry, setEntry] = useState<FlowCursor>();
  const [audience, setAudience] = useState(false);
  const [busy, setBusy] = useState(false);
  const [library, setLibrary] = useState<'open' | 'closing'>();
  const libraryButton = useRef<HTMLButtonElement>(null);
  const restoreLibraryFocus = useRef(false);
  const [projectRevision, setProjectRevision] = useState(0);
  const [run, setRun] = useState(createRun);
  const [weightInputs, setWeightInputs] = useState<Map<string, WeightInput>>(() => new Map());
  const files = useRef<HTMLDivElement>(null);
  const audienceButton = useRef<HTMLButtonElement>(null);
  const restoreAudienceFocus = useRef(false);

  const selectedIndex = project.wheels.findIndex((wheel) => wheel.id === selection);
  const index = selectedIndex === -1 ? 0 : selectedIndex;
  const wheel = project.wheels[index];
  const invalid = [...weightInputs.values()].some((input) => !input.valid);
  const locked = busy || writing || !!entry;
  const blocked = locked || invalid;
  const editing = view === 'editor' && wheel !== undefined;
  const onStage = !editing && view !== 'flows';
  const preview = useMemo(() => onStage && !entry && wheel ? previewWheel(project, wheel, run, targetId) : undefined,
    [onStage, entry, project, wheel, run, targetId]);

  const exitAudience = useCallback(() => {
    restoreAudienceFocus.current = true;
    setAudience(false);
  }, []);

  useEffect(() => {
    if (!audience) {
      if (restoreAudienceFocus.current) {
        audienceButton.current?.focus();
        restoreAudienceFocus.current = false;
      }
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') exitAudience();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [audience, exitAudience]);

  useEffect(() => {
    if (!busy && !invalid && !entry) return;
    function stopUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', stopUnload);
    return () => window.removeEventListener('beforeunload', stopUnload);
  }, [busy, invalid, entry]);

  // 懒加载被取消或失败时还没有 Dialog，焦点由宿主归还。
  useLayoutEffect(() => {
    if (!library && restoreLibraryFocus.current) {
      libraryButton.current?.focus();
      restoreLibraryFocus.current = false;
    }
  }, [library]);

  function dismissLoad() {
    restoreLibraryFocus.current = true;
    setLibrary(undefined);
  }

  function editWheel(next: Wheel, base = project) {
    const wheels = base.wheels.slice();
    wheels[wheels.findIndex((entry) => entry.id === next.id)] = next;
    update({ ...base, wheels });
  }

  function setWeight(id: string, text: string) {
    const weight = readWeight(text);
    const valid = !Number.isNaN(weight);
    setWeightInputs((inputs) => new Map(inputs).set(id, { text, valid }));
    if (!valid || !wheel) return;
    const at = wheel.items.findIndex((item) => item.id === id);
    const item = wheel.items[at];
    if (item.weight === weight) return;
    const items = wheel.items.slice();
    items[at] = weight === undefined ? { id, text: item.text } : { ...item, weight };
    editWheel({ ...wheel, items });
  }

  function discardInvalid() {
    setWeightInputs((inputs) => new Map([...inputs].filter(([, input]) => input.valid)));
  }

  function select(id: string | undefined, page: typeof view) {
    setSelection(id);
    setWeightInputs(new Map());
    setView(page);
  }

  function addWheel(source?: Wheel) {
    const id = newId();
    const items: WheelItem[] = source ? source.items.map((item) => ({ ...item, id: newId() })) : [];
    update({ ...project, wheels: [...project.wheels, { id, title: source?.title ?? '', items }] });
    select(id, 'editor');
  }

  function deleteWheel(removed: Wheel) {
    const at = project.wheels.findIndex((entry) => entry.id === removed.id);
    const plan = removalPlan(project, removed);
    if (!window.confirm(`删除「${wheelTitle(removed)}」（${wheelNumber(removed, at)}）？\n${plan.impact || '此操作会从当前工程移除这个转盘。'}`)) return false;
    const wheels = project.wheels.filter((entry) => entry.id !== removed.id);
    update({ ...plan.project, wheels });
    setRun(forgetResult(run, removed.id));
    if (wheel?.id === removed.id) select((wheels[at] ?? wheels[at - 1])?.id, view);
    return true;
  }

  function removeItem(item: WheelItem) {
    const plan = removalPlan(project, wheel, item);
    if (plan.impact && !window.confirm(`删除「${item.text || '空白选项'}」？\n${plan.impact}`)) return;
    if (weightInputs.has(item.id)) {
      const next = new Map(weightInputs);
      next.delete(item.id);
      setWeightInputs(next);
    }
    editWheel({ ...wheel, items: wheel.items.filter((entry) => entry.id !== item.id) }, plan.project);
    setRun(forgetResult(run, wheel.id, item.id));
  }

  function editFlows(next: Extract<Project, { version: 3 }>) {
    if (next.entities.length < (project.entities?.length ?? 0)) {
      const remaining = new Set(next.entities.map((entity) => entity.id));
      if (targetId && !remaining.has(targetId)) setTargetId(undefined);
      const entityFacts = new Map(run.entityFacts);
      for (const id of entityFacts.keys()) if (!remaining.has(id)) entityFacts.delete(id);
      setRun({ ...run, entityFacts });
    }
    update(next);
  }

  function startRun() {
    setRun(createRun());
    setProjectRevision((revision) => revision + 1);
  }

  async function openFile(action = open) {
    files.current?.hidePopover();
    if (await action()) {
      select(undefined, 'stage');
      setFlowId(undefined);
      setTargetId(undefined);
      startRun();
    }
  }

  function saveFile(action: () => void) {
    files.current?.hidePopover();
    action();
  }

  const fileMessage = error || (writing ? '正在处理工程…' : status);

  return (
    <div className={onStage ? 'app-shell app-hosting' : 'app-shell'}>
      {!audience && <header className="app-header" inert={library === 'open'}>
        <span className="app-brand"><Disc3 aria-hidden="true" />轮司 <span>Lunes</span></span>
        <nav className="app-nav" aria-label="工作区">
          <button type="button" className="app-button" aria-current={onStage ? 'page' : undefined}
            disabled={blocked} onClick={() => select(wheel?.id, 'stage')}>舞台</button>
          <button type="button" className="app-button" aria-current={editing ? 'page' : undefined}
            disabled={locked || !wheel} onClick={() => setView('editor')}>编辑</button>
          <button type="button" className="app-button" aria-current={view === 'flows' ? 'page' : undefined}
            disabled={blocked} onClick={() => select(wheel?.id, 'flows')}>流程</button>
        </nav>
        <div className="app-header-actions">
          <button type="button" className="app-button app-header-tool" aria-label="盘库" title="盘库"
            ref={libraryButton} aria-haspopup="dialog" disabled={blocked} onClick={() => {
              files.current?.hidePopover();
              setLibrary('open');
            }}><Library aria-hidden="true" /><span>盘库</span></button>
          <button type="button" className="app-button app-header-tool app-wide-file" aria-label="打开工程" title="打开工程"
            disabled={blocked} onClick={() => { void openFile(); }}><FolderOpen aria-hidden="true" /><span>打开</span></button>
          <button type="button" className="app-button app-header-tool app-wide-file" aria-label="保存工程" title="保存工程"
            disabled={blocked} onClick={() => saveFile(save)}><Save aria-hidden="true" /><span>保存</span></button>
          <button type="button" className="app-button app-icon" aria-label="更多文件操作" title="更多文件操作"
            popoverTarget="app-files"><Ellipsis aria-hidden="true" /></button>
          <button type="button" className="app-button app-header-tool app-audience" ref={audienceButton}
            aria-label="观众画面" aria-describedby="app-audience-guide" title="观众画面 · 空格或点盘控制；Esc 或点右上角退出"
            disabled={!onStage || writing || !wheel} onClick={() => setAudience(true)}>
            <Maximize aria-hidden="true" /><span>观众画面</span>
          </button>
          <span className="app-visually-hidden" id="app-audience-guide">空格或点盘控制；Esc 或点右上角退出。</span>
        </div>
        <div className="app-file-options" id="app-files" popover="auto" ref={files}>
          <button type="button" className="app-button app-compact-file" disabled={blocked} onClick={() => { void openFile(); }}>
            <FolderOpen aria-hidden="true" /> 打开工程
          </button>
          <button type="button" className="app-button app-compact-file" disabled={blocked} onClick={() => saveFile(save)}>
            <Save aria-hidden="true" /> 保存工程
          </button>
          <button type="button" className="app-button" disabled={blocked} onClick={() => saveFile(saveAs)}>另存为</button>
          <button type="button" className="app-button" onClick={() => saveFile(download)}>
            <Download aria-hidden="true" /> 下载副本
          </button>
          <button type="button" className="app-button" disabled={blocked || run.results.size + run.facts.size + run.entityFacts.size === 0}
            onClick={() => {
              files.current?.hidePopover();
              if (window.confirm('重新开局？本局结果和事实将清空，工程里的转盘和规则不变。')) startRun();
            }}>重新开局</button>
          {recoveries.map((draft) => (
            <button key={draft.key} type="button" className="app-button" disabled={blocked}
              onClick={() => { void openFile(() => recover(draft)); }}>
              恢复副本 · {draft.name} · {new Date(draft.createdAt).toLocaleString()}
            </button>
          ))}
          {fileMessage && <p className={error ? 'app-error' : undefined}>{fileMessage}</p>}
        </div>
      </header>}
      {!audience && (error || notice) && (
        <div className={`app-file-notice${error ? ' app-error' : ''}`} role={error ? 'alert' : 'status'}>
          <span>{error || notice}</span>
          {error && <button type="button" className="app-button" onClick={dismissError}>关闭</button>}
        </div>
      )}
      <main className="app-main" inert={library === 'open' || (writing && !editing)}>
        {view === 'flows' && <FlowEditor project={project} run={run} onEdit={editFlows}
          selection={flowId} onSelect={setFlowId} targetId={targetId} onTarget={setTargetId}
          onBack={() => setView('stage')} onStart={(id, target) => {
            setEntry(startFlow(project, id, target));
            setView('stage');
          }} />}
        {onStage && <div className="app-stage" key={projectRevision}>
          {entry ? <FlowHost project={project} start={entry} run={run} audience={audience} busy={busy}
            onResolve={setRun} onBusyChange={setBusy} onExitAudience={exitAudience} onExit={() => setEntry(undefined)} />
          : wheel && preview ? <>
            {!audience && wheelNeedsTarget(project, wheel) && <div className="flow-host-bar" inert={busy}>
              {project.entities?.length ? <TargetSelect project={project} targetId={targetId} onTarget={setTargetId} /> :
                <button type="button" className="app-button" onClick={() => setView('flows')}>前往流程创建对象</button>}
            </div>}
            <Stage key={JSON.stringify([wheel.id, targetId])} wheel={wheel} preview={preview} audience={audience}
              onBusyChange={setBusy} onExitAudience={exitAudience} onDraw={() => {
                const next = resolveWheel(project, wheel, run, preview, Math.random(), targetId);
                setRun(next.run);
                return next.item;
              }} />
          </> : (
            <section className="app-empty" aria-labelledby="empty-title">
              <h1 id="empty-title">还没有转盘</h1>
              <p>新建一个转盘，添加选项后就能开始。</p>
              <button type="button" className="app-button app-button-primary" onClick={() => addWheel()}><Plus aria-hidden="true" /> 新建转盘</button>
            </section>
          )}
        </div>}
        {editing && (
          <Editor key={`${projectRevision}:${wheel.id}`} wheel={wheel} number={wheelNumber(wheel, index)} weightInputs={weightInputs}
            invalid={invalid} onEdit={editWheel} onWeightChange={setWeight} status={error ? '' : fileMessage}
            project={project} run={run} targetId={targetId} onTarget={setTargetId} onRulesChange={(rules, facts) => {
              const next = changeRules(project, run, rules, facts);
              update(next.project);
              setRun(next.run);
            }} onRemove={removeItem} onDiscardInvalid={discardInvalid} onBack={() => select(wheel.id, 'stage')} />
        )}
      </main>
      {library && <LibraryBoundary onDismiss={dismissLoad}>
        <Suspense fallback={<div className="app-file-notice" onKeyDown={(event) => {
          if (event.key === 'Escape') dismissLoad();
        }}>
          <span role="status">正在加载盘库…</span>
          <button type="button" className="app-button" autoFocus onClick={dismissLoad}>取消</button>
        </div>}>
          <WheelLibrary open={library === 'open'} returnFocus={libraryButton} wheels={project.wheels}
            selectedId={wheel?.id} onClose={() => setLibrary('closing')}
            onClosed={() => setLibrary((current) => current === 'closing' ? undefined : current)}
            onSelect={(id) => select(id, 'stage')} onCreate={() => addWheel()} onCopy={addWheel}
            onRename={(entry, title) => editWheel({ ...entry, title })} onDelete={deleteWheel} />
        </Suspense>
      </LibraryBoundary>}
    </div>
  );
}
