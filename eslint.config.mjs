// SPDX-License-Identifier: MPL-2.0
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['dist/', 'dist-lunes-engine/', 'coverage/']),
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx,mts,cts}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: ['src/core/**/*.{ts,tsx,mts,cts}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          regex: '^(?!\\./)|(?:^|/)\\.\\.(?:/|$)|\\\\',
          message: '核心只能通过同目录或子目录的相对路径导入核心模块。',
        }],
      }],
      'no-restricted-syntax': ['error', {
        selector: 'ImportExpression, TSImportType',
        message: '核心请使用静态 import 声明，以便检查依赖边界。',
      }],
      'no-restricted-properties': ['error', {
        object: 'Math',
        property: 'random',
        message: '随机值必须由调用方显式传入。',
      }],
      'no-restricted-globals': ['error', {
        globals: [{ name: 'Date', message: '核心不读取系统时钟；时间必须由调用方传入。' }],
        checkGlobalObject: true,
      }],
    },
  },
);
