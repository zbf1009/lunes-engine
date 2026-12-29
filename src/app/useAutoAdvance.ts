// SPDX-License-Identifier: MPL-2.0

import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react';

// 给盘面入场和结果阅读分别留时间。这里仅安排主持动作，不改变旋转曲线或抽取逻辑。
export const entryDelay = 900;
export const revealDelay = 2000;

export function useAutomatic(audience: boolean, initial: boolean) {
  const [automatic, setAutomatic] = useState(initial);
  useEffect(() => {
    if (!audience) return;
    function onKey(event: KeyboardEvent) {
      if (event.code !== 'KeyA' || event.altKey || event.ctrlKey || event.metaKey || event.repeat || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [popover]')) return;
      setAutomatic(current => !current);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [audience]);
  return [automatic, setAutomatic] as const;
}

export function useAutoAdvance(enabled: boolean, delay: number, action: () => void) {
  const advance = useEffectEvent(action);
  useLayoutEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    function canAdvance() {
      return !document.hidden && !document.querySelector(':popover-open');
    }
    function schedule() {
      window.clearTimeout(timer);
      if (canAdvance()) {
        timer = window.setTimeout(() => {
          if (canAdvance()) advance();
        }, delay);
      }
    }
    function onToggle(event: Event) {
      if (event.target instanceof HTMLElement && event.target.hasAttribute('popover')) schedule();
    }
    // 切回标签页或关掉说明后重新留足阅读时间，不追赶后台错过的步骤。
    schedule();
    document.addEventListener('visibilitychange', schedule);
    document.addEventListener('toggle', onToggle, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
      document.removeEventListener('toggle', onToggle, true);
    };
  }, [enabled, delay]);
}
