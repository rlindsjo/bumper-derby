/** Race clock as m:ss.cc, e.g. 83.456 → "1:23.45". */
export function formatTime(seconds: number): string {
  const hundredths = Math.floor(Math.max(seconds, 0) * 100 + 1e-6);
  const m = Math.floor(hundredths / 6000);
  const s = Math.floor(hundredths / 100) % 60;
  const cs = hundredths % 100;
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/** 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** What to show in the middle of the screen around the start, or null for nothing. */
export function startBanner(countdown: number, secondsSinceGo: number): string | null {
  if (countdown > 0) return String(countdown);
  if (secondsSinceGo >= 0 && secondsSinceGo < 1) return 'GO!';
  return null;
}

