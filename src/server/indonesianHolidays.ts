import {
  FALLBACK_HOLIDAYS,
  type HolidayCalendar,
} from '../utils/calendar.ts';

const GOOGLE_HOLIDAY_FEED_URL =
  'https://calendar.google.com/calendar/ical/id.indonesian%23holiday%40group.v.calendar.google.com/public/basic.ics';
const GOOGLE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FALLBACK_CACHE_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

export interface IndonesianHolidayCalendar {
  holidays: HolidayCalendar;
  source: 'google' | 'fallback';
}

let cachedCalendar: (IndonesianHolidayCalendar & { expiresAt: number }) | null =
  null;

function getIcsProperty(event: string, name: string): string {
  const line = event
    .split(/\r?\n/)
    .find((item) => item.slice(0, item.indexOf(':')).split(';')[0] === name);
  if (!line) return '';
  return line.slice(line.indexOf(':') + 1);
}

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function parseIcsDate(value: string): string | null {
  const match = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function nextDateKey(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function parseIndonesianHolidayIcs(ics: string): HolidayCalendar {
  const unfolded = ics.replace(/\r?\n[ \t]/g, '');
  const events = unfolded.match(/BEGIN:VEVENT\r?\n[\s\S]*?END:VEVENT/g) || [];
  const holidays: HolidayCalendar = {};

  for (const event of events) {
    if (getIcsProperty(event, 'STATUS') === 'CANCELLED') continue;
    const description = unescapeIcsText(
      getIcsProperty(event, 'DESCRIPTION'),
    );
    if (!/hari libur nasional/i.test(description)) continue;

    const startDate = parseIcsDate(getIcsProperty(event, 'DTSTART'));
    if (!startDate) continue;
    const endDate =
      parseIcsDate(getIcsProperty(event, 'DTEND')) || nextDateKey(startDate);
    const summary =
      unescapeIcsText(getIcsProperty(event, 'SUMMARY')).trim() ||
      'Hari libur nasional';
    let cursor = startDate;
    let daysAdded = 0;

    while (cursor < endDate && daysAdded < 32) {
      holidays[cursor] = holidays[cursor]
        ? `${holidays[cursor]} / ${summary}`
        : summary;
      cursor = nextDateKey(cursor);
      daysAdded += 1;
    }
  }

  return holidays;
}

export async function getIndonesianHolidayCalendar(): Promise<IndonesianHolidayCalendar> {
  if (cachedCalendar && cachedCalendar.expiresAt > Date.now()) {
    return cachedCalendar;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(GOOGLE_HOLIDAY_FEED_URL, {
      signal: controller.signal,
      headers: { Accept: 'text/calendar' },
    });
    if (!response.ok) {
      throw new Error(`Google holiday feed returned HTTP ${response.status}.`);
    }

    const holidays = parseIndonesianHolidayIcs(await response.text());
    if (Object.keys(holidays).length === 0) {
      throw new Error('Google holiday feed contained no national holidays.');
    }

    cachedCalendar = {
      holidays,
      source: 'google',
      expiresAt: Date.now() + GOOGLE_CACHE_TTL_MS,
    };
    return cachedCalendar;
  } catch (error) {
    console.warn(
      '[holiday-calendar] Google feed unavailable; using built-in holidays.',
      error,
    );
    cachedCalendar = {
      holidays: FALLBACK_HOLIDAYS,
      source: 'fallback',
      expiresAt: Date.now() + FALLBACK_CACHE_TTL_MS,
    };
    return cachedCalendar;
  } finally {
    clearTimeout(timeoutId);
  }
}
