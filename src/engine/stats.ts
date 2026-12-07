/**
 * Quantile with linear interpolation between order statistics
 * (Hyndman & Fan type 7, the default in R, NumPy and spreadsheets):
 * h = (n - 1) * q, result = x[floor(h)] + (h - floor(h)) * (x[floor(h)+1] - x[floor(h)]).
 */
export function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) throw new Error('quantile of empty set');
  if (q < 0 || q > 1) throw new Error(`quantile q out of range: ${q}`);
  const xs = [...values].sort((a, b) => a - b);
  const h = (xs.length - 1) * q;
  const lo = Math.floor(h);
  const hi = Math.min(lo + 1, xs.length - 1);
  return xs[lo]! + (h - lo) * (xs[hi]! - xs[lo]!);
}

export function median(values: readonly number[]): number {
  return quantile(values, 0.5);
}
