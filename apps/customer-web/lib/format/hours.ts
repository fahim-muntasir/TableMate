import {
  WEEKDAYS,
  type OpeningHoursEntry,
  type Weekday,
} from '@tablemate/contracts';

export const WEEKDAY_LABELS: Readonly<Record<Weekday, string>> = {
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  saturday: 'Saturday',
  sunday: 'Sunday',
};

export interface DayHours {
  readonly day: Weekday;
  readonly label: string;
  /** Formatted intervals, e.g. `11:00 - 22:30`. Empty means closed. */
  readonly intervals: readonly string[];
}

function parseClockTime(value: string): number {
  const [hours = '0', minutes = '0'] = value.split(':');
  return Number(hours) * 60 + Number(minutes);
}

function formatInterval(entry: OpeningHoursEntry): string {
  return `${entry.opens} - ${entry.closes}`;
}

/**
 * Groups entries per weekday in calendar order. When hours exist, all seven
 * days are returned so the UI can show closed days explicitly. A null schedule
 * returns an empty list because the restaurant did not publish hours.
 */
export function groupOpeningHours(
  entries: readonly OpeningHoursEntry[] | null,
): readonly DayHours[] {
  if (entries === null || entries.length === 0) {
    return [];
  }

  return WEEKDAYS.map((day) => {
    const dayEntries = entries.filter((entry) => entry.day === day);

    return {
      day,
      label: WEEKDAY_LABELS[day],
      intervals: dayEntries.map(formatInterval),
    };
  });
}

interface ZonedClock {
  readonly weekday: Weekday;
  readonly minutesSinceMidnight: number;
}

function nextWeekday(day: Weekday): Weekday {
  const index = WEEKDAYS.indexOf(day);
  return WEEKDAYS[(index + 1) % WEEKDAYS.length] ?? 'monday';
}

function readZonedClock(now: Date, timeZone: string): ZonedClock | null {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'long',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
  } catch {
    return null;
  }

  const weekdayPart = parts.find((part) => part.type === 'weekday')?.value;
  const hourPart = parts.find((part) => part.type === 'hour')?.value;
  const minutePart = parts.find((part) => part.type === 'minute')?.value;

  if (weekdayPart === undefined || hourPart === undefined || minutePart === undefined) {
    return null;
  }

  const weekday = weekdayPart.toLowerCase();
  if (!(WEEKDAYS as readonly string[]).includes(weekday)) {
    return null;
  }

  return {
    weekday: weekday as Weekday,
    minutesSinceMidnight: Number(hourPart) * 60 + Number(minutePart),
  };
}

/**
 * Returns whether the schedule is open at `now`, or `null` when the restaurant
 * did not publish hours, the time zone is invalid, or the schedule is unusable.
 * A zero-length interval such as `00:00 - 00:00` is treated as all day.
 */
export function isOpenAt(
  entries: readonly OpeningHoursEntry[] | null,
  timeZone: string | null,
  now: Date,
): boolean | null {
  if (entries === null || entries.length === 0 || timeZone === null) {
    return null;
  }

  const clock = readZonedClock(now, timeZone);
  if (clock === null) {
    return null;
  }

  return entries.some((entry) => {
    const start = parseClockTime(entry.opens);
    const end = parseClockTime(entry.closes);
    const today = clock.weekday === entry.day;

    if (start === end) {
      return today;
    }

    if (end > start) {
      return today && clock.minutesSinceMidnight >= start && clock.minutesSinceMidnight < end;
    }

    // The interval crosses midnight, for example 22:00 - 02:00, so the tail
    // belongs to the next weekday.
    return (
      (today && clock.minutesSinceMidnight >= start) ||
      (clock.weekday === nextWeekday(entry.day) &&
        clock.minutesSinceMidnight < end)
    );
  });
}
