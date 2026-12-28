// SPDX-License-Identifier: MPL-2.0

import type { Entity, Project } from '../core';

export function entityLabel(entity: Entity, index: number) {
  return `${entity.name.trim() || '未命名对象'} · 第 ${index + 1} 个`;
}

export function TargetSelect({ project, targetId, onTarget, label = '当前对象' }: {
  project: Project;
  targetId?: string;
  onTarget: (id: string | undefined) => void;
  label?: string;
}) {
  return <label className="target-select">{label}
    <select className="app-input" value={targetId ?? ''} onChange={(event) => onTarget(event.target.value || undefined)}>
      <option value="">未指定</option>
      {project.entities?.map((entity, i) => <option key={entity.id} value={entity.id}>{entityLabel(entity, i)}</option>)}
    </select>
  </label>;
}
