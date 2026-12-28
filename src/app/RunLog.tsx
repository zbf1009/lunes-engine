// SPDX-License-Identifier: MPL-2.0

import { useState } from 'react';
import type { Wheel, WheelItem, WheelPreview } from '../core';
import { Stage } from './Stage';
import { wheelTitle } from './wheelEditing';

// 保存当时的定义和候选引用，不从已被作者修改的工程重算一次判定。
export type RunRecord = {
  wheel: Wheel;
  item: WheelItem;
  outcome: string;
  preview?: WheelPreview;
  source?: string;
  reason?: string;
  changes?: readonly string[];
};

export type RunLog = { record: RunRecord; length: number; previous?: RunLog };

export function Records({ log, onReplay }: { log: RunLog; onReplay?: (record: RunRecord) => void }) {
  const [open, setOpen] = useState(false);
  const entries = [];
  if (open) {
    for (let node: RunLog | undefined = log; node; node = node.previous) {
      const record = node.record;
      const { wheel, item, preview } = record;
      const ordinal = wheel.items.findIndex(entry => entry.id === item.id) + 1;
      entries.push(<li key={node.length}>
        {record.source && <small>{record.source}</small>}
        <div>{wheelTitle(wheel)} · 第 {ordinal} 项 · {record.outcome}：{item.text || '空白选项'}</div>
        {record.reason && <small>{record.reason}</small>}
        {record.changes?.map((change, i) => <small key={i}>{change}</small>)}
        {preview && onReplay && <button type="button" className="app-button app-button-outline"
          onClick={() => onReplay(record)}>重放揭晓</button>}
      </li>);
    }
  }
  return <details className="run-records" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>本局记录（{log.length}）</summary>
    {open && <>
      <p>{onReplay ? '重放只展示当时的判定，不重复结算。' : '回到自由主持的舞台后可重放揭晓。'}</p>
      <ol reversed>{entries}</ol>
    </>}
  </details>;
}

export function Replay({ record, audience, busy, onBusyChange, onClose }: {
  record: RunRecord;
  audience: boolean;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}) {
  const [started, setStarted] = useState(false);
  return <>
    {!audience && <div className="flow-host-bar">
      <span>重放揭晓 · 不改变本局</span>
      <button type="button" className="app-button" disabled={busy} onClick={onClose}>退出重放</button>
    </div>}
    <Stage wheel={record.wheel} preview={record.preview!} audience={audience} onBusyChange={onBusyChange}
      onDraw={() => { setStarted(true); return record.item; }}
      afterDraw={started ? { label: '返回舞台', outcome: record.outcome, action: onClose } : undefined} />
  </>;
}
