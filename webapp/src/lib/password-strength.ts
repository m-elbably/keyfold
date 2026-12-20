// A rough strength level (1 weak … 4 strong) from length × character pool, counting repeated
// characters at most twice. ponytail: no dictionary or pattern check, so "Password1!" scores
// fair rather than weak; swap in zxcvbn if that matters.
export function passwordStrengthLevel(value: string): 0 | 1 | 2 | 3 | 4 {
  if (!value) return 0;
  let pool = 0;
  if (/[a-z]/.test(value)) pool += 26;
  if (/[A-Z]/.test(value)) pool += 26;
  if (/\d/.test(value)) pool += 10;
  if (/[^A-Za-z0-9]/.test(value)) pool += 33;
  const length = Math.min(value.length, new Set(value).size * 2);
  const bits = length * Math.log2(pool);
  return bits < 36 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
}
