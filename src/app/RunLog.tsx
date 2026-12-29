// SPDX-License-Identifier: MPL-2.0

import { useState } from 'react';
import type { Wheel, WheelItem, WheelPreview } from '../core';
import { Stage } from './Stage';
import { revealDelay, useAutoAdvance, useAutomatic } from './useAutoAdvance';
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

function chronologicalRecords(log: RunLog) {
  const records = new Array<RunRecord>(log.length);
  for (let node: RunLog | undefined = log; node; node = node.previous) {
    records[node.length - 1] = node.record;
  }
  return records;
}

export function Records({ log, onReplay }: { log: RunLog; onReplay?: (records: readonly RunRecord[]) => void }) {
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
          onClick={() => onReplay([record])}>重放揭晓</button>}
      </li>);
    }
  }
  return <details className="run-records" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>本局记录（{log.length}）</summary>
    {open && <>
      <p>{onReplay ? '重放只展示当时的判定，不重复结算。' : '回到自由主持的舞台后可重放揭晓。'}</p>
      {onReplay && log.length > 1 && <button type="button" className="app-button app-button-primary"
        onClick={() => onReplay(chronologicalRecords(log))}>连续播放本局</button>}
      <ol reversed>{entries}</ol>
    </>}
  </details>;
}

export function SelectionReveal({ record, audience, automatic, last, onNext }: {
  record: RunRecord;
  audience: boolean;
  automatic: boolean;
  last: boolean;
  onNext: () => void;
}) {
  useAutoAdvance(automatic && !last, revealDelay, onNext);
  const { wheel, item, outcome } = record;
  const ordinal = wheel.items.findIndex(entry => entry.id === item.id) + 1;
  return <section className="draw-panel" aria-label="选择结果">
    <div role="status" aria-atomic="true">
      <h1>玩家选定：<span style={{ whiteSpace: 'pre-wrap' }}>{item.text.trim() || '空白选项'}</span></h1>
      <p>{wheelTitle(wheel)} · 原第 {ordinal} 项{outcome === '中止' && ' · 结算中止'}</p>
    </div>
    {!audience && <button type="button" className="app-button app-button-primary" onClick={onNext}>
      {last ? '返回舞台' : '下一步'}
    </button>}
  </section>;
}

export function Replay({ records, audience, busy, onBusyChange, onClose }: {
  records: readonly RunRecord[];
  audience: boolean;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}) {
  const sequence = records.length > 1;
  const [automatic, setAutomatic] = useAutomatic(sequence && audience, sequence);
  const [index, setIndex] = useState(0);
  const [startedIndex, setStartedIndex] = useState<number>();
  const record = records[index];
  const last = index === records.length - 1;
  const onNext = last ? onClose : () => setIndex(index + 1);

  return <>
    {!audience && <div className="flow-host-bar">
      <span>{sequence ? `重放本局 · 第 ${index + 1} / ${records.length} 条` : '重放揭晓'} · 不改变本局</span>
      {sequence && <button type="button" className="app-button flow-auto" aria-pressed={automatic}
        onClick={() => setAutomatic(!automatic)}>{automatic ? '转为手动' : '自动运行'}</button>}
      <button type="button" className="app-button" disabled={busy} onClick={onClose}>退出重放</button>
    </div>}
    {record.preview ? <Stage key={index} wheel={record.wheel} preview={record.preview} audience={audience}
      automatic={automatic} onBusyChange={onBusyChange} onDraw={() => { setStartedIndex(index); return record.item; }}
      afterDraw={startedIndex === index ? {
        label: last ? '返回舞台' : '下一步', outcome: record.outcome, action: onNext, hold: last,
      } : undefined} /> :
      <SelectionReveal key={index} record={record} audience={audience} automatic={automatic} last={last} onNext={onNext} />}
  </>;
}
