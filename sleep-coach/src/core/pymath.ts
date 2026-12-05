/**
 * Numeric helpers that reproduce Python's behaviour exactly, so the TypeScript
 * port gives the same numbers as data/reference.py.
 */

/** Split a finite double into an exact integer mantissa and power-of-two exponent: x = m * 2^e. */
function decompose(x: number): { m: bigint; e: number } {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const hi = view.getUint32(0);
  const lo = view.getUint32(4);
  const sign = hi >>> 31 ? -1n : 1n;
  const exp = (hi >>> 20) & 0x7ff;
  let mant = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let e: number;
  if (exp === 0) {
    e = -1074; // subnormal
  } else {
    mant |= 1n << 52n;
    e = exp - 1075;
  }
  return { m: sign * mant, e };
}

/** Round the exact rational num/den (den > 0) to an integer, ties to even. */
function roundHalfEven(num: bigint, den: bigint): bigint {
  const neg = num < 0n;
  const a = neg ? -num : num;
  let q = a / den;
  const r2 = (a - q * den) * 2n;
  if (r2 > den || (r2 === den && q % 2n === 1n)) q += 1n;
  return neg ? -q : q;
}

/** Python's round(x, ndigits): exact value of the double, rounded half to even. */
export function pyRound(x: number, ndigits = 0): number {
  if (!Number.isFinite(x) || x === 0) return x;
  const { m, e } = decompose(x);
  let num = m;
  let den = 1n;
  if (e >= 0) num *= 1n << BigInt(e);
  else den = 1n << BigInt(-e);
  if (ndigits >= 0) {
    const scale = 10n ** BigInt(ndigits);
    const q = roundHalfEven(num * scale, den);
    return Number(q) / Number(scale);
  }
  const scale = 10n ** BigInt(-ndigits);
  const q = roundHalfEven(num, den * scale);
  return Number(q * scale);
}

/** Python's % for numbers: the result has the sign of the divisor. */
export function pyMod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

export function mean(xs: number[]): number {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

/** Population standard deviation, like statistics.pstdev. */
export function pstdev(xs: number[]): number {
  const mu = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - mu) ** 2, 0) / xs.length);
}
