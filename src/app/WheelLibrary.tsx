// SPDX-License-Identifier: MPL-2.0

import { Copy, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Wheel } from '../core';
import { wheelNumber, wheelTitle } from './wheelEditing';

const batchSize = 40;

interface WheelLibraryProps {
  wheels: readonly Wheel[];
  selectedId: string | undefined;
  onClose: () => void;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onCopy: (wheel: Wheel) => void;
  onRename: (wheel: Wheel, title: string) => void;
  onDelete: (wheel: Wheel) => void;
}

export function WheelLibrary({ wheels, selectedId, onClose, onSelect, onCreate, onCopy, onRename,
  onDelete }: WheelLibraryProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(batchSize);
  const [renaming, setRenaming] = useState<{ id: string; title: string }>();
  useEffect(() => { dialog.current?.showModal(); }, []);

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

  function close() {
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} className="app-library" onClose={onClose} aria-labelledby="library-title">
      <div className="app-library-panel">
        <header className="app-library-heading">
          <div>
            <h2 id="library-title">盘库</h2>
            <p>{wheels.length} 个转盘</p>
          </div>
          <button type="button" className="app-button app-icon" onClick={close} title="关闭盘库" aria-label="关闭盘库">
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="app-library-tools">
          <label className="app-library-search">
            <Search aria-hidden="true" />
            <span className="app-visually-hidden">搜索盘库</span>
            <input type="search" autoFocus className="app-input" placeholder="搜索标题、选项或编号" value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setLimit(batchSize);
                setRenaming(undefined);
              }} />
          </label>
          <button type="button" className="app-button app-button-primary" onClick={() => { close(); onCreate(); }}>
            <Plus aria-hidden="true" /> 新建
          </button>
        </div>
        <div className="app-library-results">
          {rows.length === 0 ? <p className="app-library-empty" role="status">
            {wheels.length ? '没有匹配的转盘，换个关键词试试。' : '盘库还是空的。新建转盘即可开始。'}
          </p> : <ul className="app-library-list">
            {rows.map(({ wheel, index }) => {
              const label = wheelTitle(wheel);
              const number = wheelNumber(wheel, index);
              const preview = wheel.items.slice(0, 3).map((item) => item.text.trim() || '空白选项').join('、');
              return <li key={wheel.id} className="app-library-row" data-selected={wheel.id === selectedId}>
                {renaming?.id === wheel.id ? (
                  <form className="app-library-rename" onSubmit={(event) => {
                    event.preventDefault();
                    onRename(wheel, renaming.title);
                    setRenaming(undefined);
                  }}>
                    <input className="app-input" autoFocus aria-label={`重命名 ${label}（${number}）`}
                      value={renaming.title} onChange={(event) => setRenaming({ ...renaming, title: event.target.value })} />
                    <button type="submit" className="app-button app-button-primary">改名</button>
                    <button type="button" className="app-button" onClick={() => setRenaming(undefined)}>取消</button>
                  </form>
                ) : <>
                  <button type="button" className="app-library-choice"
                    aria-current={wheel.id === selectedId || undefined}
                    aria-label={`选用 ${label}（${number}）`}
                    onClick={() => { close(); onSelect(wheel.id); }}>
                    <span className="app-library-name">{label}</span>
                    <span className="app-library-preview" title={preview}>
                      {number} · {wheel.items.length} 项{preview ? ` · ${preview}` : ''}
                    </span>
                  </button>
                  <div className="app-library-actions">
                    <button type="button" className="app-button app-icon" title="复制" aria-label={`复制 ${label}（${number}）`}
                      onClick={() => { close(); onCopy(wheel); }}><Copy aria-hidden="true" /></button>
                    <button type="button" className="app-button app-icon" title="改名" aria-label={`改名 ${label}（${number}）`}
                      onClick={() => setRenaming({ id: wheel.id, title: wheel.title })}><Pencil aria-hidden="true" /></button>
                    <button type="button" className="app-button app-icon app-danger" title="删除" aria-label={`删除 ${label}（${number}）`}
                      onClick={() => {
                        if (window.confirm(`删除「${label}」（${number}）？此操作会从当前工程移除这个转盘。`)) onDelete(wheel);
                      }}><Trash2 aria-hidden="true" /></button>
                  </div>
                </>}
              </li>;
            })}
          </ul>}
          {matches > limit && <button type="button" className="app-button app-button-outline app-library-more"
            onClick={() => setLimit(limit + batchSize)}>显示更多（已显示 {rows.length} / {matches}）</button>}
        </div>
      </div>
    </dialog>
  );
}
