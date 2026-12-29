// SPDX-License-Identifier: MPL-2.0

import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Fact, Project, Rule, RunState, Stat, Wheel } from '../core';
import { readEffectNumber, ruleLocations, statValue } from './ruleEditing';
import { newId, wheelNumber, wheelTitle } from './wheelEditing';
import './rules.css';

export type ChangeRules = (rules: Rule[], facts: Fact[], stats?: Stat[]) => void;

type RuleProps = {
  project: Project;
  onChange: ChangeRules;
};

function valueLabel(entry: Fact | Stat, index: number, kind: '事实' | '数值') {
  return `${entry.name.trim() || `未命名${kind}`} · ${index + 1}${entry.scope === 'target' ? '（按对象）' : ''}`;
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
  gain: '结算时增减数值',
  extra: '结算后追加抽取',
  boost: '事实成立时临时调整权重',
};

const effects = {
  gain: {
    label: '增减量', inputMode: 'text',
    error: `请填非零整数，绝对值不超过 ${Number.MAX_SAFE_INTEGER}。`,
    hint: '每局从 0 开始。正数增加，负数扣减。',
  },
  extra: {
    label: '追加次数', inputMode: 'numeric',
    error: `请填 1 到 ${Number.MAX_SAFE_INTEGER} 之间的整数。`,
    hint: '用同一转盘和对象追加普通单抽。最多连续追加 32 次，超限时停止并提示。',
  },
  boost: {
    label: '权重倍率', inputMode: 'decimal',
    error: '请填大于 0 且不等于 1 的有限数，例如 0.5 或 2。',
    hint: '仅本项参与且权重大于 0 时生效。本盘下次正式有效结算时先消耗该事实，即使没抽中本项也会消耗。预览和作废不消耗。',
  },
} as const;

type Action = keyof typeof actions;

function actionOf(rule: Rule): Action {
  if (rule.kind === 'result') return rule.mode;
  if (rule.kind === 'set') return rule.value ? 'grant' : 'clear';
  if (rule.kind === 'fact') return rule.mode === 'require' ? 'needs' : 'blocks';
  return rule.kind;
}

