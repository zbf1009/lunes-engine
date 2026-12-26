// SPDX-License-Identifier: MPL-2.0

const percent = new Intl.NumberFormat('zh-CN', {
  style: 'percent',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatProbability(value: number): string {
  if (value > 0 && value < .0001) return '<0.01%';
  if (value < 1 && value > .9999) return '>99.99%';
  return percent.format(value);
}
