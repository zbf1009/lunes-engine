// SPDX-License-Identifier: MPL-2.0

import { Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Wheel } from '../core/index';
import { StageCandidates, StageDetails } from './StageDetails';
import { pointerFocus, StageFocusPane, type FocusPainter } from './StageFocusPane';
import { chooseWheelLabels, labelRadius, labelSize, viewSize, wheelRadius as radius, type LabelMode } from './stageLabels';
import {
  layoutWheel, sectorAtPointer, startWheelSpin, stopWheelSpin, toggleWheelPause, wheelFrame, wheelPoint,
  type WheelFrame, type WheelSector, type WheelSpin,
} from './wheelPerformance';
import './stage.css';
import './stageFocus.css';

type StageProps = {
  wheel: Wheel;
  audience: boolean;
  onBusyChange: (busy: boolean) => void;
  onExitAudience: () => void;
};

// 青瓷春日 B′：按盘序交替冷暖色，颜色不表示权重。
const colors = [
  '#76aa9e', '#e6b498', '#91adc5', '#dfc588', '#b5a9c5', '#abc4a7',
  '#d59a9a', '#86b6bf', '#d3b18d', '#9babc7', '#d6adbc', '#9ab59e',
];

function sectorPath(sector: WheelSector): string {
  if (sector.end - sector.start === 360) {
    return `M 0 ${-radius} A ${radius} ${radius} 0 1 1 0 ${radius} A ${radius} ${radius} 0 1 1 0 ${-radius} Z`;
  }
  const start = wheelPoint(sector.start, radius);
  const end = wheelPoint(sector.end, radius);
  return `M 0 0 L ${start.x} ${start.y} A ${radius} ${radius} 0 0 1 ${end.x} ${end.y} Z`;
}

