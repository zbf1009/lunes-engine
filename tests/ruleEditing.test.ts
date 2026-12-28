// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import { parseProject, type Project } from '../src/core';
import { forgetResult, removalPlan } from '../src/app/ruleEditing';

const sea = { id: 'sea', title: '海况', items: [{ id: 'fog', text: '雾' }, { id: 'clear', text: '晴' }] };
const tools = { id: 'tools', title: '工具', items: [{ id: 'lens', text: '望远镜' }, { id: 'flag', text: '旗' }] };
const project: Project = {
  version: 2, wheels: [sea, tools], facts: [{ id: 'hasFlag', name: '持有旗' }],
  rules: [
    { id: 'hide', kind: 'result', itemId: 'lens', sourceWheelId: 'sea', sourceItemId: 'fog', mode: 'exclude' },
    { id: 'keep', kind: 'set', itemId: 'flag', factId: 'hasFlag', value: true },
  ],
};

describe('删除关联内容', () => {
  it('移除来源选项前说明受影响的其他盘，保留无关的结算', () => {
    const plan = removalPlan(project, sea, sea.items[0]);
    expect(plan.impact).toContain('望远镜');
    const remaining = parseProject({ ...plan.project, wheels: [{ ...sea, items: [sea.items[1]] }, tools] });
    expect(remaining.rules).toEqual([project.rules[1]]);
    expect(project.rules[0].id).toBe('hide');
  });

  it('移除目标盘不留下孤立规则，也不移除独立事实', () => {
    const plan = removalPlan(project, tools);
    const remaining = parseProject({ ...plan.project, wheels: [sea] });
    expect(remaining.rules).toEqual([]);
    expect(remaining.facts).toEqual(project.facts);
  });

  it('删除最近结果时只清除该引用，不用其他选项冒充，也不收回已获得的事实', () => {
    const run = { results: new Map([['sea', 'fog'], ['tools', 'flag']]), facts: new Set(['hasFlag']) };
    expect(forgetResult(run, 'sea', 'clear')).toEqual(run);
    expect(forgetResult(run, 'tools', 'flag')).toEqual({ results: new Map([['sea', 'fog']]), facts: new Set(['hasFlag']) });
  });
});
