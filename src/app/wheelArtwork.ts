// SPDX-License-Identifier: MPL-2.0

import { wheelRadius } from './stageLabels';
import { wheelPoint } from './wheelPerformance';

// 青瓷春日 B′ 按可抽取项顺序循环。首尾相接时末项换色，不用颜色表达权重。
const colors = [
  '#76aa9e', '#e6b498', '#91adc5', '#dfc588', '#b5a9c5', '#abc4a7',
  '#d59a9a', '#86b6bf', '#d3b18d', '#9babc7', '#d6adbc', '#9ab59e',
];

export function sectorColor(index: number, count: number) {
  const shade = index % colors.length;
  return colors[index > 0 && index === count - 1 && shade === 0 ? 1 : shade];
}

// 扇区局部坐标：中线朝十二点。全盘复用同一条路径，命中时直接沿原边缘描线。
export function sectorPath(count: number, inner: number) {
  const outer = wheelRadius;
  if (count === 1) {
    const circle = (r: number, sweep: number) =>
      `M0 ${-r}A${r} ${r} 0 1 ${sweep} 0 ${r}A${r} ${r} 0 1 ${sweep} 0 ${-r}Z`;
    return circle(outer, 1) + circle(inner, 0);
  }

  const half = 180 / count;
  const halfArc = inner * Math.PI / count;
  const gap = Math.min(1.4, halfArc * .18);
  const corner = Math.min(3.5, halfArc * .45);
  // 内外弧按同一线宽退让，而不是按固定角度挖去楔形。
  function edge(r: number, side: number) {
    const bound = half - Math.asin(gap / r) * 180 / Math.PI;
    const arc = bound - corner / r * 180 / Math.PI;
    const point = (angle: number, distance: number) => {
      const { x, y } = wheelPoint(side * angle, distance);
      return `${x} ${y}`;
    };
    return {
      arc: point(arc, r),
      tip: point(bound, r),
      line: point(bound, r === outer ? r - corner : r + corner),
    };
  }
  const a = edge(outer, -1), b = edge(outer, 1);
  const c = edge(inner, 1), d = edge(inner, -1);
  return `M${a.arc}A${outer} ${outer} 0 0 1 ${b.arc}Q${b.tip} ${b.line}` +
    `L${c.line}Q${c.tip} ${c.arc}A${inner} ${inner} 0 0 0 ${d.arc}` +
    `Q${d.tip} ${d.line}L${a.line}Q${a.tip} ${a.arc}Z`;
}
