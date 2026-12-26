// SPDX-License-Identifier: MPL-2.0

import { Info, List, X } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { analyze } from '../core/index';
import { sectorColor } from './wheelArtwork';
import type { WheelLayout, WheelSector } from './wheelPerformance';
import { formatProbability } from './formatProbability';

export function StageCandidates({ sectors }: { sectors: readonly WheelSector[] }) {
  return <ol className="stage__candidate-list" role="list">
    {sectors.map(({ item, index, ordinal }) => (
      <li key={item.id} value={ordinal}>
        <span className="stage__candidate-ordinal">
          <span className="stage__swatch" style={{ backgroundColor: sectorColor(index, sectors.length) }} />{ordinal}
        </span>
        <span className="stage__candidate-name">{item.text}</span>
      </li>
    ))}
  </ol>;
}

export function StageDetails({ layout, probabilities = false }: { layout: WheelLayout; probabilities?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const analysis = open && probabilities ? analyze(layout.items) : null;
  const title = probabilities ? '实际抽取概率' : '候选一览';
  function keepEscapeInPopover(event: KeyboardEvent) {
    if (open && event.key === 'Escape') event.stopPropagation();
  }

  return <>
    <button type="button" className={`stage__quiet-button ${probabilities ? 'stage__info' : 'stage__browse'}`}
      popoverTarget={id} aria-label={probabilities ? '查看盘面说明与实际抽取概率' : undefined}
      onKeyDown={keepEscapeInPopover}>
      {probabilities ? <Info size={19} aria-hidden="true" /> : <><List size={16} aria-hidden="true" />候选一览</>}
    </button>
    <div id={id} className="stage__popover" popover="auto" role="dialog" aria-labelledby={`${id}-title`}
      onToggle={(event) => setOpen(event.newState === 'open')} onKeyDown={keepEscapeInPopover}>
      <div className="stage__popover-heading">
        <h2 id={`${id}-title`}>{title}</h2>
        <button className="stage__quiet-button" type="button" aria-label={`关闭${title}`}
          popoverTarget={id} popoverTargetAction="hide"><X size={19} aria-hidden="true" /></button>
      </div>
      {probabilities && <p>
        {layout.nonProportional ? '扇区大小不代表概率。' : '可抽取的候选均分盘面。'}实际抽取机会由权重决定。
      </p>}
      {open && !probabilities && <StageCandidates sectors={layout.sectors} />}
      {analysis?.ok && <ol className="stage__candidate-list" role="list">
        {layout.items.map((item, index) => <li key={item.id}>
          <span className="stage__candidate-ordinal">{index + 1}</span>
          <span className="stage__candidate-name">{item.text}</span>
          <span className="stage__candidate-probability">{formatProbability(analysis.probabilities[index])}</span>
        </li>)}
      </ol>}
    </div>
  </>;
}
