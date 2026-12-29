// SPDX-License-Identifier: MPL-2.0

import { useMemo, useState } from 'react';
import {
  advanceFlow, answerDraw, continueDraw, drawNext, startDraw,
  type Draw, type FlowCursor, type Project, type RunState, type Wheel, type WheelItem,
} from '../core';
import { Choice } from './Choice';
import { SelectionReveal, type RunRecord } from './RunLog';
import { Stage } from './Stage';
import { wheelTitle } from './wheelEditing';
import './drawHost.css';

interface DrawHostProps {
  project: Project;
  wheel: Wheel;
  run: RunState;
  targetId?: string;
  choose?: number;
  flow?: { cursor: FlowCursor; advance: (next: FlowCursor | null) => void; automatic: boolean };
  audience: boolean;
  busy: boolean;
  onPending?: (pending: boolean) => void;
  onRecord: (record: RunRecord) => void;
  onResolve: (run: RunState) => void;
  onBusyChange: (busy: boolean) => void;
}

type Progress = {
  draw: Draw;
  extraIndex: number;
  panel?: boolean;
  reveal?: { outcome: string; reason?: string };
  selection?: RunRecord;
};

// 主线独占输入来源；插盘和演出落点使用 Math.random，不挤占主线输入。
const entropy = new Uint32Array(2);
function mainPoint() {
  crypto.getRandomValues(entropy);
  return (entropy[0] * 2 ** 21 + (entropy[1] >>> 11)) / 2 ** 53;
}

export function DrawHost({ project, wheel, run, targetId, choose, flow, audience, busy,
  onPending, onRecord, onResolve, onBusyChange }: DrawHostProps) {
  const [progress, setProgress] = useState<Progress>();
  const [revision, setRevision] = useState(0);
  const draw = useMemo(() => progress?.draw ?? startDraw(project, wheel, run, targetId, choose),
    [progress, project, wheel, run, targetId, choose]);
  const extraIndex = progress?.extraIndex ?? 0;

  function record(item: WheelItem, result: Draw, outcome: string, reason?: string, answer = false) {
    const cursor = flow?.cursor;
    const parts: string[] = [];
    if (cursor) parts.push(`${cursor.flows.get(cursor.flowId)!.name || '未命名流程'} · 第 ${cursor.stepIndex + 1} 步`);
    if (targetId) parts.push(project.entities!.find(entity => entity.id === targetId)!.name || '未命名对象');
    if (extraIndex) parts.push(`第 ${extraIndex} 次追加`);
    const entry = { wheel, item, outcome, source: parts.join(' · '), preview: answer ? undefined : draw.preview,
      reason: reason ?? result.problem, changes: result.status === 'done' ? result.changes : undefined };
    onRecord(entry);
    if (result.status === 'done') onResolve(result.run);
    return entry;
  }

  function spin() {
    const { draw: result, item, voidReason } = drawNext(draw, mainPoint);
    const finished = result.status === 'done' && !result.extra;
    const outcome = voidReason ? '作废' : result.status === 'blocked' ? '中止' :
      draw.count > 1 ? `入选 ${result.options.length} / ${draw.count}` : '抽中';
    record(item, result, outcome, voidReason);
    onPending?.(!finished);
    setProgress(finished && !flow ? undefined : { draw: result, extraIndex, reveal: { outcome, reason: voidReason } });
    return item;
  }

  function beginExtra(done: Draw) {
    setRevision(revision + 1);
    setProgress({ draw: continueDraw(done), extraIndex: extraIndex + 1 });
  }

  function cancel() {
    if ((extraIndex || (draw.status === 'done' && draw.extra)) && draw.status !== 'blocked' &&
      !window.confirm('放弃剩余追加抽取？已经结算的结果会保留。')) return;
    setRevision(revision + 1);
    setProgress(undefined);
    onPending?.(false);
  }

  if (progress?.selection && draw.status === 'done' && flow) {
    const next = draw.extra ? null : advanceFlow(flow.cursor);
    return <SelectionReveal record={progress.selection} automatic={flow.automatic}
      last={!next && !draw.extra} onNext={() => draw.extra ? beginExtra(draw) : flow.advance(next)} />;
  }
  if (progress?.panel && draw.status === 'waiting' && flow) {
    return <Choice draw={draw} audience={audience} busy={busy} onBusyChange={onBusyChange} onRecord={onRecord} onAnswer={(id) => {
      const result = answerDraw(draw, id);
      const item = draw.options.find(entry => entry.id === id)!;
      const selection = record(item, result, result.status === 'done' ? '选定' : '中止', undefined, true);
      if (result.status !== 'done') setProgress({ draw: result, extraIndex, panel: true });
      else if (flow.automatic) setProgress({ draw: result, extraIndex, selection });
      else if (result.extra) beginExtra(result);
      else flow.advance(advanceFlow(flow.cursor));
    }} />;
  }
  if (draw.status === 'blocked' && (progress?.panel || (!progress?.reveal && (choose || extraIndex)))) {
    return <section className="draw-panel" aria-label="抽取中止">
      <h1>{wheelTitle(wheel)}</h1>
      <p role="alert">{audience ? '抽取已中止。请退出全屏查看原因。' : draw.problem}</p>
      {!audience && (flow ? <p>可以退出流程，调整规则或候选后重试。</p> :
        <button type="button" className="app-button app-button-outline" onClick={cancel}>结束本次抽取</button>)}
    </section>;
  }

  // 停稳前不公布已判定的结果。追加使用原链的计数，不从普通单抽重新起算。
  let afterDraw;
  if (progress?.reveal) {
    const { outcome, reason } = progress.reveal;
    if (draw.status === 'done' && draw.extra) {
      afterDraw = { label: `追加抽取（${draw.extra.remaining}）`, outcome, action: () => beginExtra(draw) };
    } else if (draw.status === 'done' && flow) {
      const next = advanceFlow(flow.cursor);
      afterDraw = { label: next ? '下一步' : '返回舞台', outcome, hold: !next, action: () => flow.advance(next) };
    } else if (draw.status === 'ready') {
      afterDraw = { label: reason ? '补抽' : '下一抽', outcome };
    } else {
      afterDraw = { label: draw.status === 'waiting' ? '开始选择' : audience ? '查看中止提示' : '查看中止原因', outcome,
        action: () => setProgress({ ...progress, panel: true }) };
    }
  }
  return <>
    {!audience && !busy && progress && (progress.reveal?.reason || extraIndex > 0 || !flow) && <div className="draw-note">
      {(extraIndex > 0 || progress.reveal?.reason) && <span>
        {extraIndex > 0 && <strong>第 {extraIndex} 次追加</strong>}
        {extraIndex > 0 && progress.reveal?.reason && ' · '}{progress.reveal?.reason}
      </span>}
      {!flow && <button type="button" className="app-button draw-end" onClick={cancel}>结束本次抽取</button>}
    </div>}
    <Stage key={revision} wheel={wheel} preview={draw.preview} audience={audience} afterDraw={afterDraw} automatic={flow?.automatic}
      onDraw={spin} onBusyChange={onBusyChange} />
  </>;
}
