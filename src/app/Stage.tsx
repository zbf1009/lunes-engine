// SPDX-License-Identifier: MPL-2.0

import { ArrowRight, History, Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Wheel, WheelItem, WheelPreview } from '../core/index';
import { entryDelay, revealDelay, useAutoAdvance } from './useAutoAdvance';
import { StageCandidates, StageDetails } from './StageDetails';
import { pointerFocus, StageFocusPane, type FocusPainter } from './StageFocusPane';
import {
  chooseWheelLabels, innerRadius, labelLineHeight, labelRadius, pointerRadius, viewSize, wheelRadius, type WheelLabels,
} from './stageLabels';
import { sectorColor, sectorPath } from './wheelArtwork';
import {
  layoutWheel, sectorAtPointer, startWheelSpin, stopWheelSpin, toggleWheelPause, wheelFrame,
  type WheelFrame, type WheelSector, type WheelSpin,
} from './wheelPerformance';
import './stage.css';
import './stageFocus.css';

type StageProps = {
  wheel: Wheel;
  preview: WheelPreview;
  onDraw: () => WheelItem;
  afterDraw?: { label: string; outcome?: string; action?: () => void; hold?: boolean };
  automatic?: boolean;
  audience: boolean;
  onBusyChange: (busy: boolean) => void;
};

function label(sector: WheelSector, { mode, size }: WheelLabels) {
  if (mode === 'none') return null;
  const text = mode === 'numbers' ? String(sector.ordinal) : sector.item.text;
  if (mode === 'radial') return <text transform={`translate(0 ${-labelRadius}) rotate(-90)`}>{text}</text>;
  if (!text.includes('\n')) return <text y={-labelRadius}>{text}</text>;
  const lines = text.split('\n');
  return <text>{lines.map((line, i) => (
    <tspan key={i} x={0} y={-labelRadius + (i - (lines.length - 1) / 2) * size * labelLineHeight}>{line}</tspan>
  ))}</text>;
}

