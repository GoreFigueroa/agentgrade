/** Wilson score interval for k successes in n trials, 95% (z = 1.96), as fractions. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const p = k / n, z2 = z * z, d = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / d, half = (z / d) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

/** "41.3% (95% CI 32.9-50.3%)" style: the interval of k of n, in percent with one decimal. */
export const ci = (k: number, n: number) => wilson(k, n).map((x) => (100 * x).toFixed(1)).join('–') + '%';
