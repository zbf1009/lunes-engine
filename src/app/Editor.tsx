// SPDX-License-Identifier: MPL-2.0

import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { analyze } from '../core';
import type { Wheel } from '../core';
import { formatProbability } from './formatProbability';
import { newId } from './wheelEditing';
import type { WeightInput } from './wheelEditing';

const unavailable = {
  empty: '转盘还没有选项，添加选项后即可计算概率。',
  invalid: '权重无效或相差过大，无法可靠判定。请检查输入或缩小权重差距。',
  zero: '所有选项的权重都是 0，转盘无法抽取。请给至少一项设置大于 0 的权重。',
} as const;

interface EditorProps {
  wheel: Wheel;
  number: string;
  weightInputs: ReadonlyMap<string, WeightInput>;
  invalid: boolean;
  onEdit: (wheel: Wheel) => void;
  onWeightChange: (id: string, text: string) => void;
  onRemove: (id: string) => void;
  onDiscardInvalid: () => void;
  onBack: () => void;
  status: string;
}

export function Editor({ wheel, number, weightInputs, invalid, onEdit, onWeightChange, onRemove,
  onDiscardInvalid, onBack, status }: EditorProps) {
  const [addedId, setAddedId] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const { items } = wheel;
  const analysis = invalid ? { ok: false, reason: 'invalid' } as const : analyze(items);

  function addItem() {
    const id = newId();
    setAddedId(id);
    onEdit({ ...wheel, items: [...items, { id, text: '' }] });
  }

  function moveItem(from: number, to: number) {
    const next = items.slice();
    [next[from], next[to]] = [next[to], next[from]];
    onEdit({ ...wheel, items: next });
  }

  return (
    <section className="app-editor" aria-labelledby="editor-title">
      <div className="app-editor-heading">
        <div>
          <h1 id="editor-title" tabIndex={-1} ref={heading}>编辑转盘</h1>
          <p>{number}</p>
        </div>
        <button type="button" className="app-button app-button-outline" disabled={invalid} onClick={onBack}>
          <ArrowLeft aria-hidden="true" /> 回到舞台
        </button>
      </div>

      <label className="app-editor-title">
        <span>转盘标题</span>
        <input className="app-input" value={wheel.title} placeholder="未命名转盘"
          onChange={(event) => onEdit({ ...wheel, title: event.target.value })} />
      </label>

      <div className="app-editor-options">
        <h2>转盘选项 <span>{items.length}</span></h2>
        <p id="weight-guide">权重留空按 1 计算，填 0 则不参与抽取。选项文字可以手动换行。</p>
        {items.length > 0 && <div className="app-editor-cols app-editor-labels" aria-hidden="true">
          <span /> <span>选项文字</span> <span>权重</span> <span>实际概率</span> <span>操作</span>
        </div>}
        <ol className="app-editor-list">
          {items.map((item, index) => {
            const input = weightInputs.get(item.id);
            const inputInvalid = input?.valid === false;
            const row = index + 1;
            const probability = analysis.ok ? analysis.probabilities[index] : undefined;
            return (
              <li className="app-editor-cols app-editor-row" key={item.id}>
                <span className="app-editor-index" aria-hidden="true">{row}</span>
                <label className="app-editor-text">
                  <span className="app-visually-hidden">第 {row} 项文字</span>
                  <textarea className="app-input" autoFocus={addedId === item.id} value={item.text} placeholder="输入选项"
                    rows={item.text.includes('\n') ? 2 : 1}
                    onChange={(event) => {
                      const next = items.slice();
                      next[index] = { ...item, text: event.target.value };
                      onEdit({ ...wheel, items: next });
                    }} />
                </label>
                <label className="app-editor-weight">
                  <span className="app-visually-hidden">第 {row} 项</span><span className="app-weight-label">权重</span>
                  <input className="app-input" inputMode="decimal" placeholder="1" autoComplete="off" spellCheck={false}
                    aria-invalid={inputInvalid || undefined}
                    aria-describedby={inputInvalid ? `weight-guide weight-error-${row}` : 'weight-guide'}
                    value={input?.text ?? (item.weight === undefined ? '' : String(item.weight))}
                    onChange={(event) => onWeightChange(item.id, event.target.value)} />
                  {inputInvalid && <span className="app-error" id={`weight-error-${row}`}>请填非负数或留空</span>}
                </label>
                <span className="app-editor-probability">
                  <span className="app-visually-hidden">第 {row} 项实际概率：</span>
                  {probability !== undefined ? formatProbability(probability) : '—'}
                  {probability !== undefined && <span className="app-editor-track" aria-hidden="true">
                    <span style={{ transform: `scaleX(${probability})` }} />
                  </span>}
                </span>
                <div className="app-editor-row-actions">
                  <button type="button" className="app-button app-icon" title="上移" aria-label={`上移第 ${row} 项`}
                    disabled={index === 0} onClick={() => moveItem(index, index - 1)}><ArrowUp aria-hidden="true" /></button>
                  <button type="button" className="app-button app-icon" title="下移" aria-label={`下移第 ${row} 项`}
                    disabled={index === items.length - 1} onClick={() => moveItem(index, index + 1)}><ArrowDown aria-hidden="true" /></button>
                  <button type="button" className="app-button app-icon app-danger" title="删除" aria-label={`删除第 ${row} 项`}
                    onClick={() => onRemove(item.id)}><Trash2 aria-hidden="true" /></button>
                </div>
              </li>
            );
          })}
        </ol>
        {!analysis.ok && <div className={invalid ? 'app-editor-note app-error' : 'app-editor-note'} role="status">
          {!invalid && <p>{unavailable[analysis.reason]}</p>}
          {invalid && <>
            <p>请修正标出的权重，例如 0、1.5 或 2e3。无效输入仅保留在当前编辑页。</p>
            <button type="button" className="app-button app-button-outline" onClick={onDiscardInvalid}>放弃无效修改</button>
          </>}
        </div>}
        <button type="button" className="app-button app-button-outline app-editor-add" onClick={addItem}>
          <Plus aria-hidden="true" /> 添加选项
        </button>
      </div>
      {status && <p className="app-editor-status" role="status">{status}</p>}
    </section>
  );
}
