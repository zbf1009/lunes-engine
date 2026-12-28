// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import { createRun, flowProblem, parseProject, type Project } from '../src/core';
import { changeRules, forgetResult, removalPlan } from '../src/app/ruleEditing';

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

  it('删除被多次调用的盘保留步骤空位，重开后能定位而不会自动选用同名盘', () => {
    const plan = removalPlan({ ...project, version: 3, entities: [], flows: [{ id: 'night', name: '夜班', steps: [
      { id: 's', kind: 'wheel', wheelId: 'sea' }, { id: 't', kind: 'wheel', wheelId: 'tools' },
      { id: 'u', kind: 'wheel', wheelId: 'tools' },
    ] }] }, tools);
    expect(plan.impact).toContain('第 2 步');
    expect(plan.impact).toContain('第 3 步');
    const saved = parseProject({ ...plan.project, wheels: [sea, { ...tools, id: 'other', items: [] }] });
    expect(saved.rules).toEqual([]);
    expect(saved.flows?.[0].steps.map((s) => s.kind === 'wheel' && s.wheelId)).toEqual(['sea', '', '']);
    expect(flowProblem(saved, 'night')).toBeTruthy();
  });

  it('修改事实归属不复制到每个人，改回也不恢复旧值或清除其他人的无关记录', () => {
    const start = { ...createRun(), facts: new Set(['hasFlag']) };
    const local = changeRules(project, start, project.rules, [{ ...project.facts[0], scope: 'target' }]);
    expect(local.run.facts.has('hasFlag')).toBe(false);
    const withObjects = { ...local.project, version: 3 as const, facts: local.project.facts!, rules: project.rules,
      entities: [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }],
      flows: [{ id: 'n', name: '夜班', steps: [{ id: 's', kind: 'wheel' as const, wheelId: 'sea' }] }] };
    const carried = { ...local.run, entityFacts: new Map([['a', new Set(['hasFlag'])], ['b', new Set(['key'])]]) };
    const result = changeRules(withObjects, carried, project.rules, project.facts);
    expect(result.run.entityFacts).toEqual(new Map([['b', new Set(['key'])]]));
    expect(result.run.facts.has('hasFlag')).toBe(false);
    expect(carried.entityFacts.get('a')?.has('hasFlag')).toBe(true);
    expect(parseProject(result.project)).toMatchObject({ version: 3, entities: withObjects.entities, flows: withObjects.flows });
  });

  it('删除最近结果时只清除该引用，不用其他选项冒充，也不收回已获得的事实', () => {
    const run = { results: new Map([['sea', 'fog'], ['tools', 'flag']]), facts: new Set(['hasFlag']),
      entityFacts: new Map([['person', new Set(['key'])]]) };
    expect(forgetResult(run, 'sea', 'clear')).toEqual(run);
    expect(forgetResult(run, 'tools', 'flag')).toEqual({ ...run, results: new Map([['sea', 'fog']]) });
  });
});
