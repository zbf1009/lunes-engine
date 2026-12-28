// SPDX-License-Identifier: MPL-2.0

import type { Flow, Project, Wheel } from './index.ts';

type FlowProject = Extract<Project, { version: 3 }>;

function targetCheck(project: FlowProject) {
  const items = new Set<string>();
  const facts = new Set<string>();
  for (const fact of project.facts) if (fact.scope === 'target') facts.add(fact.id);
  const stats = new Set<string>();
  if (project.stats) for (const stat of project.stats) if (stat.scope === 'target') stats.add(stat.id);
  for (const rule of project.rules) {
    if ('factId' in rule && facts.has(rule.factId)) items.add(rule.itemId);
    if (rule.kind === 'gain' && stats.has(rule.statId)) items.add(rule.itemId);
  }
  return (wheel: Wheel) => items.size > 0 && wheel.items.some(item => items.has(item.id));
}

export function wheelNeedsTarget(project: Project, wheel: Wheel): boolean {
  return project.version === 3 && targetCheck(project)(wheel);
}

type FlowIndex = ReadonlyMap<string, Flow>;
type Visit = { flow: Flow; stepIndex: number; hasTarget: boolean };

function inspect(project: Project, flowId: string, targetId?: string): FlowIndex | string {
  if (!flowId) return '请选择流程';
  if (project.version !== 3) return `找不到流程：${flowId}`;
  const flows = new Map<string, Flow>();
  for (const flow of project.flows) flows.set(flow.id, flow);
  const entry = flows.get(flowId);
  if (!entry) return `找不到流程：${flowId}`;
  const entities = new Set<string>();
  for (const entity of project.entities) entities.add(entity.id);
  const wheels = new Map<string, Wheel>();
  for (const wheel of project.wheels) wheels.set(wheel.id, wheel);

  // 只检查入口可达的调用。目标是否合法在调用处检查，子流程只需区分有、无目标。
  const stack: Visit[] = [{ flow: entry, stepIndex: 0, hasTarget: targetId !== undefined }];
  const active = new Set([entry]);
  const withTarget = new Set<Flow>();
  const withoutTarget = new Set<Flow>();
  let requiresTarget: ((wheel: Wheel) => boolean) | undefined;

  function problem(message: string) {
    const numbers = new Map<Flow, number>();
    for (const flow of flows.values()) numbers.set(flow, numbers.size + 1);
    const path = stack.map(({ flow, stepIndex }) => {
      const name = `第 ${numbers.get(flow)} 个流程「${flow.name.trim() || '未命名流程'}」`;
      return stepIndex ? `${name}第 ${stepIndex} 步` : name;
    });
    return `${path.join(' → ')}：${message}`;
  }

  function checkTarget(id: string) {
    if (!id) return problem('尚未指定目标');
    if (!entities.has(id)) return problem(`找不到目标：${id}`);
  }
  if (targetId !== undefined) {
    const error = checkTarget(targetId);
    if (error) return error;
  }

  while (stack.length) {
    const visit = stack[stack.length - 1];
    const { flow, hasTarget } = visit;
    if (!flow.steps.length) return problem('尚未添加步骤');
    if (visit.stepIndex === flow.steps.length) {
      active.delete(flow);
      (hasTarget ? withTarget : withoutTarget).add(flow);
      stack.pop();
      continue;
    }
    const step = flow.steps[visit.stepIndex++];
    if (step.kind === 'wheel') {
      if (!step.wheelId) return problem('尚未指定转盘');
      const wheel = wheels.get(step.wheelId);
      if (!wheel) return problem(`找不到转盘：${step.wheelId}`);
      if (!hasTarget) {
        requiresTarget ??= targetCheck(project);
        if (requiresTarget(wheel)) {
          return problem(`转盘「${wheel.title.trim() || '未命名转盘'}」需要指定目标`);
        }
      }
      continue;
    }
    if (!step.flowId) return problem('尚未指定子流程');
    const child = flows.get(step.flowId);
    if (!child) return problem(`找不到子流程：${step.flowId}`);
    if (step.targetId !== undefined) {
      const error = checkTarget(step.targetId);
      if (error) return error;
    }
    if (active.has(child)) return problem(`循环调用流程「${child.name.trim() || '未命名流程'}」`);
    const bound = hasTarget || step.targetId !== undefined;
    if ((bound ? withTarget : withoutTarget).has(child)) continue;
    active.add(child);
    stack.push({ flow: child, stepIndex: 0, hasTarget: bound });
  }
  return flows;
}

export function flowProblem(project: Project, flowId: string, targetId?: string): string | undefined {
  const result = inspect(project, flowId, targetId);
  return typeof result === 'string' ? result : undefined;
}

type Frame = {
  readonly flowId: string;
  readonly stepIndex: number;
  readonly targetId?: string;
  readonly parent?: Frame;
};
export type FlowCursor = Frame & { readonly wheelId: string; readonly flows: FlowIndex };

// 只走到下一次判定；返回帧保留调用者的下一步和原目标，不展开后续调用。
function seekWheel(flows: FlowIndex, flowId: string, stepIndex: number, targetId?: string, parent?: Frame): FlowCursor | null {
  for (;;) {
    const step = flows.get(flowId)!.steps[stepIndex];
    if (!step) {
      if (!parent) return null;
      ({ flowId, stepIndex, targetId, parent } = parent);
    } else if (step.kind === 'call') {
      parent = { flowId, stepIndex: stepIndex + 1, targetId, parent };
      flowId = step.flowId;
      stepIndex = 0;
      targetId = step.targetId ?? targetId;
    } else {
      return { flows, flowId, stepIndex, targetId, parent, wheelId: step.wheelId };
    }
  }
}

export function startFlow(project: Project, flowId: string, targetId?: string): FlowCursor {
  const flows = inspect(project, flowId, targetId);
  if (typeof flows === 'string') throw new RangeError(flows);
  return seekWheel(flows, flowId, 0, targetId)!;
}

export function advanceFlow(cursor: FlowCursor): FlowCursor | null {
  return seekWheel(cursor.flows, cursor.flowId, cursor.stepIndex + 1, cursor.targetId, cursor.parent);
}
