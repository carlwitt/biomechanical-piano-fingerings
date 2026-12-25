export const percent = (score: number) => Math.round(score) + '%'

export function showComfort(el: HTMLElement, score: number | undefined, fallback: string, prefix = '') {
  el.textContent = score === undefined ? fallback : prefix + percent(score)
  el.title = score === undefined ? '' : score.toFixed(1) + '% · Higher means less ergonomic stress'
}
