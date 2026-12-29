// SPDX-License-Identifier: MPL-2.0

import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flowProblem, type Flow, type FlowStep, type Project, type RunState } from '../core';
import { readChoiceCount, statValue } from './ruleEditing';
import { entityLabel, TargetSelect } from './TargetSelect';
import { newId, wheelNumber, wheelTitle } from './wheelEditing';
import './flowEditor.css';

type FlowProject = Extract<Project, { version: 3 }>;

interface FlowEditorProps {
  project: Project;
  run: RunState;
  onEdit: (project: FlowProject) => void;
  onStart: (flowId: string, targetId?: string) => void;
  selection?: string;
  onSelect: (flowId: string | undefined) => void;
  targetId?: string;
  onTarget: (id: string | undefined) => void;
  onBack: () => void;
}

function flowLabel(flow: Flow, index: number) {
  return `${flow.name.trim() || '未命名流程'} · 第 ${index + 1} 个`;
}

function callSites(flows: Flow[], selectedId?: string) {
  const callers: string[] = [];
  const targets = new Map<string, string[]>();
  flows.forEach((flow, i) => {
    flow.steps.forEach((step, j) => {
      if (step.kind !== 'call' || (step.flowId !== selectedId && !step.targetId)) return;
      const location = `「${flowLabel(flow, i)}」第 ${j + 1} 步`;
      if (step.flowId === selectedId) callers.push(location);
      if (step.targetId) {
        const uses = targets.get(step.targetId);
        if (uses) uses.push(location);
        else targets.set(step.targetId, [location]);
      }
    });
  });
  return { callers, targets };
}

function ChoiceCount({ row, count, onChange }: { row: number; count: number; onChange: (count: number) => void }) {
  const [draft, setDraft] = useState<string>();
  const next = draft === undefined ? count : readChoiceCount(draft);
  const invalid = next === undefined;
  return <>
    <label className="flow-field flow-count">
      <span>抽取数量</span>
      <input className="app-input" inputMode="numeric" autoComplete="off" aria-label={`第 ${row} 步抽取数量`}
        aria-invalid={invalid || undefined} aria-describedby={`choice-note-${row}`} value={draft ?? count}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
          if (event.key === 'Escape') setDraft(undefined);
        }}
        onBlur={() => {
          // 整次输入有效才提交，避免把无效小数或超大整数的前几位写回工程。
          if (next !== undefined && next !== count) onChange(next);
          setDraft(undefined);
        }} />
    </label>
    <span className={`flow-choice-note${invalid ? ' app-error' : ''}`} role="status" id={`choice-note-${row}`}>
      {invalid ? `请输入 2 到 ${Number.MAX_SAFE_INTEGER} 之间的整数。离开输入框将恢复为 ${count}。`
        : '不放回抽取，选定后只结算其中一项。'}
    </span>
  </>;
}

