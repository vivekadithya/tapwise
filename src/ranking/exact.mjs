const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);

export function fraction(numerator, denominator = 1) {
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  let a = n < 0n ? -n : n;
  let b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: n / a, denominator: d / a };
}

export function add(a, b) {
  return fraction(a.numerator * b.denominator + b.numerator * a.denominator,
    a.denominator * b.denominator);
}

export function subtract(a, b) {
  return fraction(a.numerator * b.denominator - b.numerator * a.denominator,
    a.denominator * b.denominator);
}

export function multiply(a, b) {
  return fraction(a.numerator * b.numerator, a.denominator * b.denominator);
}

export function compare(a, b) {
  const difference = a.numerator * b.denominator - b.numerator * a.denominator;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

export function toRatio(value) {
  const { numerator, denominator } = value;
  if (numerator > maxSafe || denominator > maxSafe) return null;
  return { numerator: Number(numerator), denominator: Number(denominator) };
}

export function roundCents(value) {
  const { numerator, denominator } = value;
  const rounded = (2n * numerator + denominator) / (2n * denominator);
  return rounded <= maxSafe ? Number(rounded) : null;
}
