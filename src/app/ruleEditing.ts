// SPDX-License-Identifier: MPL-2.0

import type { Project, Rule, RunState, Wheel, WheelItem } from '../core';
import { wheelNumber, wheelTitle } from './wheelEditing';

export function rulesForWheel(project: Project, wheel: Wheel) {
  const groups = new Map<string, Rule[]>();
  if (project.rules?.length) {
    const ids = new Set(wheel.items.map((item) => item.id));
    for (const rule of project.rules) {
      if (!ids.has(rule.itemId)) continue;
      const group = groups.get(rule.itemId);
      if (group) group.push(rule);
      else groups.set(rule.itemId, [rule]);
    }
  }
  return groups;
}

// 删除前同时检查规则的作用对象和判定来源，避免仅清掉盘内的规则。
export function removalPlan(project: Project, wheel: Wheel, item?: WheelItem) {
  const removed = new Set(item ? [item.id] : wheel.items.map((entry) => entry.id));
  const nextRules: Rule[] = [];
  const affected = new Set<string>();
  let count = 0;
  for (const rule of project.rules ?? []) {
    if (removed.has(rule.itemId) || (rule.kind === 'result' && removed.has(rule.sourceItemId))) {
      count++;
      affected.add(rule.itemId);
    } else nextRules.push(rule);
  }
  const targets: string[] = [];
  if (count) project.wheels.forEach((target, i) => {
    target.items.forEach((entry, j) => {
      if (affected.has(entry.id)) targets.push(`${wheelNumber(target, i)}「${wheelTitle(target)}」第 ${j + 1} 项「${entry.text || '空白选项'}」`);
    });
  });
  return {
    impact: count ? `将同时移除 ${count} 条作品规则，影响：\n${targets.join('\n')}` : '',
    project: count && project.version === 2 ? { ...project, rules: nextRules } : project,
  };
}

export function forgetResult(run: RunState, wheelId: string, itemId?: string) {
  const last = run.results.get(wheelId);
  if (!last || (itemId && last !== itemId)) return run;
  const results = new Map(run.results);
  results.delete(wheelId);
  return { ...run, results };
}
