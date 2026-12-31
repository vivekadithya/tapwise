/** Parse an optional USD amount into exact, safe integer cents. */
export function parseAmount(text) {
  if (typeof text !== 'string') throw new RangeError('Expected a dollar amount.');
  const input = text.trim();
  if (!input) return null;
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(input);
  if (!match || !(match[1] || match[2])) throw new RangeError('Invalid dollar amount.');
  const digits = (match[1] + (match[2] ?? '').padEnd(2, '0')).replace(/^0+/, '');
  if (digits.length > 16) throw new RangeError('Amount is too large.');
  const cents = Number(digits);
  if (!Number.isSafeInteger(cents)) throw new RangeError('Amount is too large.');
  return cents;
}