function FlowSteps({ flow, project, onChange }: {
  flow: Flow;
  project: FlowProject;
  onChange: (steps: FlowStep[]) => void;
}) {
  const { steps } = flow;
  const { wheels, flows, entities } = project;
  const [addedId, setAddedId] = useState<string>();

  function add(kind: FlowStep['kind']) {
    const id = newId();
    setAddedId(id);
    onChange([...steps, kind === 'wheel' ? { id, kind, wheelId: '' } : { id, kind, flowId: '' }]);
  }

  function change(index: number, step: FlowStep) {
    const next = steps.slice();
    next[index] = step;
    onChange(next);
  }

  function move(from: number, to: number) {
    const next = steps.slice();
    [next[from], next[to]] = [next[to], next[from]];
    onChange(next);
  }

  return <div className="app-editor-options">
    <h2>流程步骤 <span>{steps.length}</span></h2>
    <p>按顺序执行。子流程结束后，回到原来的对象，继续下一步。</p>
    <ol className="app-editor-list">
      {steps.map((step, i) => {
        const row = i + 1;
        return <li key={step.id} className="flow-step app-editor-row">
          <span className="app-editor-index" aria-hidden="true">{row}</span>
          {step.kind === 'wheel' ? <>
            <label className="flow-field">
              <span>转盘</span>
              <select className="app-input" aria-label={`第 ${row} 步转盘`} value={step.wheelId} autoFocus={addedId === step.id}
                onChange={(event) => change(i, { ...step, wheelId: event.target.value })}>
                <option value="">{wheels.length ? '选择转盘' : '待补，请先在盘库新建转盘'}</option>
                {wheels.map((wheel, j) => <option key={wheel.id} value={wheel.id}>
                  {wheelTitle(wheel)} · {wheelNumber(wheel, j)}
                </option>)}
              </select>
            </label>
            <label className="flow-field flow-mode">
              <span>抽取方式</span>
              <select className="app-input" aria-label={`第 ${row} 步抽取方式`} value={step.choose === undefined ? 'single' : 'choose'}
                onChange={(event) => {
                  const next = { ...step };
                  if (event.target.value === 'choose') next.choose = 3;
                  else delete next.choose;
                  change(i, next);
                }}>
                <option value="single">普通单抽</option>
                <option value="choose">不放回抽 N 选一</option>
              </select>
            </label>
            {step.choose !== undefined && <ChoiceCount row={row} count={step.choose}
              onChange={(choose) => change(i, { ...step, choose })} />}
          </> : <>
            <label className="flow-field">
              <span>调用流程</span>
              <select className="app-input" aria-label={`第 ${row} 步调用流程`} value={step.flowId} autoFocus={addedId === step.id}
                onChange={(event) => change(i, { ...step, flowId: event.target.value })}>
                <option value="">选择流程</option>
                {flows.map((entry, j) => <option key={entry.id} value={entry.id}>{flowLabel(entry, j)}</option>)}
              </select>
            </label>
            <label className="flow-field">
              <span>子流程对象</span>
              <select className="app-input" aria-label={`第 ${row} 步子流程对象`}
                value={step.targetId === undefined ? '' : `:${step.targetId}`}
                onChange={(event) => {
                  // 省略表示继承。固定对象的值统一加前缀，保留空 ID 表示待补。
                  const next = { ...step };
                  if (event.target.value) next.targetId = event.target.value.slice(1);
                  else delete next.targetId;
                  change(i, next);
                }}>
                <option value="">继承当前对象</option>
                <option value=":">待指定对象</option>
                {entities.map((entry, j) => <option key={entry.id} value={`:${entry.id}`}>{entityLabel(entry, j)}</option>)}
              </select>
            </label>
          </>}
          <div className="app-editor-row-actions">
            <button type="button" className="app-button app-icon" title="上移" aria-label={`上移第 ${row} 步`}
              disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp aria-hidden="true" /></button>
            <button type="button" className="app-button app-icon" title="下移" aria-label={`下移第 ${row} 步`}
              disabled={i === steps.length - 1} onClick={() => move(i, i + 1)}><ArrowDown aria-hidden="true" /></button>
            <button type="button" className="app-button app-icon app-danger" title="删除" aria-label={`删除第 ${row} 步`}
              onClick={() => {
                if (window.confirm(`删除第 ${row} 步？\n只移除这一步，不删除引用的转盘、流程或对象。`)) {
                  onChange(steps.filter((entry) => entry.id !== step.id));
                }
              }}><Trash2 aria-hidden="true" /></button>
          </div>
        </li>;
      })}
    </ol>
    <div className="flow-add">
      <button type="button" className="app-button app-button-outline app-editor-add" onClick={() => add('wheel')}>
        <Plus aria-hidden="true" />添加转盘步骤
      </button>
      <button type="button" className="app-button app-button-outline app-editor-add" onClick={() => add('call')}>
        <Plus aria-hidden="true" />添加调用步骤
      </button>
    </div>
  </div>;
}

