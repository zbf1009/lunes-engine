// SPDX-License-Identifier: MPL-2.0
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/',
  plugins: [react()],
  test: { environment: 'node' },
});
