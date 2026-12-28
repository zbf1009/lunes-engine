// SPDX-License-Identifier: MPL-2.0

import { Component, lazy, Suspense, type ReactNode } from 'react';
import type { WheelLibraryProps } from './WheelLibrary';

const WheelLibrary = lazy(() => import('./WheelLibrary').then(({ WheelLibrary }) => ({ default: WheelLibrary })));

class LibraryBoundary extends Component<{ children: ReactNode; onDismiss: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="app-file-notice app-error" role="alert">
      <span>盘库未能加载。请先保存工程，再重新载入页面。</span>
      <button type="button" className="app-button" onClick={this.props.onDismiss}>关闭提示</button>
    </div>;
  }
}

export function LibraryDialog({ onDismiss, ...props }: WheelLibraryProps & { onDismiss: () => void }) {
  return <LibraryBoundary onDismiss={onDismiss}>
    <Suspense fallback={<div className="app-file-notice" onKeyDown={(event) => {
      if (event.key === 'Escape') onDismiss();
    }}>
      <span role="status">正在加载盘库…</span>
      <button type="button" className="app-button" autoFocus onClick={onDismiss}>取消</button>
    </div>}>
      <WheelLibrary {...props} />
    </Suspense>
  </LibraryBoundary>;
}
