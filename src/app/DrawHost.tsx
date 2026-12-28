// SPDX-License-Identifier: MPL-2.0

import { useMemo, useState } from 'react';
import {
  advanceFlow, answerDraw, drawNext, startDraw,
  type FlowCursor, type Project, type RunState, type Wheel,
} from '../core';
import { Choice, type AsideRecord } from './Choice';
import { Stage } from './Stage';
import { wheelTitle } from './wheelEditing';
import './drawHost.css';

interface DrawHostProps {
  project: Project;
  wheel: Wheel;
  run: RunState;
  targetId?: string;
  choose?: number;
  flow?: { cursor: FlowCursor; advance: (next: FlowCursor | null) => void; onAside: (record: AsideRecord) => void };
  audience: boolean;
  busy: boolean;
  onPending?: (pending: boolean) => void;
  onResolve: (run: RunState) => void;
  onBusyChange: (busy: boolean) => void;
}

// 主线独占输入来源；插盘和演出落点使用 Math.random，不挤占主线输入。
const entropy = new Uint32Array(2);
function mainPoint() {
  crypto.getRandomValues(entropy);
  return (entropy[0] * 2 ** 21 + (entropy[1] >>> 11)) / 2 ** 53;
}

export function DrawHost({ project, wheel, run, targetId, choose, flow, audience, busy,
  onPending, onResolve, onBusyChange }: DrawHostProps) {
  const [attempt, setAttempt] = useState<ReturnType<typeof drawNext>>();
  const [panel, setPanel] = useState(false);
  const [revision, setRevision] = useState(0);
  const draw = useMemo(() => attempt?.draw ?? startDraw(project, wheel, run, targetId, choose),
    [attempt, project, wheel, run, targetId, choose]);

  function spin() {
    const outcome = drawNext(draw, mainPoint);
    const done = outcome.draw.status === 'done';
    if (done) onResolve(outcome.draw.run);
    onPending?.(!done);
    setAttempt(done && !flow ? undefined : outcome);
    return outcome.item;
  }

  function cancel() {
    setRevision(revision + 1);
    setAttempt(undefined);
    setPanel(false);
    onPending?.(false);
  }

  if (panel && draw.status === 'waiting' && flow) {
    return <Choice draw={draw} audience={audience} busy={busy} onBusyChange={onBusyChange} onAside={flow.onAside} onAnswer={(id) => {
      const answered = answerDraw(draw, id);
      onResolve(answered.run);
      flow.advance(advanceFlow(flow.cursor));
    }} />;
  }
  if (draw.status === 'blocked' && (panel || (!attempt && choose))) {
    return <section className="draw-panel" aria-label="抽取中止">
      <h1>{wheelTitle(wheel)}</h1>
      <p role="alert">{audience ? '抽取中止' : draw.problem}</p>
      {!audience && (flow ? <p>可以退出流程，调整规则或候选后重试。</p> :
        <button type="button" className="app-button app-button-outline" onClick={cancel}>结束本次抽取</button>)}
    </section>;
  }

  // 先保留当前揭晓，再由主持人进入选择或查看中止原因。重播画面不参与结算。
  let afterDraw;
  if (attempt) {
    const outcome = attempt.voidReason ? '作废' : choose ? `入选 ${draw.options.length} / ${choose}` : undefined;
    if (draw.status === 'done' && flow) {
      const next = advanceFlow(flow.cursor);
      afterDraw = { label: next ? '下一步' : '返回自由主持', action: () => flow.advance(next) };
    } else if (draw.status === 'ready') {
      afterDraw = { label: attempt.voidReason ? '补抽' : '下一抽', outcome };
    } else {
      afterDraw = { label: draw.status === 'waiting' ? '开始选择' : '查看中止原因', outcome, action: () => setPanel(true) };
    }
  }
  return <>
    {!audience && !busy && attempt && (attempt.voidReason || !flow) && <div className="draw-note">
      <span>{attempt.voidReason}</span>
      {!flow && <button type="button" className="app-button" onClick={cancel}>结束本次抽取</button>}
    </div>}
    <Stage key={revision} wheel={wheel} preview={draw.preview} audience={audience} afterDraw={afterDraw}
      onDraw={spin} onBusyChange={onBusyChange} />
  </>;
}
