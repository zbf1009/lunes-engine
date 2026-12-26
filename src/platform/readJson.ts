// SPDX-License-Identifier: MPL-2.0

/** 不能将表示范围之外的非零权重悄悄导成禁止抽取。 */
export function readJson(text: string): unknown {
  return JSON.parse(text, (key: string, value: unknown, context?: { source?: string }) => {
    if (key === 'weight' && value === 0 && context?.source && /[1-9]/.test(context.source.split(/[eE]/, 1)[0])) {
      throw new Error('文件中的权重太小，请调整后重新导入。');
    }
    return value;
  });
}
