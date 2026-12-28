// SPDX-License-Identifier: MPL-2.0

import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Fact, Project, Rule, RunState, Wheel } from '../core';
import { newId, wheelNumber, wheelTitle } from './wheelEditing';
import './rules.css';

export type ChangeRules = (rules: Rule[], facts: Fact[]) => void;

type RuleProps = {
  project: Project;
  onChange: ChangeRules;
};

function factLabel(fact: Fact, index: number) {
  return `${fact.name.trim() || '未命名事实'} · ${index + 1}${fact.scope === 'target' ? '（按对象）' : ''}`;
}

function ResultOptions({ source }: { source: Wheel }) {
  return source.items.map((item, i) => <option key={item.id} value={item.id}>
    {item.text.trim() || '空白选项'} · 第 {i + 1} 项
  </option>);
}

const actions = {
  exclude: '当结果是…时排除',
  require: '只有结果是…才参与',
  needs: '事实成立才参与',
  blocks: '事实成立时排除',
  redraw: '抽后作废',
  grant: '结算时让事实成立',
  clear: '结算时解除事实',
};

type Action = keyof typeof actions;

function actionOf(rule: Rule): Action {
  if (rule.kind === 'result') return rule.mode;
  if (rule.kind === 'redraw') return 'redraw';
  if (rule.kind === 'set') return rule.value ? 'grant' : 'clear';
  return rule.mode === 'require' ? 'needs' : 'blocks';
}

function describe(project: Project, rule: Rule) {
  if (rule.kind === 'result') {
    const i = project.wheels.findIndex((wheel) => wheel.id === rule.sourceWheelId);
    const source = project.wheels[i];
    const j = source.items.findIndex((item) => item.id === rule.sourceItemId);
    const result = source.items[j].text.trim() || '空白选项';
    return `「${wheelTitle(source)}」(${wheelNumber(source, i)}) 最近一次抽中「${result}」(第 ${j + 1} 项) ${rule.mode === 'exclude' ? '时排除' : '才参与'}`;
  }
  const at = project.facts!.findIndex((fact) => fact.id === rule.factId);
  const label = factLabel(project.facts![at], at);
  if (rule.kind === 'redraw') {
    return `「${label}」${rule.when ? '成立' : '不成立'}时抽后作废，${rule.remove ? '本次移除并补抽' : '放回重抽'}`;
  }
  return `${actions[actionOf(rule)]}：${label}`;
}

