// SPDX-License-Identifier: MPL-2.0

import { Info, List, X } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { analyze, type WheelItem } from '../core/index';

const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 6 });

function formatProbability(value: number): string {
  if (value > 0 && value < 1e-8) return '<0.000001%';
  if (value < 1 && value > 1 - 1e-8) return '>99.999999%';
  return percent.format(value);
}

export function StageCandidates({ items, probabilities }: {
  items: readonly WheelItem[];
  probabilities?: readonly number[];
}) {
  return <ol className="stage__candidate-list" role="list">
    {items.map((item, index) => {
      const probability = probabilities?.[index];
      if (probability === undefined && item.weight === 0) return null;
      return <li key={item.id} value={index + 1}>
        <span className="stage__candidate-ordinal">{index + 1}</span>
        <span className="stage__candidate-name">{item.text}</span>
        {probability !== undefined && <span className="stage__candidate-probability">{formatProbability(probability)}</span>}
      </li>;
    })}
  </ol>;
}

export function StageDetails({ items, nonProportional }: {
  items: readonly WheelItem[];
  nonProportional?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const probabilityDetails = nonProportional !== undefined;
  const analysis = open && probabilityDetails ? analyze(items) : null;
  const title = probabilityDetails ? '实际抽取概率' : '候选一览';
  function keepEscapeInPopover(event: KeyboardEvent) {
    if (open && event.key === 'Escape') event.stopPropagation();
  }

  return <>
    <button type="button" className={`stage__quiet-button ${probabilityDetails ? 'stage__info' : 'stage__browse'}`}
      popoverTarget={id} aria-label={probabilityDetails ? '查看盘面说明与实际抽取概率' : undefined}
      onKeyDown={keepEscapeInPopover}>
      {probabilityDetails ? <Info size={19} aria-hidden="true" /> : <><List size={16} aria-hidden="true" />候选一览</>}
    </button>
    <div id={id} className="stage__popover" popover="auto" role="dialog" aria-labelledby={`${id}-title`}
      onToggle={(event) => setOpen(event.newState === 'open')} onKeyDown={keepEscapeInPopover}>
      <div className="stage__popover-heading">
        <h2 id={`${id}-title`}>{title}</h2>
        <button className="stage__quiet-button" type="button" aria-label={`关闭${title}`}
          popoverTarget={id} popoverTargetAction="hide"><X size={19} aria-hidden="true" /></button>
      </div>
      {probabilityDetails && <p>
        {nonProportional ? '扇区大小不代表概率。' : '可抽取的候选均分盘面。'}实际抽取机会由权重决定。
      </p>}
      {open && <StageCandidates items={items} probabilities={analysis?.ok ? analysis.probabilities : undefined} />}
    </div>
  </>;
}
