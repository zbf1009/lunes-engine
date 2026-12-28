// SPDX-License-Identifier: MPL-2.0

import { useRef, useState } from 'react';
import { drawAside, type Draw, type Wheel } from '../core';
import { LibraryDialog } from './LibraryDialog';
import { Stage } from './Stage';
import { wheelTitle } from './wheelEditing';

export type AsideRecord = {
  wheelId: string;
  title: string;
  itemId: string;
  ordinal: number;
  text: string;
};

interface ChoiceProps {
  draw: Draw;
  audience: boolean;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onAside: (record: AsideRecord) => void;
  onAnswer: (itemId: string) => void;
}

const noExclusions: ReadonlyMap<string, string> = new Map();

// 只挂起选择面板，不重建这次请求或改动已经勾选的答案。
export function Choice({ draw, audience, busy, onBusyChange, onAside, onAnswer }: ChoiceProps) {
  const [selected, setSelected] = useState<string>();
  const [library, setLibrary] = useState<'open' | 'closing'>();
  const [aside, setAside] = useState<Wheel>();
  const [revealed, setRevealed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { wheel, project, options } = draw;

  function leaveAside() {
    setAside(undefined);
    setRevealed(false);
  }

  return <>
    {aside ? <>
      {!audience && <div className="flow-host-bar">
        <span>题外盘 · 仅使用基础权重，不执行作品规则</span>
        {!revealed && <button type="button" className="app-button" onClick={leaveAside}>取消插盘</button>}
      </div>}
      <Stage wheel={aside} preview={{ items: aside.items, excluded: noExclusions }} audience={audience}
        onBusyChange={onBusyChange} afterDraw={revealed ? { label: '返回选择', action: leaveAside } : undefined}
        onDraw={() => {
          const item = drawAside(draw, aside, Math.random);
          onAside({ wheelId: aside.id, title: wheelTitle(aside), itemId: item.id,
            ordinal: aside.items.indexOf(item) + 1, text: item.text });
          setRevealed(true);
          return item;
        }} />
    </> : <section className="draw-panel" aria-labelledby="choice-title" inert={library === 'open'}>
      <h1 id="choice-title">{wheelTitle(wheel)} · {options.length} 选一</h1>
      <p>{audience ? '等待选择' : '按入选顺序排列，确认后只结算选中的一项。'}</p>
      <ol className="draw-options">
        {options.map(item => <li key={item.id}>
          <label>
            {!audience && <input type="radio" name="choice" value={item.id} checked={selected === item.id}
              onChange={() => setSelected(item.id)} />}
            <span>{item.text.trim() || '空白选项'}</span>
            <small>原第 {wheel.items.findIndex(entry => entry.id === item.id) + 1} 项</small>
          </label>
        </li>)}
      </ol>
      {!audience && <div className="draw-actions">
        <button type="button" className="app-button app-button-primary" disabled={!selected || busy}
          onClick={() => onAnswer(selected!)}>确认选择</button>
        <button type="button" className="app-button app-button-outline" ref={trigger} aria-haspopup="dialog"
          onClick={() => setLibrary('open')}>插入题外盘</button>
      </div>}
    </section>}
    {library && <LibraryDialog open={library === 'open'} returnFocus={trigger} wheels={project.wheels}
      selectedId={undefined} onClose={() => setLibrary('closing')} onDismiss={() => setLibrary(undefined)}
      onClosed={() => setLibrary(undefined)} onSelect={id => setAside(project.wheels.find(entry => entry.id === id))} />}
  </>;
}
