/** Optional operations-center number for the "Ara" / "Sorun bildir" actions. */
export const OPERATIONS_PHONE = process.env.NEXT_PUBLIC_OPERATIONS_PHONE?.replace(/\s/g, '') || '';

/** The timetable runs on Turkish time, whatever zone the phone is set to. */
export const OPERATIONS_TIME_ZONE = 'Europe/Istanbul';

const formatter = (options: Intl.DateTimeFormatOptions, locale = 'tr-TR') => {
  const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: OPERATIONS_TIME_ZONE });
  return (value: string | number | Date) => format.format(new Date(value));
};

export const formatTime = formatter({ hour: '2-digit', minute: '2-digit' });

const longDay = formatter({ weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = formatter({ weekday: 'short', day: 'numeric', month: 'short' });

/** YYYY-MM-DD on the Turkish calendar, to compare days. */
export const dayKey = formatter({ year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA');

export function formatToday(value: number) {
  return `${longDay(value)} · ${formatTime(value)}`;
}

/** "Bugün", "Yarın" or "12 Ocak Pazartesi"; in a list "12 Oca Pzt". */
export function dayLabel(value: string | Date, now: number, short = false) {
  const day = dayKey(value);
  if (day === dayKey(now)) return 'Bugün';
  if (day === dayKey(now + 24 * 60 * 60 * 1000)) return 'Yarın';
  return short ? shortDay(value) : longDay(value);
}

/** 45 → "45 dk", 89 → "1 sa 29 dk", 2000 → "1 gün". */
export function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} dk`;
  if (minutes >= 24 * 60) return `${Math.floor(minutes / (24 * 60))} gün`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} sa${rest && minutes < 6 * 60 ? ` ${rest} dk` : ''}`;
}

/** 7.2 → "7,2". */
export function formatKm(km: number) {
  return (Math.round(km * 10) / 10).toFixed(1).replace('.', ',');
}

export function shortName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

const BACK_VOWELS = 'aıou';
const VOWELS = 'aıoueiöü';
const HARD_CONSONANTS = 'fstkçşhp';

function harmony(word: string) {
  const lower = word.toLocaleLowerCase('tr-TR');
  const vowels = lower.split('').filter((char) => VOWELS.includes(char));
  const back = BACK_VOWELS.includes(vowels[vowels.length - 1] ?? 'e');
  const last = lower[lower.length - 1] ?? '';
  return { back, endsInVowel: VOWELS.includes(last), hard: HARD_CONSONANTS.includes(last) };
}

/** "Batman" → "Batman’a"; "Siirt" → "Siirt’e". */
export function dative(place: string) {
  const { back, endsInVowel } = harmony(place);
  return `${place}’${endsInVowel ? 'y' : ''}${back ? 'a' : 'e'}`;
}

/** "Batman" → "Batman’da"; "Siirt" → "Siirt’te". */
export function locative(place: string) {
  const { back, hard } = harmony(place);
  return `${place}’${hard ? 't' : 'd'}${back ? 'a' : 'e'}`;
}

/** "Batman" → "Batman’dan"; "Siirt" → "Siirt’ten". */
export function ablative(place: string) {
  return `${locative(place)}n`;
}
