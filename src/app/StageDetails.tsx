// SPDX-License-Identifier: MPL-2.0

import { Info, List, X } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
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

function StageProbabilities({ layout }: { layout: WheelLayout }) {
  // 概率按参与项排列；说明按编辑器原序插回未参与项，不把它们写成零权重。
  let eligibleIndex = 0;
  return <ol className="stage__candidate-list" role="list">
    {layout.items.map((item, index) => {
      const reason = layout.excluded.get(item.id);
      const probability = reason === undefined ? layout.probabilities?.[eligibleIndex++] : undefined;
      const adjustment = !reason && layout.adjustments?.get(item.id);
      const redraw = !reason && layout.redraw?.get(item.id);
      return <li key={item.id}>
        <span className="stage__candidate-ordinal">{index + 1}</span>
        <span className="stage__candidate-name">{item.text}</span>
        <span className="stage__candidate-probability">
          {reason !== undefined ? '不参与' : probability !== undefined ? formatProbability(probability) :
            item.weight === 0 ? '权重为 0' : '无法抽取'}
        </span>
        {reason !== undefined && <span className="stage__candidate-reason">{reason}</span>}
        {adjustment && <span className="stage__candidate-reason">{adjustment}</span>}
        {redraw && <span className="stage__candidate-reason">{redraw.reason}</span>}
      </li>;
    })}
  </ol>;
}

export function StageDetails({ layout, probabilities = false, next = false }: {
  layout: WheelLayout; probabilities?: boolean; next?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const title = probabilities ? '实际抽取概率' : '候选一览';
  function keepEscapeInPopover(event: KeyboardEvent) {
    if (open && event.key === 'Escape') event.stopPropagation();
  }

  return <>
    <button type="button" className={`stage__quiet-button ${probabilities ? 'stage__info' : 'stage__browse'}`}
      popoverTarget={id} aria-label={probabilities ? '查看盘面说明与实际抽取概率' : title} title={title}
      onKeyDown={keepEscapeInPopover}>
      {probabilities ? <Info size={19} aria-hidden="true" /> : <><List size={17} aria-hidden="true" /><span>候选一览</span></>}
    </button>
    <div id={id} className="stage__popover" popover="auto" role="dialog" aria-labelledby={`${id}-title`}
      onToggle={(event) => setOpen(event.newState === 'open')} onKeyDown={keepEscapeInPopover}>
      <div className="stage__popover-heading">
        <h2 id={`${id}-title`}>{title}</h2>
        <button className="stage__quiet-button" type="button" aria-label={`关闭${title}`}
          popoverTarget={id} popoverTargetAction="hide"><X size={19} aria-hidden="true" /></button>
      </div>
      {probabilities && <p>
        {next && '以下是下次抽取的情况。'}
        {layout.unavailable === 'excluded' ? '没有符合条件的选项，无法抽取。' :
          layout.unavailable === 'zero' ? '符合条件的选项权重都是 0，无法抽取。' :
          layout.unavailable === 'invalid' ? '不支持当前权重或权重比例，请调整后再转。' :
          layout.nonProportional ? '扇区大小不代表概率。实际抽取机会由权重决定。' : '可抽取的候选均分盘面，机会相同。'}
      </p>}
      {open && (probabilities ? <StageProbabilities layout={layout} /> : <StageCandidates sectors={layout.sectors} />)}
    </div>
  </>;
}