export function FlowEditor({ project, run, onEdit, onStart, selection, onSelect, targetId, onTarget, onBack }: FlowEditorProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const [addedId, setAddedId] = useState<string>();
  const { wheels, rules = [], facts = [], flows = [], entities = [] } = project;
  const index = Math.max(0, flows.findIndex((entry) => entry.id === selection));
  const flow = flows[index];
  const { callers, targets } = useMemo(() => callSites(flows, flow?.id), [flows, flow?.id]);
  const problem = flow && flowProblem(project, flow.id, targetId);
  const held = targetId && run.entityFacts.get(targetId);
  const names: string[] = [];
  if (held) facts.forEach((fact, i) => {
    if (fact.scope === 'target' && held.has(fact.id)) names.push(`${fact.name.trim() || '未命名事实'} · ${i + 1}`);
  });

  function edit(patch: Partial<Pick<FlowProject, 'flows' | 'entities'>>) {
    onEdit({ ...project, version: 3, wheels, rules, facts, flows, entities, ...patch });
  }

  function updateFlow(next: Flow) {
    const updated = flows.slice();
    updated[index] = next;
    edit({ flows: updated });
  }

  function addFlow() {
    const id = newId();
    setAddedId(id);
    edit({ flows: [...flows, { id, name: '', steps: [] }] });
    onSelect(id);
  }

  function deleteFlow() {
    if (!window.confirm(`删除「${flowLabel(flow, index)}」？\n将一并删除其中的 ${flow.steps.length} 个步骤，保留引用的转盘、流程和对象。`)) return;
    const rest = flows.filter((entry) => entry.id !== flow.id);
    edit({ flows: rest });
    onSelect((rest[index] ?? rest[index - 1])?.id);
  }

  return <section className="app-editor flow-editor" aria-labelledby="flow-editor-title">
    <div className="app-editor-heading">
      <h1 id="flow-editor-title" tabIndex={-1} ref={heading}>编辑流程</h1>
      <button type="button" className="app-button app-button-outline" onClick={onBack}>
        <ArrowLeft aria-hidden="true" />返回舞台
      </button>
    </div>
    <div className="flow-line">
      <label className="flow-field">
        <span>当前流程</span>
        <select className="app-input" disabled={!flow} value={flow?.id ?? ''}
          onChange={(event) => { setAddedId(undefined); onSelect(event.target.value); }}>
          {!flow && <option value="">还没有流程</option>}
          {flows.map((entry, i) => <option key={entry.id} value={entry.id}>{flowLabel(entry, i)}</option>)}
        </select>
      </label>
      <button type="button" className="app-button app-button-outline" onClick={addFlow}>
        <Plus aria-hidden="true" />新建流程
      </button>
    </div>
    {flow && project.version === 3 && <>
      <div className="flow-line">
        <label className="flow-field">
          <span>流程名称</span>
          <input key={flow.id} className="app-input" autoFocus={addedId === flow.id} value={flow.name} placeholder="未命名流程"
            onChange={(event) => updateFlow({ ...flow, name: event.target.value })} />
        </label>
        <button type="button" className="app-button app-danger" disabled={callers.length > 0} onClick={deleteFlow}>
          <Trash2 aria-hidden="true" />删除流程
        </button>
      </div>
      {callers.length > 0 && <div className="app-editor-note">修改会影响以下调用处，删除前请先解除调用：{callers.join('、')}。</div>}
      <FlowSteps key={flow.id} project={project} flow={flow} onChange={(steps) => updateFlow({ ...flow, steps })} />
    </>}
    <div className="app-editor-options">
      <h2>运行流程</h2>
      <div className="flow-line">
        <TargetSelect project={project} targetId={targetId} onTarget={onTarget} />
        <button type="button" className="app-button app-button-primary" disabled={!flow || !!problem}
          onClick={() => onStart(flow.id, targetId)}>开始流程</button>
      </div>
      <div className="app-editor-note" role="status">
        {targetId ? `本局持有的事实：${names.join('、') || '暂无'}` : '未指定对象。涉及按对象记录的事实或数值时，需要指定对象。'}
        {!!project.stats?.length && <div>本局数值：{project.stats.map((stat, i) =>
          `${stat.name.trim() || '未命名数值'} · ${i + 1}（${stat.scope === 'target' ? '按对象' : '共享'}）${statValue(stat, run, targetId) ?? '未指定对象'}`
        ).join('、')}</div>}
      </div>
      {problem && <div className="app-editor-note app-error" role="status">{problem}</div>}
    </div>
    <div className="app-editor-options">
      <h2>工程对象 <span>{entities.length}</span></h2>
      <p>单独转盘或开始流程时可以选择对象，也可以为某次子流程调用固定对象。改名会同步到所有引用处。</p>
      {entities.map((entity, i) => {
        const uses = targets.get(entity.id);
        return <div key={entity.id}>
          <div className="flow-line">
            <label className="flow-field">
              <span>第 {i + 1} 个对象</span>
              <input className="app-input" autoFocus={addedId === entity.id} value={entity.name} placeholder="未命名对象"
                onChange={(event) => {
                  const next = entities.slice();
                  next[i] = { ...entity, name: event.target.value };
                  edit({ entities: next });
                }} />
            </label>
            <button type="button" className="app-button app-icon app-danger" title="删除对象" aria-label={`删除第 ${i + 1} 个对象`}
              disabled={!!uses} onClick={() => {
                if (window.confirm(`删除「${entityLabel(entity, i)}」？\n将同时清除该对象本局的事实和数值，不影响其他对象。`)) {
                  edit({ entities: entities.filter((entry) => entry.id !== entity.id) });
                }
              }}><Trash2 aria-hidden="true" /></button>
          </div>
          {uses && <div className="app-editor-note">删除前请先更改以下步骤的对象：{uses.join('、')}。</div>}
        </div>;
      })}
      <button type="button" className="app-button app-button-outline app-editor-add" onClick={() => {
        const id = newId();
        setAddedId(id);
        edit({ entities: [...entities, { id, name: '' }] });
      }}><Plus aria-hidden="true" />新建对象</button>
    </div>
  </section>;
}
