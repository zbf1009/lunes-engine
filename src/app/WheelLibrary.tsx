// SPDX-License-Identifier: MPL-2.0

import { ContextMenu } from '@base-ui/react/context-menu';
import { Dialog } from '@base-ui/react/dialog';
import { Check, Copy, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Wheel } from '../core';
import { wheelNumber, wheelTitle } from './wheelEditing';
import './library.css';

const batchSize = 40;

interface WheelLibraryProps {
  open: boolean;
  returnFocus: RefObject<HTMLButtonElement | null>;
  wheels: readonly Wheel[];
  selectedId: string | undefined;
  onClose: () => void;
  onClosed: () => void;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onCopy: (wheel: Wheel) => void;
  onRename: (wheel: Wheel, title: string) => void;
  onDelete: (wheel: Wheel) => void;
}

// 菜单挂载的首帧就接管键盘，避免快速按 Enter 激活下方的转盘行。
function focusMenu(popup: HTMLDivElement | null) {
  popup?.focus({ preventScroll: true });
}

function getRow(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>('[data-library-wheel]') : null;
}

export function WheelLibrary({ open, returnFocus, wheels, selectedId, onClose, onClosed, onSelect,
  onCreate, onCopy, onRename, onDelete }: WheelLibraryProps) {
  const searchInput = useRef<HTMLInputElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const renameFocus = useRef<string | undefined>(undefined);
  const menuFocus = useRef<HTMLElement | 'rename' | null>(null);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(batchSize);
  const [renaming, setRenaming] = useState<{ id: string; title: string }>();
  const [menuRow, setMenuRow] = useState<{ wheel: Wheel; index: number }>();

  useLayoutEffect(() => {
    if (renameFocus.current !== undefined && !renaming) {
      const row = list.current?.querySelector(`[data-library-wheel="${CSS.escape(renameFocus.current)}"]`);
      (row?.querySelector<HTMLButtonElement>('[data-library-rename-button]') ?? searchInput.current)?.focus();
      renameFocus.current = undefined;
    }
  }, [renaming]);

  const search = query.trim().toLocaleLowerCase();
  const { rows, matches } = useMemo(() => {
    if (!search) return { rows: wheels.slice(0, limit).map((wheel, index) => ({ wheel, index })), matches: wheels.length };
    const rows: { wheel: Wheel; index: number }[] = [];
    let matches = 0;
    wheels.forEach((wheel, index) => {
      if (!wheelTitle(wheel).toLocaleLowerCase().includes(search)
        && !wheelNumber(wheel, index).includes(search)
        && !wheel.items.some((item) => item.text.toLocaleLowerCase().includes(search))) return;
      matches++;
      if (rows.length < limit) rows.push({ wheel, index });
    });
    return { rows, matches };
  }, [wheels, search, limit]);

  function leave(action: () => void) {
    menuFocus.current = null;
    onClose();
    action();
  }

  function beginRename(wheel: Wheel) {
    setRenaming({ id: wheel.id, title: wheel.title });
  }

  function finishRename(id: string) {
    renameFocus.current = id;
    setRenaming(undefined);
  }

  function remove(wheel: Wheel, index: number) {
    if (!window.confirm(`删除「${wheelTitle(wheel)}」（${wheelNumber(wheel, index)}）？此操作会从当前工程移除这个转盘。`)) return;
    menuFocus.current = searchInput.current;
    searchInput.current?.focus();
    onDelete(wheel);
  }

  return <Dialog.Root open={open} onOpenChange={(next, details) => {
    if (next) return;
    if (details.reason === 'escape-key' && renaming) {
      details.cancel();
      details.event.preventDefault();
      finishRename(renaming.id);
    } else onClose();
  }} onOpenChangeComplete={(next) => { if (!next) onClosed(); }}>
    <Dialog.Portal className="app-library-portal">
      <Dialog.Backdrop className="app-library-backdrop" />
      <Dialog.Popup className="app-library" initialFocus={searchInput} finalFocus={returnFocus}>
      <div className="app-library-panel">
        <header className="app-library-heading">
          <div>
            <Dialog.Title id="library-title">盘库</Dialog.Title>
            <Dialog.Description role="status">{search ? `匹配 ${matches} / ${wheels.length} 个转盘` : `${wheels.length} 个转盘`}</Dialog.Description>
          </div>
          <Dialog.Close className="app-button app-icon" title="关闭盘库" aria-label="关闭盘库">
            <X aria-hidden="true" />
          </Dialog.Close>
        </header>
        <div className="app-library-tools">
          <label className="app-library-search">
            <Search aria-hidden="true" />
            <span className="app-visually-hidden">搜索盘库</span>
            <input ref={searchInput} type="search" className="app-input" placeholder="搜索标题、选项或编号" value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setLimit(batchSize);
                setRenaming(undefined);
              }} />
          </label>
          <button type="button" className="app-button app-button-primary" onClick={() => leave(onCreate)}>
            <Plus aria-hidden="true" /> 新建
          </button>
        </div>
        <div className="app-library-results">
          {rows.length === 0 ? <p className="app-library-empty" role="status">
            {wheels.length ? '没有匹配的转盘，换个关键词试试。' : '盘库还是空的。新建转盘即可开始。'}
          </p> : <ContextMenu.Root onOpenChange={(next, details) => {
            if (!next) return;
            const row = getRow(details.event.target);
            const entry = rows.find(({ wheel }) => wheel.id === row?.dataset.libraryWheel);
            if (!entry || entry.wheel.id === renaming?.id) {
              details.cancel();
              return;
            }
            const origin = details.event.target as Element;
            menuFocus.current = origin.closest('button') ?? row?.querySelector('.app-library-choice') ?? null;
            setMenuRow(entry);
          }}>
          <ContextMenu.Trigger render={<ul ref={list} className="app-library-list" />}
            onContextMenu={(event) => {
              if (getRow(event.target)?.dataset.libraryWheel === renaming?.id) event.preventBaseUIHandler();
            }}
            onTouchStart={(event) => {
              if (getRow(event.target)?.dataset.libraryWheel === renaming?.id) event.preventBaseUIHandler();
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
              const row = getRow(event.target);
              if (!row || row.dataset.libraryWheel === renaming?.id) return;
              event.preventDefault();
              const target = event.target as HTMLElement;
              const { left, bottom } = target.getBoundingClientRect();
              target.dispatchEvent(new MouseEvent('contextmenu', {
                bubbles: true, cancelable: true, button: 2, clientX: left, clientY: bottom,
              }));
            }}>
            {rows.map(({ wheel, index }) => {
              const label = wheelTitle(wheel);
              const number = wheelNumber(wheel, index);
              const preview = wheel.items.slice(0, 3).map((item) => item.text.trim() || '空白选项').join('、');
              return <li key={wheel.id} className="app-library-row" data-library-wheel={wheel.id}
                data-selected={wheel.id === selectedId}>
                {renaming?.id === wheel.id ? (
                  <form className="app-library-rename" onSubmit={(event) => {
                    event.preventDefault();
                    onRename(wheel, renaming.title);
                    finishRename(wheel.id);
                  }}>
                    <input ref={renameInput} className="app-input" autoFocus aria-label={`重命名 ${label}（${number}）`}
                      value={renaming.title} onChange={(event) => setRenaming({ ...renaming, title: event.target.value })} />
                    <button type="submit" className="app-button app-button-primary">改名</button>
                    <button type="button" className="app-button" onClick={() => finishRename(wheel.id)}>取消</button>
                  </form>
                ) : <>
                  <button type="button" className="app-library-choice"
                    aria-current={wheel.id === selectedId || undefined}
                    aria-label={`选用 ${label}（${number}）`}
                    onClick={() => leave(() => onSelect(wheel.id))}>
                    <span className="app-library-title">
                      <span className="app-library-name">{label}</span>
                      {wheel.id === selectedId && <Check aria-hidden="true" />}
                    </span>
                    <span className="app-library-preview" title={preview}>
                      {number} · {wheel.items.length} 项{preview ? ` · ${preview}` : ''}
                    </span>
                  </button>
                  <div className="app-library-actions">
                    <button type="button" className="app-button app-icon" title="复制" aria-label={`复制 ${label}（${number}）`}
                      onClick={() => leave(() => onCopy(wheel))}><Copy aria-hidden="true" /></button>
                    <button type="button" className="app-button app-icon" data-library-rename-button
                      title="改名" aria-label={`改名 ${label}（${number}）`}
                      onClick={() => beginRename(wheel)}><Pencil aria-hidden="true" /></button>
                    <button type="button" className="app-button app-icon app-danger" title="删除" aria-label={`删除 ${label}（${number}）`}
                      onClick={() => remove(wheel, index)}><Trash2 aria-hidden="true" /></button>
                  </div>
                </>}
              </li>;
            })}
          </ContextMenu.Trigger>
          <ContextMenu.Portal className="app-library-menu-portal">
            <ContextMenu.Positioner collisionPadding={8}>
              {menuRow && <ContextMenu.Popup className="app-library-menu" ref={focusMenu}
                aria-label={`${wheelTitle(menuRow.wheel)}（${wheelNumber(menuRow.wheel, menuRow.index)}）`}
                finalFocus={() => menuFocus.current === 'rename' ? renameInput.current : menuFocus.current ?? false}>
                <ContextMenu.Item className="app-library-menu-item" onClick={() => leave(() => onSelect(menuRow.wheel.id))}>
                  <Check aria-hidden="true" /> 选用
                </ContextMenu.Item>
                <ContextMenu.Item className="app-library-menu-item" onClick={() => leave(() => onCopy(menuRow.wheel))}>
                  <Copy aria-hidden="true" /> 复制
                </ContextMenu.Item>
                <ContextMenu.Item className="app-library-menu-item" onClick={() => {
                  menuFocus.current = 'rename';
                  beginRename(menuRow.wheel);
                }}><Pencil aria-hidden="true" /> 改名</ContextMenu.Item>
                <ContextMenu.Item className="app-library-menu-item app-danger"
                  onClick={() => remove(menuRow.wheel, menuRow.index)}><Trash2 aria-hidden="true" /> 删除</ContextMenu.Item>
              </ContextMenu.Popup>}
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
          </ContextMenu.Root>}
          {matches > limit && <button type="button" className="app-button app-button-outline app-library-more"
            onClick={() => setLimit(limit + batchSize)}>显示更多（已显示 {rows.length} / {matches}）</button>}
        </div>
      </div>
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}
