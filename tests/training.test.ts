// SPDX-License-Identifier: MPL-2.0

import { expect, it } from 'vitest';
import training from '../examples/training.json';
import { answerDraw, continueDraw, createRun, drawAside, drawNext, parseProject, startDraw } from '../src/core';
import { layoutWheel } from '../src/app/wheelPerformance';

it('夜航：额外两次成长，题外对抗不消耗专注，下一次正式对抗后恢复原权重', () => {
  const project = parseProject(training);
  const [practice, route, sea] = project.wheels;
  const id = 'navigator';
  const first = startDraw(project, practice, createRun(), id);
  const reveal = drawNext(first, () => 0);
  const extra = drawNext(continueDraw(reveal.draw), () => 0.3);
  const last = drawNext(continueDraw(extra.draw), () => 0.7);
  expect(last.draw.run.entityStats?.get(id)?.get('experience')).toBe(2);
  const pick = drawNext(startDraw(project, route, last.draw.run, id, 2), () => 0.1);
  const waiting = drawNext(pick.draw, () => 0).draw;
  expect(drawAside(waiting, sea, () => 0.6).id).toBe('drift');
  const main = answerDraw(waiting, 'east').run;
  const crossing = startDraw(project, sea, main, id);
  const preview = layoutWheel(sea.items, crossing.preview);
  expect(preview.probabilities).toEqual([0.75, 0.25]);
  expect(preview.adjustments?.get('cross')).toContain('专注');
  expect(preview.nonProportional).toBe(true);
  const actual = drawNext(crossing, () => 0.6);
  expect(actual.item.id).toBe('cross');
  const second = startDraw(project, sea, actual.draw.run, id);
  expect(layoutWheel(sea.items, second.preview).probabilities).toEqual([0.5, 0.5]);
  expect(drawNext(second, () => 0.6).item.id).toBe('drift');
});
