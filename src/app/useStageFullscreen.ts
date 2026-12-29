// SPDX-License-Identifier: MPL-2.0

import { useLayoutEffect, useRef, useState } from 'react';

export function useStageFullscreen() {
  const shell = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [frame, setFrame] = useState<{ width: number; height: number; pageOnly: boolean }>();
  const restoreFocus = useRef(false);

  function enter() {
    // 原生全屏可能先改变视口再发事件，必须在点击时记住原构图。
    const { width, height } = shell.current!.getBoundingClientRect();
    const next = { width, height, pageOnly: !document.fullscreenEnabled };
    setFrame(next);
    restoreFocus.current = true;
    if (!next.pageOnly) {
      // 嵌入页面或浏览器可能拒绝系统全屏，此时仍可在网页内铺满舞台。
      void document.documentElement.requestFullscreen().catch(() => {
        setFrame(current => current === next ? { ...next, pageOnly: true } : current);
      });
    }
  }

  function exit() {
    if (document.fullscreenElement === document.documentElement) void document.exitFullscreen();
    else setFrame(undefined);
  }

  useLayoutEffect(() => {
    if (!frame) {
      if (restoreFocus.current) trigger.current?.focus({ preventScroll: true });
      restoreFocus.current = false;
      return;
    }
    const element = shell.current!;
    const { width, height } = frame;
    function fit() {
      const scale = Math.min(window.innerWidth / width, window.innerHeight / height);
      // 变窄时允许重新排版，不将文字缩到不可读。
      if (scale < 1 || (width === window.innerWidth && height === window.innerHeight)) {
        element.removeAttribute('style');
        return;
      }
      Object.assign(element.style, {
        position: 'fixed', top: '50%', left: '50%', width: `${width}px`, height: `${height}px`,
        transform: `translate(-50%, -50%) scale(${scale})`,
      });
    }
    function onChange() {
      if (!document.fullscreenElement) setFrame(undefined);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector(':popover-open')) exit();
    }
    let timer: number;
    function showControls() {
      if (!element.hasAttribute('data-controls')) element.setAttribute('data-controls', '');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => element.removeAttribute('data-controls'), 2200);
    }
    fit();
    showControls();
    window.addEventListener('resize', fit);
    window.addEventListener('pointermove', showControls);
    window.addEventListener('pointerdown', showControls);
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('pointermove', showControls);
      window.removeEventListener('pointerdown', showControls);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onChange);
      window.clearTimeout(timer);
      element.removeAttribute('data-controls');
      element.removeAttribute('style');
    };
  }, [frame]);

  return { shell, trigger, fullscreen: !!frame, pageOnly: frame?.pageOnly, enter, exit };
}