export function Stage({ wheel, preview, onDraw, afterDraw, automatic, audience, onBusyChange }: StageProps) {
  const [spin, setSpin] = useState<WheelSpin | null>(null);
  const currentSpin = useRef<WheelSpin | null>(null);
  const face = useRef<SVGSVGElement>(null);
  const rotor = useRef<SVGGElement>(null);
  const focus = useRef<HTMLParagraphElement>(null);
  const focusPane = useRef<FocusPainter>(null);
  const legendBox = useRef<HTMLElement>(null);
  const legendList = useRef<HTMLDivElement>(null);
  const [legendOverflows, setLegendOverflows] = useState(false);
  const [labels, setLabels] = useState<WheelLabels>({ mode: 'none', size: 0 });

  // 判定在起转时完成。停稳后仍展示本次快照，下一抽使用新资格。
  const active = spin && (spin.status !== 'settled' || spin.plan.layout.items === wheel.items) ? spin : null;
  const busy = active !== null && active.status !== 'settled';
  const playingLayout = active && (busy || afterDraw?.action) ? active.plan.layout : null;
  const layout = useMemo(() => playingLayout ?? layoutWheel(wheel.items, preview), [playingLayout, wheel.items, preview]);
  const shownLayout = active?.plan.layout ?? layout;
  const sectors = shownLayout.sectors;
  const count = sectors.length;
  const canSpin = layout.sectors.length > 0;
  const restingRotation = count ? -sectors[0].center : 0;
  const path = useMemo(() => count ? sectorPath(count, innerRadius) : '', [count]);
  const bud = useMemo(() => count ? sectorPath(count, 10) : '', [count]);
  const stagger = 280 / Math.max(7, count - 1);
  const stopping = active?.status === 'stopping';
  const legend = count > 0 && (labels.mode === 'numbers' || labels.mode === 'none');
  const focused = legend && legendOverflows;

  useLayoutEffect(() => {
    if (!legend) return;
    const box = legendBox.current!;
    const list = legendList.current!;
    function measureLegend() {
      const height = box.getBoundingClientRect().height;
      setLegendOverflows(height > 0 && list.getBoundingClientRect().height > height);
    }
    // 切到聚焦窗后也保留图例尺寸，视口变大时可恢复完整图例。
    measureLegend();
    const observer = new ResizeObserver(measureLegend);
    observer.observe(box);
    observer.observe(list);
    return () => observer.disconnect();
  }, [legend, sectors]);

  useLayoutEffect(() => {
    if (!sectors.length) return;
    const svg = face.current!;
    const measure = document.createElement('canvas').getContext('2d');
    if (!measure) return;
    let mounted = true;
    measure.textAlign = 'center';
    measure.textBaseline = 'middle';
    const measureLabels = () => {
      const width = svg.clientWidth;
      const family = getComputedStyle(svg).fontFamily;
      let previousSize = 0;
      const next = chooseWheelLabels(sectors, width, (text, size) => {
        if (size !== previousSize) {
          measure.font = `600 ${size}px ${family}`;
          previousSize = size;
        }
        const glyph = measure.measureText(text);
        return {
          width: Math.max(glyph.width, 2 * Math.max(glyph.actualBoundingBoxLeft, glyph.actualBoundingBoxRight)),
          height: Math.max(size, 2 * Math.max(glyph.actualBoundingBoxAscent, glyph.actualBoundingBoxDescent)),
        };
      });
      setLabels((previous) => previous.mode === next.mode && previous.size === next.size ? previous : next);
    };
    measureLabels();
    const observer = new ResizeObserver(measureLabels);
    observer.observe(svg);
    void document.fonts.ready.then(() => { if (mounted) measureLabels(); });
    return () => { mounted = false; observer.disconnect(); };
  }, [sectors]);

  const updateSpin = useCallback((next: WheelSpin) => {
    const previous = currentSpin.current;
    if (next === previous) return;
    const wasBusy = previous !== null && previous.status !== 'settled';
    const nextBusy = next.status !== 'settled';
    currentSpin.current = next;
    setSpin(next);
    if (nextBusy !== wasBusy) onBusyChange(nextBusy);
  }, [onBusyChange]);

  const operate = useCallback(() => {
    const previous = currentSpin.current;
    if (previous?.status === 'stopping') return;
    const now = performance.now();
    if (previous && previous.status !== 'settled') {
      updateSpin(toggleWheelPause(previous, now));
      return;
    }
    if (afterDraw?.action) return afterDraw.action();
    if (!canSpin) return;
    const rotation = previous?.plan.layout.items === layout.items ? previous.rotation : restingRotation;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = startWheelSpin(layout, rotation, now, onDraw, reduce, Math.random());
    if (next) updateSpin(next);
  }, [afterDraw, canSpin, layout, onDraw, restingRotation, updateSpin]);

  // 复用手动主持入口；暂停、制动、空盘、流程末帧都没有待执行的下一次动作。
  useAutoAdvance(!!automatic && canSpin && !busy && !afterDraw?.hold,
    active ? revealDelay : entryDelay, operate);

  const stop = () => {
    const previous = currentSpin.current;
    if (previous?.status === 'running' || previous?.status === 'paused') {
      updateSpin(stopWheelSpin(previous, performance.now()));
    }
  };

  useEffect(() => {
    if (!audience) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== ' ' || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.target instanceof Element && event.target.closest('button, [tabindex], [popover]')) return;
      event.preventDefault();
      if (!event.repeat) operate();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [audience, operate]);

  useLayoutEffect(() => {
    const disk = rotor.current!;
    const pointerText = focus.current!;
    const paintFocus = focusPane.current;
    let lastRotation: number | undefined;
    let lastFocusIndex: number | undefined = -1;
    let request = 0;

    function render(frame: WheelFrame | null, now: number) {
      const rotation = frame?.rotation ?? restingRotation;
      if (rotation !== lastRotation) {
        disk.setAttribute('transform', `rotate(${rotation} 0 0)`);
        lastRotation = rotation;
      }
      const paused = active?.status === 'paused';
      if (paintFocus) {
        const current = frame?.current ?? sectorAtPointer(sectors, rotation)!;
        const moving = !!frame && frame.phase !== 'settled' && !paused && !active?.plan.reducedMotion;
        paintFocus(current, rotation, now, frame?.phase === 'settled' ? 'settled' : moving ? 'moving' : 'still');
      }
      const readout = !paintFocus && frame && frame.phase !== 'settled'
        ? pointerFocus(sectors, rotation, frame, paused) : undefined;
      if (readout?.index !== lastFocusIndex) {
        pointerText.textContent = readout ? `第 ${readout.ordinal} 项 · ${readout.item.text}` : '';
        lastFocusIndex = readout?.index;
      }
    }

    if (active?.status !== 'running' && active?.status !== 'stopping') {
      const now = performance.now();
      render(active ? wheelFrame(active, now) : null, now);
      return;
    }

    const movingSpin = active;
    function tick(now: number) {
      const frame = wheelFrame(movingSpin, now);
      if (frame.phase === 'settled') {
        // 终帧由已提交结果的布局效应绘制，避免盘面先停一帧，文字和勾边随后才到。
        updateSpin(stopWheelSpin(movingSpin, now));
        return;
      }
      render(frame, now);
      request = requestAnimationFrame(tick);
    }

    tick(performance.now());
    return () => cancelAnimationFrame(request);
  }, [active, focused, restingRotation, sectors, updateSpin]);

  const lastFrame = active?.status === 'settled' ? wheelFrame(active, 0) : null;
  const result = lastFrame?.phase === 'settled' ? lastFrame.result : null;
  const action = stopping ? '减速中' : active?.status === 'running' ? '暂停' :
    active?.status === 'paused' ? '继续' : !result ? '旋转' : afterDraw ? afterDraw.label : canSpin ? '再转一次' :
      audience ? '无法再转' : layout.unavailable === 'zero' ? '下次权重全零' : layout.unavailable === 'invalid' ? '下次权重无效' : '下次无候选';
  const ActionIcon = stopping ? Square : active?.status === 'running' ? Pause : result ? (afterDraw ? ArrowRight : RotateCcw) : Play;
  const wheelName = wheel.title.trim() ? wheel.title : '未命名转盘';
  const sceneClass = `stage__scene${legend ? ' stage__scene--legend' : ''}${focused ? ' stage__scene--focused' : ''}`;
  const interactive = audience && canSpin && !stopping;

  return (
    <section className="stage" aria-label="转盘舞台">
      <div className={sceneClass}>
        <header className="stage__heading">
          <h1>{wheelName}</h1>
          {!audience && layout.items.length > 0 && <StageDetails layout={layout} probabilities next={!!result && !afterDraw?.action} />}
        </header>
        <div className="stage__wheel">
          <svg ref={face} viewBox={`${-viewSize / 2} ${-viewSize / 2} ${viewSize} ${viewSize}`} aria-hidden="true"
            data-enter={count && !active ? '' : undefined} data-interactive={interactive ? '' : undefined}
            onClick={interactive ? operate : undefined}>
            <g ref={rotor} fontSize={labels.size} className="stage__face" data-labels={labels.mode}
              style={{ '--bud': `path("${bud}")` } as CSSProperties}>
              {sectors.map((sector) => (
                <g key={sector.item.id} transform={`rotate(${sector.center})`} className="stage__petal"
                  data-muted={result && result !== sector ? '' : undefined}
                  style={{ '--delay': `${sector.index * stagger}ms` } as CSSProperties}>
                  <path className="stage__sector" d={path} fill={sectorColor(sector.index, count)} />
                  {result === sector && <path className="stage__highlight" d={path} pathLength={1}
                    strokeWidth={Math.min(2.5, 100 / count)} />}
                  <g className="stage__label">{label(sector, labels)}</g>
                </g>
              ))}
            </g>
            {count ? <path className="stage__pointer" d={`M0 -198V${-pointerRadius}`} pathLength={1}
              strokeWidth={Math.min(5, 240 / count)} style={{ animationDelay: `${240 + (count - 1) * stagger}ms` }} />
              : <circle className="stage__empty" r={wheelRadius} />}
          </svg>
        </div>
        <div className="stage__readout">
          <p ref={focus} className="stage__focus" />
          <div role="status" aria-atomic="true">
            {result && <div className="stage__result" tabIndex={0}>
              <span>{afterDraw?.outcome ?? '抽中'}{result.sameName || legend ? ` · 第 ${result.ordinal} 项` : ''}</span>
              <strong>{result.item.text}</strong>
            </div>}
            {!count && <p className="stage__unavailable">
              {audience ? '无法抽取，请退出全屏查看原因。' :
                shownLayout.unavailable === 'invalid' ? '不支持当前权重或权重比例，请调整后再转' :
                shownLayout.unavailable === 'excluded' ? '没有符合条件的选项，无法抽取' :
                shownLayout.unavailable === 'zero' ? '符合条件的选项权重都是 0，无法抽取' : '还没有选项，无法抽取'}
            </p>}
          </div>
        </div>
        <div className="stage__controls" role="group" aria-label="转盘操作">
          {!audience && <button type="button" className="stage__quiet-button stage__history" disabled={busy}
            popoverTarget="app-records" aria-label="本局记录" title="本局记录">
            <History size={17} aria-hidden="true" /><span>本局记录</span>
          </button>}
          {busy && <button className="stage__stop" type="button" aria-disabled={stopping || undefined} onClick={stop}>
            <Square size={15} aria-hidden="true" />停盘
          </button>}
          <button className="stage__action" type="button" disabled={!canSpin} aria-disabled={stopping || undefined} onClick={operate}>
            <ActionIcon size={17} aria-hidden="true" />{action}
          </button>
          {count > 0 && <StageDetails layout={shownLayout} />}
        </div>
        {legend && <aside ref={legendBox} className="stage__legend" aria-label={focused ? '指针聚焦窗' : '候选一览'}>
          <div ref={legendList} className="stage__legend-list" style={focused ? { visibility: 'hidden' } : undefined}>
            <h2>候选一览</h2>
            <StageCandidates sectors={sectors} />
          </div>
          {focused && <StageFocusPane ref={focusPane} sectors={sectors} />}
        </aside>}
      </div>
    </section>
  );
}
