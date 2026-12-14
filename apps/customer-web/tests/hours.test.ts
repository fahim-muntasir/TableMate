import type { OpeningHoursEntry } from '@tablemate/contracts';
import { describe, expect, it } from 'vitest';
import { groupOpeningHours, isOpenAt } from '../lib/format/hours';
import { restaurantFixture } from './fixtures';

const MONDAY_LUNCH = new Date('2026-12-14T06:30:00.000Z'); // 12:30 Dhaka
const MONDAY_EARLY = new Date('2026-12-14T04:30:00.000Z'); // 10:30 Dhaka
const SUNDAY_LATE = new Date('2026-12-13T17:00:00.000Z'); // 23:00 Dhaka
const FRIDAY_LATE = new Date('2026-12-18T17:00:00.000Z'); // 23:00 Dhaka

const overnight: readonly OpeningHoursEntry[] = [
  { day: 'monday', opens: '22:00', closes: '02:00' },
];

describe('groupOpeningHours', () => {
  it('returns no days when hours are not published', () => {
    expect(groupOpeningHours(null)).toEqual([]);
    expect(groupOpeningHours([])).toEqual([]);
  });

  it('returns all seven days in calendar order when hours exist', () => {
    const days = groupOpeningHours(restaurantFixture.openingHours);

    expect(days).toHaveLength(7);
    expect(days.map((day) => day.day)).toEqual([
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
      'sunday',
    ]);
    expect(days[0]?.intervals).toEqual(['11:00 - 22:30']);
  });

  it('marks days without entries as closed', () => {
    const days = groupOpeningHours([
      { day: 'monday', opens: '09:00', closes: '12:00' },
    ]);

    expect(days.find((day) => day.day === 'monday')?.intervals).toEqual([
      '09:00 - 12:00',
    ]);
    expect(days.find((day) => day.day === 'tuesday')?.intervals).toEqual([]);
  });

  it('keeps multiple intervals for split service', () => {
    const days = groupOpeningHours([
      { day: 'friday', opens: '12:00', closes: '15:00' },
      { day: 'friday', opens: '18:00', closes: '23:00' },
    ]);

    expect(days.find((day) => day.day === 'friday')?.intervals).toEqual([
      '12:00 - 15:00',
      '18:00 - 23:00',
    ]);
  });
});

describe('isOpenAt', () => {
  it('reports open and closed using the restaurant time zone', () => {
    expect(
      isOpenAt(
        restaurantFixture.openingHours,
        restaurantFixture.timezone,
        MONDAY_LUNCH,
      ),
    ).toBe(true);
    expect(
      isOpenAt(
        restaurantFixture.openingHours,
        restaurantFixture.timezone,
        MONDAY_EARLY,
      ),
    ).toBe(false);
    expect(
      isOpenAt(
        restaurantFixture.openingHours,
        restaurantFixture.timezone,
        SUNDAY_LATE,
      ),
    ).toBe(false);
    expect(
      isOpenAt(
        restaurantFixture.openingHours,
        restaurantFixture.timezone,
        FRIDAY_LATE,
      ),
    ).toBe(true);
  });

  it('uses the restaurant weekday rather than the UTC weekday', () => {
    // Monday 02:00 in Dhaka is still Sunday in UTC.
    const mondayEarlyDhaka = new Date('2026-12-13T20:00:00.000Z');

    expect(
      isOpenAt([{ day: 'monday', opens: '00:00', closes: '05:00' }], 'Asia/Dhaka', mondayEarlyDhaka),
    ).toBe(true);
    expect(
      isOpenAt([{ day: 'sunday', opens: '00:00', closes: '23:59' }], 'Asia/Dhaka', mondayEarlyDhaka),
    ).toBe(false);
  });

  it('handles intervals that cross midnight', () => {
    expect(isOpenAt(overnight, 'Asia/Dhaka', MONDAY_LUNCH)).toBe(false);
    expect(
      isOpenAt(overnight, 'Asia/Dhaka', new Date('2026-12-14T17:30:00.000Z')),
    ).toBe(true); // Monday 23:30
    expect(
      isOpenAt(overnight, 'Asia/Dhaka', new Date('2026-12-14T19:00:00.000Z')),
    ).toBe(true); // Tuesday 01:00
    expect(
      isOpenAt(overnight, 'Asia/Dhaka', new Date('2026-12-14T21:00:00.000Z')),
    ).toBe(false); // Tuesday 03:00
  });

  it('treats a zero-length interval as all day', () => {
    expect(
      isOpenAt(
        [{ day: 'monday', opens: '00:00', closes: '00:00' }],
        'Asia/Dhaka',
        MONDAY_LUNCH,
      ),
    ).toBe(true);
  });

  it('returns null when the schedule or time zone is unusable', () => {
    expect(isOpenAt(null, 'Asia/Dhaka', MONDAY_LUNCH)).toBeNull();
    expect(isOpenAt([], 'Asia/Dhaka', MONDAY_LUNCH)).toBeNull();
    expect(
      isOpenAt(restaurantFixture.openingHours, null, MONDAY_LUNCH),
    ).toBeNull();
    expect(
      isOpenAt(restaurantFixture.openingHours, 'Not/AZone', MONDAY_LUNCH),
    ).toBeNull();
  });
});
