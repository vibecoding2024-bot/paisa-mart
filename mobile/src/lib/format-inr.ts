/**
 * Display-only rupee formatting with Indian digit grouping: "5000.00" → "₹5,000.00", "2500000" → "₹25,00,000.00".
 * Never use the result as an input value or send it to the API: amounts there stay plain decimal strings.
 */
const AMOUNT = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

/** "1234567" → "12,34,567" (last three digits, then pairs). */
export function groupIndianDigits(digits: string): string {
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
}

/** Formats a server amount string. Anything that is not a plain amount is shown unchanged after ₹, never hidden. */
export function formatInr(value: string | null | undefined): string {
  const text = String(value ?? '').trim();
  const match = AMOUNT.exec(text);
  if (!match) return '₹' + text;
  const whole = match[2].replace(/^0+(?=\d)/, '');
  const fraction = (match[3] ?? '').padEnd(2, '0');
  const negative = match[1] === '-' && /[1-9]/.test(whole + fraction);
  return (negative ? '-' : '') + '₹' + groupIndianDigits(whole) + '.' + fraction;
}

/** Same as formatInr, from integer paise. */
export function formatInrPaise(paise: number): string {
  const abs = Math.abs(Math.trunc(paise));
  return formatInr((paise < 0 ? '-' : '') + Math.floor(abs / 100) + '.' + String(abs % 100).padStart(2, '0'));
}
