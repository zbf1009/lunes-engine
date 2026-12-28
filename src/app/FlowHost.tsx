// SPDX-License-Identifier: MPL-2.0

import { useMemo, useState } from 'react';
import { drawFlowStep, previewWheel, type FlowCursor, type Project, type RunState } from '../core';
import { Stage } from './Stage';
import { entityLabel } from './TargetSelect';

interface FlowHostProps {
  project: Project;
  start: FlowCursor;
  run: RunState;
  audience: boolean;
  busy: boolean;
  onResolve: (run: RunState) => void;
  onBusyChange: (busy: boolean) => void;
  onExitAudience: () => void;
  onExit: () => void;
}

export function FlowHost({ project, start, run, audience, busy, onResolve, onBusyChange, onExitAudience, onExit }: FlowHostProps) {
  const [position, setPosition] = useState({ cursor: start, turn: 0 });
  const { cursor, turn } = position;
  const [next, setNext] = useState<FlowCursor | null>();
  const flow = project.flows!.find((entry) => entry.id === cursor.flowId)!;
  const wheel = project.wheels.find((entry) => entry.id === cursor.wheelId)!;
  const target = project.entities!.findIndex((entry) => entry.id === cursor.targetId);
  const preview = useMemo(() => previewWheel(project, wheel, run, cursor.targetId), [project, wheel, run, cursor]);

  function draw() {
    const outcome = drawFlowStep(project, cursor, run, preview, Math.random());
    onResolve(outcome.run);
    setNext(outcome.next);
    return outcome.item;
  }

  function advance() {
    if (!next) return onExit();
    // 相邻步骤可以是同一盘，演出必须从新快照开始。
    setPosition({ cursor: next, turn: turn + 1 });
    setNext(undefined);
  }

  return <>
    {!audience && <div className="flow-host-bar">
      <span>{flow.name.trim() || '未命名流程'} · 第 {cursor.stepIndex + 1} / {flow.steps.length} 步</span>
      {target >= 0 && <span>对象：{entityLabel(project.entities![target], target)}</span>}
      <button type="button" className="app-button" disabled={busy} onClick={() => {
        if (window.confirm('结束流程并返回自由主持？已经结算的结果和事实会保留。')) onExit();
      }}>退出流程</button>
    </div>}
    <Stage key={turn} wheel={wheel} preview={preview} audience={audience} onDraw={draw}
      onBusyChange={onBusyChange} onExitAudience={onExitAudience}
      afterDraw={next === undefined ? undefined : { label: next ? '下一步' : '返回自由主持', action: advance }} />
  </>;
}