function RuleForm({ project, itemId, rule, onChange, onClose }: RuleProps & {
  itemId: string;
  rule?: Rule;
  onClose: () => void;
}) {
  const { wheels, facts = [], rules = [] } = project;
  const [action, setAction] = useState<Action>(rule ? actionOf(rule) : 'exclude');
  const [sourceId, setSourceId] = useState(rule?.kind === 'result' ? rule.sourceWheelId : '');
  const [resultId, setResultId] = useState(rule?.kind === 'result' ? rule.sourceItemId : '');
  const [factId, setFactId] = useState(rule && rule.kind !== 'result' ? rule.factId : facts[0]?.id ?? '');
  const [name, setName] = useState('');
  const [personal, setPersonal] = useState(false);
  const [when, setWhen] = useState(rule?.kind === 'redraw' ? rule.when : true);
  const [remove, setRemove] = useState(rule?.kind === 'redraw' ? rule.remove : true);
  const fromResult = action === 'require' || action === 'exclude';
  const source = wheels.find((wheel) => wheel.id === sourceId);
  const fact = facts.find((entry) => entry.id === factId);
  const complete = fromResult ? source?.items.some((item) => item.id === resultId) : fact || name.trim();
  const duplicate = action === 'redraw'
    ? rules.some((entry) => entry.id !== rule?.id && entry.itemId === itemId && entry.kind === 'redraw')
    : (action === 'grant' || action === 'clear') && fact && rules.some((entry) =>
      entry.id !== rule?.id && entry.itemId === itemId && entry.kind === 'set' && entry.factId === fact.id);

  function apply() {
    if (!complete || duplicate) return;
    const id = rule?.id ?? newId();
    let nextFacts = facts;
    let nextRule: Rule;
    if (fromResult) {
      nextRule = { id, itemId, kind: 'result', sourceWheelId: sourceId, sourceItemId: resultId, mode: action };
    } else {
      const target: Fact = fact ?? (personal ? { id: newId(), name: name.trim(), scope: 'target' } : { id: newId(), name: name.trim() });
      if (!fact) nextFacts = [...facts, target];
      if (action === 'redraw') nextRule = { id, itemId, kind: 'redraw', factId: target.id, when, remove };
      else if (action === 'grant' || action === 'clear') {
        nextRule = { id, itemId, kind: 'set', factId: target.id, value: action === 'grant' };
      } else nextRule = { id, itemId, kind: 'fact', factId: target.id, mode: action === 'needs' ? 'require' : 'exclude' };
    }
    onChange(rule ? rules.map((entry) => entry.id === rule.id ? nextRule : entry) : [...rules, nextRule], nextFacts);
    onClose();
  }

  return <form className="rules-form" onSubmit={(event) => { event.preventDefault(); apply(); }}>
    <div className="rules-fields">
      <label>规则类型
        <select className="app-input" value={action} onChange={(event) => setAction(event.target.value as Action)}>
          {Object.entries(actions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      {fromResult ? <>
        <label>来源转盘
          <select className="app-input" value={source?.id ?? ''} onChange={(event) => {
            setSourceId(event.target.value);
            setResultId('');
          }}>
            <option value="" disabled>选择转盘</option>
            {wheels.map((wheel, i) => <option key={wheel.id} value={wheel.id} disabled={!wheel.items.length}>
              {wheelTitle(wheel)} · {wheelNumber(wheel, i)}
            </option>)}
          </select>
        </label>
        <label>最近一次有效结果
          <select className="app-input" value={complete ? resultId : ''} disabled={!source}
            onChange={(event) => setResultId(event.target.value)}>
            <option value="" disabled>选择选项</option>
            {source && <ResultOptions source={source} />}
          </select>
        </label>
      </> : <>
        <label>本局事实
          <select className="app-input" value={fact?.id ?? ''} onChange={(event) => setFactId(event.target.value)}>
            {facts.map((entry, i) => <option key={entry.id} value={entry.id}>{factLabel(entry, i)}</option>)}
            <option value="">新建事实…</option>
          </select>
        </label>
        {!fact && <>
          <label>事实名<input className="app-input" placeholder="例如：持有信号旗" value={name}
            onChange={(event) => setName(event.target.value)} /></label>
          <label>事实归属
            <select className="app-input" value={personal ? 'target' : 'shared'}
              onChange={(event) => setPersonal(event.target.value === 'target')}>
              <option value="shared">全局共享</option><option value="target">按对象记录</option>
            </select>
          </label>
        </>}
        {action === 'redraw' && <>
          <label>作废条件
            <select className="app-input" value={when ? 'yes' : 'no'} onChange={(event) => setWhen(event.target.value === 'yes')}>
              <option value="yes">事实成立时</option><option value="no">事实不成立时</option>
            </select>
          </label>
          <label>作废后
            <select className="app-input" value={remove ? 'remove' : 'return'} onChange={(event) => setRemove(event.target.value === 'remove')}>
              <option value="remove">移除本项并补抽</option><option value="return">放回本项并重抽</option>
            </select>
          </label>
        </>}
      </>}
    </div>
    <div className="rules-line">
      {duplicate ? <span className="app-error" role="alert">
        {action === 'redraw' ? '每项只能有一条作废规则，请修改原有规则。' : '该选项已设置这条事实，请修改原有规则。'}
      </span> : <span>
        {fromResult ? `还没转过来源盘时，${action === 'require' ? '不参与' : '不排除'}。` : '新局所有事实均不成立。'}
        {action === 'redraw' && (remove ? '移除仅限本次判定。' : '放回后可能再次抽中本项。')}
      </span>}
      <button type="button" className="app-button" onClick={onClose}>取消</button>
      <button type="submit" className="app-button app-button-primary" disabled={!complete || duplicate}>
        {rule ? '应用修改' : '添加规则'}
      </button>
    </div>
  </form>;
}

export function ItemRules({ project, itemId, rules, onChange }: RuleProps & { itemId: string; rules: Rule[] }) {
  const [editing, setEditing] = useState<string | null>(rules.length ? null : '');
  const current = rules.find((rule) => rule.id === editing);
  return <div className="rules-panel">
    <p>作品规则 · 所有使用此盘的地方生效。抽前须满足全部参与条件。抽后作废的选项仍会揭晓，但不结算。</p>
    {rules.map((rule) => <div className="rules-line" key={rule.id}>
      <span>{describe(project, rule)}</span>
      <button type="button" className="app-button app-icon" aria-label="修改规则" title="修改规则"
        onClick={() => setEditing(rule.id)}><Pencil aria-hidden="true" /></button>
      <button type="button" className="app-button app-icon app-danger" aria-label="删除规则" title="删除规则"
        onClick={() => {
          onChange(project.rules!.filter((entry) => entry.id !== rule.id), project.facts!);
          setEditing(null);
        }}><Trash2 aria-hidden="true" /></button>
    </div>)}
    {editing === '' || current ? <RuleForm key={editing} project={project} rule={current} itemId={itemId}
      onChange={onChange} onClose={() => setEditing(null)} /> :
      <button type="button" className="app-button" onClick={() => setEditing('')}><Plus aria-hidden="true" />添加规则</button>}
  </div>;
}

export function FactList({ project, run, targetId, onChange }: RuleProps & { run: RunState; targetId?: string }) {
  if (!project.facts?.length) return null;
  const { facts, rules } = project;
  const references = new Map<string, number>();
  for (const rule of rules) {
    if (rule.kind !== 'result') references.set(rule.factId, (references.get(rule.factId) ?? 0) + 1);
  }
  return <details className="rules-facts">
    <summary>管理本局事实（{facts.length}）</summary>
    <p>改名会同步到所有引用处。删除前，请先移除引用该事实的规则。</p>
    {facts.map((fact, i) => {
      const uses = references.get(fact.id) ?? 0;
      const present = fact.scope === 'target' ? targetId && run.entityFacts.get(targetId)?.has(fact.id) : run.facts.has(fact.id);
      return <div className="rules-line rules-fact-row" key={fact.id}>
        <label className="rules-name">{i + 1}<input className="app-input" aria-label={`第 ${i + 1} 条事实名`}
          placeholder="未命名事实" value={fact.name} onChange={(event) => {
            const next = facts.slice();
            next[i] = { ...fact, name: event.target.value };
            onChange(rules, next);
          }} /></label>
        <select className="app-input" aria-label={`第 ${i + 1} 条事实归属`} value={fact.scope ?? 'shared'} onChange={(event) => {
          if (!window.confirm(`修改「${fact.name || '未命名事实'}」的归属？所有引用处都会改变，本局这条事实的原有记录将清空。`)) return;
          const next = facts.slice();
          next[i] = event.target.value === 'target' ? { ...fact, scope: 'target' } : { id: fact.id, name: fact.name };
          onChange(rules, next);
        }}>
          <option value="shared">全局共享</option><option value="target">按对象记录</option>
        </select>
        <span>{fact.scope === 'target' && !targetId ? '未指定对象' : present ? '已成立' : '未成立'} · {uses} 条规则</span>
        <button type="button" className="app-button app-icon app-danger" disabled={uses > 0} aria-label={`删除第 ${i + 1} 条事实`}
          onClick={() => onChange(rules, facts.filter((entry) => entry.id !== fact.id))}><Trash2 aria-hidden="true" /></button>
      </div>;
    })}
  </details>;
}

export function PreviewInputs({ project, groups, run, targetId, onChange }: {
  project: Project;
  targetId?: string;
  groups: ReadonlyMap<string, Rule[]>;
  run: RunState;
  onChange: (run: RunState) => void;
}) {
  const sources = new Set<string>();
  const conditions = new Set<string>();
  for (const rules of groups.values()) {
    for (const rule of rules) {
      if (rule.kind === 'result') sources.add(rule.sourceWheelId);
      if (rule.kind === 'fact' || rule.kind === 'redraw') conditions.add(rule.factId);
    }
  }
  return <div className="rules-preview">
    <p>只模拟下列前提，不会旋转或改变本局。结束预览后恢复。</p>
    <div className="rules-fields">
      {project.wheels.map((wheel, i) => sources.has(wheel.id) && <label key={wheel.id}>
        {wheelTitle(wheel)} · {wheelNumber(wheel, i)}
        <select className="app-input" value={run.results.get(wheel.id) ?? ''} onChange={(event) => {
          const results = new Map(run.results);
          if (event.target.value) results.set(wheel.id, event.target.value);
          else results.delete(wheel.id);
          onChange({ ...run, results });
        }}>
          <option value="">尚未判定</option>
          <ResultOptions source={wheel} />
        </select>
      </label>)}
      {project.facts?.map((fact, i) => conditions.has(fact.id) && <label key={fact.id}>
        {factLabel(fact, i)}
        {fact.scope === 'target' && !targetId ? <span>请先选择当前对象</span> :
          <select className="app-input" value={(fact.scope === 'target' ? run.entityFacts.get(targetId!) : run.facts)?.has(fact.id) ? 'yes' : 'no'}
            onChange={(event) => {
              const facts = new Set(fact.scope === 'target' ? run.entityFacts.get(targetId!) : run.facts);
              if (event.target.value === 'yes') facts.add(fact.id);
              else facts.delete(fact.id);
              onChange(fact.scope === 'target'
                ? { ...run, entityFacts: new Map(run.entityFacts).set(targetId!, facts) }
                : { ...run, facts });
            }}>
            <option value="no">未成立</option><option value="yes">已成立</option>
          </select>}
      </label>)}
    </div>
  </div>;
}
