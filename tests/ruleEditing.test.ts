// SPDX-License-Identifier: MPL-2.0

import { describe, expect, it } from 'vitest';
import { createRun, flowProblem, parseProject, type Project } from '../src/core';
import { changeRules, forgetResult, readChoiceCount, readEffectNumber, removalPlan, rulesForWheel, statValue } from '../src/app/ruleEditing';

const sea = { id: 'sea', title: '海况', items: [{ id: 'fog', text: '雾' }, { id: 'clear', text: '晴' }] };
const tools = { id: 'tools', title: '工具', items: [{ id: 'lens', text: '望远镜' }, { id: 'flag', text: '旗' }] };
const project: Project = {
  version: 2, wheels: [sea, tools], facts: [{ id: 'hasFlag', name: '持有旗' }],
  rules: [
    { id: 'hide', kind: 'result', itemId: 'lens', sourceWheelId: 'sea', sourceItemId: 'fog', mode: 'exclude' },
    { id: 'keep', kind: 'set', itemId: 'flag', factId: 'hasFlag', value: true },
  ],
};

describe('抽取与选择', () => {
  it('只接受至少两项的安全整数，不将精度丢失的小数当作合法数量', () => {
    for (const bad of ['', '0', '1', '-2', '2.00000000000000001', '2e1', '9007199254740992']) {
      expect(readChoiceCount(bad)).toBeUndefined();
    }
    expect(readChoiceCount('2')).toBe(2);
    expect(readChoiceCount('9007199254740991')).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('为旧工程添加共享事实作废规则时升级，不覆盖同项写入，也不按同名选项关联复制盘', () => {
    const redraw = { id: 'again', kind: 'redraw' as const, itemId: 'flag', factId: 'hasFlag', when: true, remove: false };
    const run = { ...createRun(), facts: new Set(['hasFlag']) };
    const fresh = changeRules({ version: 1, wheels: [tools] }, createRun(), [redraw], project.facts);
    expect(parseProject(fresh.project).version).toBe(3);
    const edited = changeRules(project, run, [...project.rules, redraw], project.facts);
    const copy = { ...tools, id: 'copy', items: tools.items.map((item) => ({ ...item, id: `copy-${item.id}` })) };
    const saved = parseProject({ ...edited.project, wheels: [sea, tools, copy] });
    expect(rulesForWheel(saved, tools).get('flag')).toEqual([project.rules[1], redraw]);
    expect(rulesForWheel(saved, copy).size).toBe(0);
    expect(edited.run.facts.has('hasFlag')).toBe(true);
    const removed = removalPlan(saved, tools, tools.items[1]);
    expect(removed.project.rules).toEqual([project.rules[0]]);
    expect(removed.project.facts).toEqual(project.facts);
  });
});

describe('数值、追加与临时倍率', () => {
  it('增减量可带符号，追加次数只能为正，避免小数舍入和大整数截断', () => {
    for (const kind of ['gain', 'extra'] as const) {
      for (const bad of ['', '0', '-0', '1.00000000000000001', '2e1', '0x10', '9007199254740992']) {
        expect(readEffectNumber(kind, bad)).toBeUndefined();
      }
      expect(readEffectNumber(kind, '9007199254740991')).toBe(Number.MAX_SAFE_INTEGER);
    }
    expect(readEffectNumber('gain', '+5')).toBe(5);
    expect(readEffectNumber('gain', '-9007199254740991')).toBe(Number.MIN_SAFE_INTEGER);
    expect(readEffectNumber('gain', '-9007199254740992')).toBeUndefined();
    expect(readEffectNumber('extra', '-1')).toBeUndefined();
    expect(readEffectNumber('extra', '1')).toBe(1);
  });

  it('临时倍率允许降权与科学计数法，不接受无变化、无穷或下溢', () => {
    for (const bad of ['', '0', '1', '1.0', '-0.5', '1e', 'Infinity', '1e309', '1e-400', '0x2']) {
      expect(readEffectNumber('boost', bad)).toBeUndefined();
    }
    expect(readEffectNumber('boost', '.5')).toBe(0.5);
    expect(readEffectNumber('boost', '2e1')).toBe(20);
  });

  const score = { id: 'score', name: '补给' };
  const gain = { id: 'cost', kind: 'gain' as const, itemId: 'flag', statId: 'score', amount: -1 };
  const extra = { id: 'again', kind: 'extra' as const, itemId: 'flag', count: 2 };
  const boost = { id: 'up', kind: 'boost' as const, itemId: 'lens', factId: 'hasFlag', factor: 1.5 };

  it('旧工程首次添加任一种效果均可保存，改其他规则时保留数值、对象与流程', () => {
    const run = createRun();
    const fresh = { version: 1 as const, wheels: [tools] };
    expect(parseProject(changeRules(fresh, run, [extra], []).project)).toMatchObject({ version: 3, rules: [extra] });
    const boosted = changeRules(project, run, [...project.rules, boost], project.facts);
    expect(parseProject(boosted.project)).toMatchObject({ version: 3, rules: [...project.rules, boost] });
    const gained = changeRules(fresh, run, [gain], [], [score]);
    const saved = parseProject(gained.project);
    expect(saved).toMatchObject({ version: 3, rules: [gain], stats: [score] });
    const entities = [{ id: 'a', name: '甲' }];
    const flows = [{ id: 'n', name: '夜班', steps: [{ id: 's', kind: 'wheel' as const, wheelId: 'tools', choose: 2 }] }];
    const edited = changeRules({ ...saved, version: 3, facts: [], rules: [gain], entities, flows }, run,
      [gain, boost, extra], project.facts);
    expect(parseProject(edited.project)).toMatchObject({ stats: [score], entities, flows, rules: [gain, boost, extra] });
    const removed = removalPlan(edited.project, tools, tools.items[1]);
    expect(removed.impact).toContain('旗');
    expect(parseProject(removed.project)).toMatchObject({ stats: [score], rules: [boost] });
  });

  it('改名保留当前值，切换归属不复活旧值；删除只影响对应数值及同时移除的事实', () => {
    const other = { id: 'water', name: '补给', scope: 'target' as const };
    const local = { ...score, scope: 'target' as const };
    const original: Project = { ...project, version: 3, flows: [], stats: [score, other],
      entities: [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }] };
    const run = { ...createRun(), facts: new Set(['hasFlag']), stats: new Map([['score', -4]]),
      entityStats: new Map([['a', new Map([['water', 9]])]]) };
    const renamed = changeRules(original, run, project.rules, project.facts, [{ ...score, name: '储备' }, other]);
    expect(statValue(score, renamed.run, 'b')).toBe(-4);
    const moved = changeRules(renamed.project, renamed.run, project.rules, project.facts, [local, other]);
    expect(statValue(local, moved.run)).toBeUndefined();
    expect(statValue(local, moved.run, 'a')).toBe(0);
    expect(statValue(other, moved.run, 'a')).toBe(9);
    expect(statValue(other, moved.run, 'b')).toBe(0);
    const carried = { ...moved.run, entityStats: new Map([
      ['a', new Map([['score', 1], ['water', 9]])], ['b', new Map([['score', 2]])],
    ]) };
    const shared = changeRules(moved.project, carried, project.rules, project.facts, [score, other]);
    expect(statValue(score, shared.run)).toBe(0);
    expect(shared.run.entityStats).toEqual(run.entityStats);
    const removed = changeRules(moved.project, carried, [], [], [other]);
    expect(removed.run.entityStats).toEqual(run.entityStats);
    expect(removed.run.facts.has('hasFlag')).toBe(false);
    expect(statValue(local, carried, 'a')).toBe(1);
    expect(statValue(local, carried, 'b')).toBe(2);
    expect(statValue(score, run)).toBe(-4);
  });
});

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
      { id: 'u', kind: 'wheel', wheelId: 'tools', choose: 3 },
    ] }] }, tools);
    expect(plan.impact).toContain('第 2 步');
    expect(plan.impact).toContain('第 3 步');
    const saved = parseProject({ ...plan.project, wheels: [sea, { ...tools, id: 'other', items: [] }] });
    expect(saved.rules).toEqual([]);
    expect(saved.flows?.[0].steps.map((s) => s.kind === 'wheel' && s.wheelId)).toEqual(['sea', '', '']);
    expect(saved.flows?.[0].steps[2]).toMatchObject({ choose: 3 });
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