function describe(project: Project, rule: Rule) {
  if (rule.kind === 'result') {
    const i = project.wheels.findIndex((wheel) => wheel.id === rule.sourceWheelId);
    const source = project.wheels[i];
    const j = source.items.findIndex((item) => item.id === rule.sourceItemId);
    const result = source.items[j].text.trim() || '空白选项';
    return `「${wheelTitle(source)}」(${wheelNumber(source, i)}) 最近一次抽中「${result}」(第 ${j + 1} 项) ${rule.mode === 'exclude' ? '时排除' : '才参与'}`;
  }
  if (rule.kind === 'extra') return `结算后用同一转盘和对象追加 ${rule.count} 次普通单抽`;
  if (rule.kind === 'gain') {
    const at = project.stats!.findIndex((stat) => stat.id === rule.statId);
    return `结算时「${valueLabel(project.stats![at], at, '数值')}」${rule.amount > 0 ? '+' : ''}${rule.amount}`;
  }
  const at = project.facts!.findIndex((fact) => fact.id === rule.factId);
  const label = valueLabel(project.facts![at], at, '事实');
  if (rule.kind === 'boost') return `「${label}」成立时权重 × ${rule.factor}，生效后本盘正式有效结算即消耗该事实`;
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
  const { wheels, facts = [], rules = [], stats = [] } = project;
  const [action, setAction] = useState<Action>(rule ? actionOf(rule) : 'exclude');
  const [sourceId, setSourceId] = useState(rule?.kind === 'result' ? rule.sourceWheelId : '');
  const [resultId, setResultId] = useState(rule?.kind === 'result' ? rule.sourceItemId : '');
  const [factId, setFactId] = useState(rule && 'factId' in rule ? rule.factId : facts[0]?.id ?? '');
  const [statId, setStatId] = useState(rule?.kind === 'gain' ? rule.statId : stats[0]?.id ?? '');
  const [numbers, setNumbers] = useState(() => ({
    gain: rule?.kind === 'gain' ? String(rule.amount) : '1',
    extra: rule?.kind === 'extra' ? String(rule.count) : '1',
    boost: rule?.kind === 'boost' ? String(rule.factor) : '2',
  }));
  const [name, setName] = useState('');
  const [personal, setPersonal] = useState(false);
  const [when, setWhen] = useState(rule?.kind === 'redraw' ? rule.when : true);
  const [remove, setRemove] = useState(rule?.kind === 'redraw' ? rule.remove : true);
  const fromResult = action === 'require' || action === 'exclude';
  const source = wheels.find((wheel) => wheel.id === sourceId);
  const effect = action === 'gain' || action === 'extra' || action === 'boost' ? action : undefined;
  const value = effect && readEffectNumber(effect, numbers[effect]);
  const invalid = effect && value === undefined;
  const kind = action === 'gain' ? '数值' : '事实';
  const entries = action === 'gain' ? stats : facts;
  const entryId = action === 'gain' ? statId : factId;
  const selected = entries.find((entry) => entry.id === entryId);
  const complete = fromResult ? source?.items.some((item) => item.id === resultId)
    : !invalid && (action === 'extra' || selected || name.trim());
  const duplicate = rules.some((entry) => {
    if (entry.id === rule?.id || entry.itemId !== itemId) return false;
    if (action === 'redraw') return entry.kind === 'redraw';
    if (action === 'boost') return entry.kind === 'boost' && entry.factId === factId;
    return (action === 'grant' || action === 'clear') && entry.kind === 'set' && entry.factId === factId;
  });

  function apply() {
    if (!complete || duplicate) return;
    const id = rule?.id ?? newId();
    let nextFacts = facts;
    let nextStats = project.stats;
    let nextRule: Rule;
    if (fromResult) {
      nextRule = { id, itemId, kind: 'result', sourceWheelId: sourceId, sourceItemId: resultId, mode: action };
    } else if (action === 'extra') {
      nextRule = { id, itemId, kind: 'extra', count: value! };
    } else {
      const target: Fact | Stat = selected ?? (personal ? { id: newId(), name: name.trim(), scope: 'target' } : { id: newId(), name: name.trim() });
      if (!selected) {
        if (action === 'gain') nextStats = [...stats, target];
        else nextFacts = [...facts, target];
      }
      if (action === 'gain') nextRule = { id, itemId, kind: 'gain', statId: target.id, amount: value! };
      else if (action === 'boost') nextRule = { id, itemId, kind: 'boost', factId: target.id, factor: value! };
      else if (action === 'redraw') nextRule = { id, itemId, kind: 'redraw', factId: target.id, when, remove };
      else if (action === 'grant' || action === 'clear') {
        nextRule = { id, itemId, kind: 'set', factId: target.id, value: action === 'grant' };
      } else nextRule = { id, itemId, kind: 'fact', factId: target.id, mode: action === 'needs' ? 'require' : 'exclude' };
    }
    onChange(rule ? rules.map((entry) => entry.id === rule.id ? nextRule : entry) : [...rules, nextRule], nextFacts, nextStats);
    onClose();
  }

  return <form className="rules-form" onSubmit={(event) => { event.preventDefault(); apply(); }}>
    <div className="rules-fields">
      <label>规则类型
        <select className="app-input" value={action} onChange={(event) => {
          const next = event.target.value as Action;
          if ((next === 'gain') !== (action === 'gain')) {
            setName('');
            setPersonal(false);
          }
          setAction(next);
        }}>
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
      </> : action !== 'extra' && <>
        <label>本局{kind}
          <select className="app-input" value={selected?.id ?? ''} onChange={(event) => {
            if (action === 'gain') setStatId(event.target.value);
            else setFactId(event.target.value);
          }}>
            {entries.map((entry, i) => <option key={entry.id} value={entry.id}>{valueLabel(entry, i, kind)}</option>)}
            <option value="">新建{kind}…</option>
          </select>
        </label>
        {!selected && <>
          <label>{kind}名<input className="app-input" placeholder={action === 'gain' ? '例如：补给' : '例如：持有信号旗'} value={name}
            onChange={(event) => setName(event.target.value)} /></label>
          <label>{kind}归属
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
      {effect && <label>{effects[effect].label}
        <input className="app-input" inputMode={effects[effect].inputMode} autoComplete="off" value={numbers[effect]}
          aria-invalid={invalid || undefined} aria-describedby="rule-effect-hint"
          onChange={(event) => setNumbers({ ...numbers, [effect]: event.target.value })} />
      </label>}
    </div>
    <div className="rules-line">
      {duplicate ? <span className="app-error" role="alert" id="rule-effect-hint">
        {action === 'redraw' ? '每项只能有一条作废规则，请修改原有规则。'
          : action === 'boost' ? '该选项已按这条事实调整权重，请修改原有倍率。' : '该选项已设置这条事实，请修改原有规则。'}
      </span> : effect ? <span id="rule-effect-hint" role="status" className={invalid ? 'app-error' : undefined}>
        {invalid ? effects[effect].error : effects[effect].hint}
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
    <p>单独转盘和运行流程时都执行本盘规则，临时转盘除外。抽前须满足全部参与条件。抽后作废的选项仍会揭晓，但不结算。</p>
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

type ValueProps = RuleProps & { run: RunState; targetId?: string };

function StatName({ label, stat, onRename }: { label: string; stat: Stat; onRename: (name: string) => void }) {
  const [draft, setDraft] = useState<string>();
  const name = draft?.trim();
  return <input className="app-input" aria-label={`${label}名`} value={draft ?? stat.name}
    placeholder="未命名数值" aria-invalid={name === '' || undefined}
    onChange={(event) => setDraft(event.target.value)}
    onKeyDown={(event) => {
      if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
      if (event.key === 'Escape') setDraft(undefined);
    }}
    onBlur={() => {
      if (name && name !== stat.name) onRename(name);
      setDraft(undefined);
    }} />;
}

function ValueList({ project, run, targetId, onChange, field }: ValueProps & { field: 'facts' | 'stats' }) {
  const entries = project[field]!;
  const rules = project.rules!;
  const isStat = field === 'stats';
  const kind = isStat ? '数值' : '事实';
  const [expanded, setExpanded] = useState<string>();
  const references = useMemo(() => {
    const byId = new Map<string, string[]>();
    for (const rule of rules) {
      const id = isStat ? (rule.kind === 'gain' ? rule.statId : undefined) : ('factId' in rule ? rule.factId : undefined);
      if (id === undefined) continue;
      const items = byId.get(id);
      if (items) items.push(rule.itemId);
      else byId.set(id, [rule.itemId]);
    }
    return byId;
  }, [rules, isStat]);

  function change(next: (Fact | Stat)[]) {
    if (isStat) onChange(rules, project.facts!, next);
    else onChange(rules, next);
  }

  return <details className="rules-facts">
    <summary>管理本局{kind}（{entries.length}）</summary>
    <p>改名会同步到所有引用处。删除前，请先移除引用该{kind}的规则。{isStat && '名称留空时，离开输入框将恢复原名。'}</p>
    {entries.map((entry, i) => {
      const uses = references.get(entry.id);
      const label = `第 ${i + 1} ${isStat ? '个数值' : '条事实'}`;
      const personal = entry.scope === 'target';
      const value = personal && !targetId ? '未指定对象' : isStat ? `本局 ${statValue(entry, run, targetId)}`
        : (personal ? run.entityFacts.get(targetId!) : run.facts)?.has(entry.id) ? '已成立' : '未成立';
      function replace(updated: Fact | Stat) {
        const next = entries.slice();
        next[i] = updated;
        change(next);
      }
      return <div key={entry.id}>
        <div className="rules-line rules-fact-row">
          <label className="rules-name">{i + 1}
            {isStat ? <StatName label={label} stat={entry} onRename={(name) => replace({ ...entry, name })} /> :
              <input className="app-input" aria-label={`${label}名`} placeholder="未命名事实" value={entry.name}
                onChange={(event) => replace({ ...entry, name: event.target.value })} />}
          </label>
          <select className="app-input" aria-label={`${label}归属`} value={entry.scope ?? 'shared'} onChange={(event) => {
            if (!window.confirm(`修改「${entry.name || `未命名${kind}`}」的归属？所有引用处都会改变，本局该${kind}的原有记录将清空。`)) return;
            replace(event.target.value === 'target' ? { ...entry, scope: 'target' } : { id: entry.id, name: entry.name });
          }}>
            <option value="shared">全局共享</option><option value="target">按对象记录</option>
          </select>
          <span>{value} · {uses ? <button type="button" className="rules-uses" aria-expanded={expanded === entry.id}
            aria-label={`${label}引用：${uses.length} 条规则`} onClick={() => setExpanded(expanded === entry.id ? undefined : entry.id)}>
            {uses.length} 条规则</button> : '0 条规则'}</span>
          <button type="button" className="app-button app-icon app-danger" disabled={!!uses} aria-label={`删除${label}`}
            onClick={() => change(entries.filter((other) => other.id !== entry.id))}><Trash2 aria-hidden="true" /></button>
        </div>
        {uses && expanded === entry.id && <p className="rules-locations">引用选项：{ruleLocations(project, new Set(uses)).join('、')}</p>}
      </div>;
    })}
  </details>;
}

export function RuleValues(props: ValueProps) {
  return <>
    {!!props.project.facts?.length && <ValueList {...props} field="facts" />}
    {!!props.project.stats?.length && <ValueList {...props} field="stats" />}
  </>;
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
      if (rule.kind === 'fact' || rule.kind === 'redraw' || rule.kind === 'boost') conditions.add(rule.factId);
    }
  }
  return <div className="rules-preview">
    <p>只模拟下列前提，不会旋转、消耗事实或改变本局。结束预览后恢复。</p>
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
        {valueLabel(fact, i, '事实')}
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
