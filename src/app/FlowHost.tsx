// SPDX-License-Identifier: MPL-2.0

import { useState } from 'react';
import type { FlowCursor, Project, RunState } from '../core';
import type { RunRecord } from './RunLog';
import { DrawHost } from './DrawHost';
import { entityLabel } from './TargetSelect';

interface FlowHostProps {
  project: Project;
  start: FlowCursor;
  run: RunState;
  audience: boolean;
  busy: boolean;
  onResolve: (run: RunState) => void;
  onBusyChange: (busy: boolean) => void;
  onRecord: (record: RunRecord) => void;
  onExit: () => void;
}

export function FlowHost({ project, start, run, audience, busy, onResolve, onBusyChange, onRecord, onExit }: FlowHostProps) {
  const [position, setPosition] = useState({ cursor: start, turn: 0 });
  const { cursor, turn } = position;
  const flow = cursor.flows.get(cursor.flowId)!;
  const step = flow.steps[cursor.stepIndex];
  const wheel = project.wheels.find((entry) => entry.id === cursor.wheelId)!;
  const target = project.entities!.findIndex((entry) => entry.id === cursor.targetId);

  function advance(next: FlowCursor | null) {
    if (!next) return onExit();
    // 相邻步骤可以是同一盘，演出必须从新快照开始。
    setPosition({ cursor: next, turn: turn + 1 });
  }

  return <>
    {!audience && <div className="flow-host-bar">
      <span>{flow.name.trim() || '未命名流程'} · 第 {cursor.stepIndex + 1} / {flow.steps.length} 步</span>
      {target >= 0 && <span>对象：{entityLabel(project.entities![target], target)}</span>}
      <button type="button" className="app-button" disabled={busy} onClick={() => {
        if (window.confirm('结束流程并返回自由主持？已经结算的结果和事实会保留。')) onExit();
      }}>退出流程</button>
    </div>}
    <DrawHost key={turn} project={project} wheel={wheel} run={run} targetId={cursor.targetId}
      flow={{ cursor, advance }} choose={step.kind === 'wheel' ? step.choose : undefined} onRecord={onRecord}
      audience={audience} busy={busy} onResolve={onResolve} onBusyChange={onBusyChange} />
  </>;
}
