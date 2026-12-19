// SPDX-License-Identifier: MPL-2.0

import { Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Wheel } from '../core/index';
import {
  fitsWheelLabel, layoutWheel, startWheelSpin, stopWheelSpin, toggleWheelPause, wheelFrame, wheelPoint,
  type WheelFrame, type WheelSector, type WheelSpin,
} from './wheelPerformance';
import './stage.css';

type StageProps = {
  wheel: Wheel;
  audience: boolean;
  onBusyChange: (busy: boolean) => void;
  onExitAudience: () => void;
};

const radius = 200;
const viewSize = 440;
const labelSize = 16;
const labelRadius = radius * 0.63;
const colors = ['#eac990', '#bdd5cd', '#a6c7d4', '#ddad99', '#c5bfda', '#9db8a7'];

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
  const highlight = useRef<SVGPathElement>(null);
  const labels = useRef<SVGGElement>(null);
  const focus = useRef<HTMLParagraphElement>(null);
  const [labelUnits, setLabelUnits] = useState(0);

  const active = spin && (spin.status !== 'settled' || spin.plan.layout === layout) ? spin : null;
  const shownLayout = active?.plan.layout ?? layout;
  const sectors = shownLayout.sectors;
  const canSpin = sectors.length > 0;
  const restingRotation = canSpin ? -sectors[0].center : 0;
  const paths = useMemo(() => sectors.map(sectorPath), [sectors]);
  const busy = active !== null && active.status !== 'settled';

  useLayoutEffect(() => {
    if (!canSpin) return;
    const svg = face.current!;
    const measure = document.createElement('canvas').getContext('2d');
    if (!measure) return;
    let mounted = true;
    const measureLabels = () => {
      const width = svg.clientWidth;
      const units = width ? viewSize / width : 0;
      if (!units || !fitsWheelLabel(sectors.length, radius / units, labelSize / 2, labelSize)) {
        setLabelUnits(0);
        return;
      }
      measure.font = `650 ${labelSize}px ${getComputedStyle(svg).fontFamily}`;
      const fits = sectors.every(({ item }) => {
        if (/[\r\n]/u.test(item.text)) return false;
        const glyph = measure.measureText(item.text);
        const textWidth = Math.max(glyph.width, glyph.actualBoundingBoxLeft + glyph.actualBoundingBoxRight);
        const textHeight = Math.max(labelSize, glyph.actualBoundingBoxAscent + glyph.actualBoundingBoxDescent);
        return fitsWheelLabel(sectors.length, radius / units, textWidth, textHeight);
      });
      setLabelUnits(fits ? units : 0);
    };
    measureLabels();
    const observer = new ResizeObserver(measureLabels);
    observer.observe(svg);
    void document.fonts.ready.then(() => { if (mounted) measureLabels(); });
    return () => { mounted = false; observer.disconnect(); };
  }, [canSpin, sectors]);

  const updateSpin = useCallback((next: WheelSpin) => {
    const previous = currentSpin.current;
    const wasBusy = previous !== null && previous.status !== 'settled';
    const nextBusy = next.status !== 'settled';
    currentSpin.current = next;
    setSpin(next);
    if (nextBusy !== wasBusy) onBusyChange(nextBusy);
  }, [onBusyChange]);

  const operate = useCallback(() => {
    const previous = currentSpin.current;
    const now = performance.now();
    if (previous && previous.status !== 'settled') {
      updateSpin(toggleWheelPause(previous, now));
      return;
    }
    if (!canSpin) return;
    const rotation = previous?.plan.layout === layout ? wheelFrame(previous, now).rotation : restingRotation;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = startWheelSpin(layout, rotation, now, Math.random, reduce);
    if (next) updateSpin(next);
  }, [canSpin, layout, restingRotation, updateSpin]);

  useEffect(() => {
    if (!audience) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== ' ' || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      if (!event.repeat) operate();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [audience, operate]);

  useLayoutEffect(() => {
    const disk = rotor.current!;
    const outline = highlight.current!;
    const labelGroup = labels.current!;
    const pointerText = focus.current!;
    let lastRotation: number | undefined;
    let lastIndex: number | undefined = -1;
    let lastFocusIndex: number | undefined = -1;
    let labelsHidden: boolean | undefined;
    let request = 0;

    function render(frame: WheelFrame | null, moving: boolean) {
      const rotation = frame?.rotation ?? restingRotation;
      const rotationChanged = rotation !== lastRotation;
      if (rotationChanged) {
        disk.setAttribute('transform', `rotate(${rotation} 0 0)`);
        lastRotation = rotation;
      }
      const index = frame?.current.index;
      if (index !== lastIndex) {
        outline.setAttribute('d', index === undefined ? '' : paths[index]);
        lastIndex = index;
      }
      const readable = frame?.phase === 'braking' && frame.readable;
      const current = frame && frame.phase !== 'settled' && (!moving || readable) ? frame.current : null;
      if (current?.index !== lastFocusIndex) {
        pointerText.textContent = current ? `第 ${current.ordinal} 项 · ${current.item.text}` : '';
        lastFocusIndex = current?.index;
      }
      const hideLabels = moving && !active?.plan.reducedMotion;
      if (labelUnits && (hideLabels !== labelsHidden || (!hideLabels && rotationChanged))) {
        labelGroup.style.visibility = hideLabels ? 'hidden' : 'visible';
        if (!hideLabels) {
          for (let i = 0; i < labelGroup.children.length; i++) {
            const { x, y } = wheelPoint(sectors[i].center + rotation, labelRadius);
            labelGroup.children[i].setAttribute('x', String(x));
            labelGroup.children[i].setAttribute('y', String(y));
          }
        }
        labelsHidden = hideLabels;
      }
    }

    if (active?.status !== 'running') {
      render(active ? wheelFrame(active, performance.now()) : null, false);
      return;
    }

    function tick(now: number) {
      const frame = wheelFrame(active!, now);
      const moving = frame.phase !== 'settled';
      render(frame, moving);
      if (moving) request = requestAnimationFrame(tick);
      else updateSpin(stopWheelSpin(active!));
    }

    tick(performance.now());
    return () => cancelAnimationFrame(request);
  }, [active, labelUnits, paths, restingRotation, sectors, updateSpin]);

  const lastFrame = active?.status === 'settled' ? wheelFrame(active, 0) : null;
  const result = lastFrame?.phase === 'settled' ? lastFrame.result : null;
  const action = active?.status === 'running' ? '暂停' : active?.status === 'paused' ? '继续' : result ? '再转一次' : '旋转';
  const ActionIcon = active?.status === 'running' ? Pause : result ? RotateCcw : Play;
  const wheelName = wheel.title.trim() ? wheel.title : '未命名转盘';

  return (
    <section className={audience ? 'stage stage--audience' : 'stage'} aria-label="转盘舞台">
      <header className="stage__heading">
        <h1>{wheelName}</h1>
        {shownLayout.nonProportional && <p>扇区大小不代表概率</p>}
      </header>
      <div className="stage__wheel" data-interactive={audience && canSpin ? '' : undefined}
        onClick={audience && canSpin ? operate : undefined}>
        <svg ref={face} viewBox="-220 -220 440 440" aria-hidden="true">
          <g ref={rotor}>
            {sectors.map((sector) => {
              const shade = sector.index % colors.length;
              const atSeam = sector.index > 0 && sector.index === sectors.length - 1 && shade === 0;
              return <path key={sector.item.id} d={paths[sector.index]} fill={colors[atSeam ? 1 : shade]}
                className="stage__sector" strokeWidth={Math.min(1.5, 300 / sectors.length)} />;
            })}
            <path ref={highlight} className="stage__highlight" />
          </g>
          <g ref={labels} className="stage__labels" fontSize={labelSize * labelUnits}>
            {canSpin && labelUnits > 0 && sectors.map((sector) => (
              <text key={sector.item.id} textAnchor="middle" dominantBaseline="central">{sector.item.text}</text>
            ))}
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
          {result && <div className="stage__result">
            <span>抽中{result.sameName ? ` · 第 ${result.ordinal} 项` : ''}</span>
            <strong>{result.item.text}</strong>
          </div>}
          {!canSpin && <p className="stage__unavailable">
            {shownLayout.unavailable === 'invalid' ? '不支持当前权重或权重比例，请调整后再转' :
              shownLayout.unavailable === 'zero' ? '所有选项的权重都是 0，无法抽取' : '还没有选项，无法抽取'}
          </p>}
        </div>
      </div>
      {!audience && <div className="stage__controls">
        <button className="stage__action" type="button" disabled={!canSpin} onClick={operate}>
          <ActionIcon size={17} aria-hidden="true" />{action}
        </button>
        {busy && <button className="stage__stop" type="button" onClick={() => updateSpin(stopWheelSpin(currentSpin.current!))}>
          <Square size={15} aria-hidden="true" />停盘
        </button>}
      </div>}
      {audience && <div className="stage__exit-area" onClick={onExitAudience} aria-hidden="true" />}
    </section>
  );
}