export function Stage({ wheel, audience, onBusyChange, onExitAudience }: StageProps) {
  const layout = useMemo(() => layoutWheel(wheel.items), [wheel.items]);
  const [spin, setSpin] = useState<WheelSpin | null>(null);
  const currentSpin = useRef<WheelSpin | null>(null);
  const face = useRef<SVGSVGElement>(null);
  const rotor = useRef<SVGGElement>(null);
  const focus = useRef<HTMLParagraphElement>(null);
  const focusPane = useRef<FocusPainter>(null);
  const legendBox = useRef<HTMLElement>(null);
  const legendList = useRef<HTMLDivElement>(null);
  const [legendOverflows, setLegendOverflows] = useState(false);
  const [labels, setLabels] = useState<{ mode: LabelMode; units: number }>({ mode: 'none', units: 0 });

  const active = spin && (spin.status !== 'settled' || spin.plan.layout === layout) ? spin : null;
  const shownLayout = active?.plan.layout ?? layout;
  const sectors = shownLayout.sectors;
  const canSpin = sectors.length > 0;
  const restingRotation = canSpin ? -sectors[0].center : 0;
  const paths = useMemo(() => sectors.map(sectorPath), [sectors]);
  const busy = active !== null && active.status !== 'settled';
  const stopping = active?.status === 'stopping';
  const legend = canSpin && labels.mode !== 'names';
  const focused = legend && legendOverflows;

  useLayoutEffect(() => {
    if (!legend) return;
    const box = legendBox.current!;
    const list = legendList.current!;
    function measureLegend() {
      const height = box.getBoundingClientRect().height;
      setLegendOverflows(height > 0 && list.getBoundingClientRect().height > height);
    }
    // The wheel row sizes the sidebar. Keep the list measurable even when it isn't shown.
    measureLegend();
    const observer = new ResizeObserver(measureLegend);
    observer.observe(box);
    observer.observe(list);
    return () => observer.disconnect();
  }, [legend, shownLayout.items]);

  useLayoutEffect(() => {
    if (!canSpin) return;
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
      const mode = chooseWheelLabels(sectors, width, (text, size) => {
        if (size !== previousSize) {
          measure.font = `650 ${size}px ${family}`;
          previousSize = size;
        }
        const glyph = measure.measureText(text);
        return {
          width: Math.max(glyph.width, 2 * Math.max(glyph.actualBoundingBoxLeft, glyph.actualBoundingBoxRight)),
          height: Math.max(size, 2 * Math.max(glyph.actualBoundingBoxAscent, glyph.actualBoundingBoxDescent)),
        };
      });
      const units = mode === 'none' ? 0 : viewSize / width;
      setLabels((previous) => previous.mode === mode && previous.units === units ? previous : { mode, units });
    };
    measureLabels();
    const observer = new ResizeObserver(measureLabels);
    observer.observe(svg);
    void document.fonts.ready.then(() => { if (mounted) measureLabels(); });
    return () => { mounted = false; observer.disconnect(); };
  }, [canSpin, sectors]);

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
    if (!canSpin) return;
    const rotation = previous?.plan.layout === layout ? wheelFrame(previous, now).rotation : restingRotation;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = startWheelSpin(layout, rotation, now, Math.random, reduce, Math.random());
    if (next) updateSpin(next);
  }, [canSpin, layout, restingRotation, updateSpin]);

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
      render(frame, now);
      if (frame.phase === 'settled') updateSpin(stopWheelSpin(movingSpin, now));
      else request = requestAnimationFrame(tick);
    }

    tick(performance.now());
    return () => cancelAnimationFrame(request);
  }, [active, focused, restingRotation, sectors, updateSpin]);

  const lastFrame = active?.status === 'settled' ? wheelFrame(active, 0) : null;
  const result = lastFrame?.phase === 'settled' ? lastFrame.result : null;
  const action = stopping ? '减速中' : active?.status === 'running' ? '暂停' :
    active?.status === 'paused' ? '继续' : result ? '再转一次' : '旋转';
  const ActionIcon = stopping ? Square : active?.status === 'running' ? Pause : result ? RotateCcw : Play;
  const wheelName = wheel.title.trim() ? wheel.title : '未命名转盘';
  const sceneClass = `stage__scene${legend ? ' stage__scene--legend' : ''}${focused ? ' stage__scene--focused' : ''}`;
  const interactive = audience && canSpin && !stopping;

  return (
    <section className={audience ? 'stage stage--audience' : 'stage'} aria-label="转盘舞台">
      <header className="stage__heading">
        <h1>{wheelName}</h1>
        {!audience && canSpin && <StageDetails items={shownLayout.items} nonProportional={shownLayout.nonProportional} />}
      </header>
      <div className={sceneClass}>
        <div className="stage__wheel">
          <svg ref={face} viewBox="-220 -220 440 440" aria-hidden="true"
            data-interactive={interactive ? '' : undefined} onClick={interactive ? operate : undefined}>
            <g ref={rotor}>
              {sectors.map((sector) => {
                const shade = sector.index % colors.length;
                const atSeam = sector.index > 0 && sector.index === sectors.length - 1 && shade === 0;
                return <path key={sector.item.id} d={paths[sector.index]} fill={colors[atSeam ? 1 : shade]}
                  className="stage__sector" strokeWidth={Math.min(1.5, 300 / sectors.length)} />;
              })}
              {result && <path className="stage__highlight" d={paths[result.index]} />}
              {canSpin && labels.mode !== 'none' && <g className="stage__labels" fontSize={labelSize(labels.mode) * labels.units}>
                {sectors.map(({ item, center, ordinal }) => (
                  <text key={item.id} textAnchor="middle" dominantBaseline="central"
                    transform={`rotate(${center - 90}) translate(${labelRadius})${center + restingRotation > 180 ? ' rotate(180)' : ''}`}>
                    {labels.mode === 'names' ? item.text : ordinal}
                  </text>
                ))}
              </g>}
            </g>
            <circle className={canSpin ? 'stage__rim' : 'stage__rim stage__rim--empty'} r={radius} />
            {canSpin && <>
              <circle className="stage__hub" r="13" />
              <circle className="stage__hub-center" r="3.5" />
              <path className="stage__pointer" d="M -9 -218 H 9 Q 12 -218 10 -215 L 2 -198 Q 0 -194 -2 -198 L -10 -215 Q -12 -218 -9 -218 Z" />
            </>}
          </svg>
        </div>
        <div className="stage__readout">
          <p ref={focus} className="stage__focus" />
          <div role="status" aria-atomic="true">
            {result && <div className="stage__result" tabIndex={0}>
              <span>抽中{result.sameName || legend ? ` · 第 ${result.ordinal} 项` : ''}</span>
              <strong>{result.item.text}</strong>
            </div>}
            {!canSpin && <p className="stage__unavailable">
              {shownLayout.unavailable === 'invalid' ? '不支持当前权重或权重比例，请调整后再转' :
                shownLayout.unavailable === 'zero' ? '所有选项的权重都是 0，无法抽取' : '还没有选项，无法抽取'}
            </p>}
          </div>
        </div>
        <div className="stage__controls">
          {!audience && <>
            <button className="stage__action" type="button" disabled={!canSpin} aria-disabled={stopping || undefined} onClick={operate}>
              <ActionIcon size={17} aria-hidden="true" />{action}
            </button>
            {busy && <button className="stage__stop" type="button" aria-disabled={stopping || undefined} onClick={stop}>
              <Square size={15} aria-hidden="true" />停盘
            </button>}
          </>}
          {canSpin && <StageDetails items={shownLayout.items} />}
        </div>
        {legend && <aside ref={legendBox} className="stage__legend" aria-label={focused ? '指针聚焦窗' : '候选一览'}>
          <div ref={legendList} className="stage__legend-list" style={focused ? { visibility: 'hidden' } : undefined}>
            <h2>候选一览</h2>
            <StageCandidates items={shownLayout.items} />
          </div>
          {focused && <StageFocusPane ref={focusPane} sectors={sectors} />}
        </aside>}
      </div>
      {audience && <div className="stage__exit-area" onClick={onExitAudience} aria-hidden="true" />}
    </section>
  );
}
