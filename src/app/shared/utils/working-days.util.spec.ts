import { PublicHoliday } from '../interfaces/public-holiday.interface';
import { calculateWorkingDays } from './working-days.util';

describe('calculateWorkingDays', () => {
  it('excludes weekends in a simple range', () => {
    expect(calculateWorkingDays('2026-05-04', '2026-05-08', [])).toBe(5);
    expect(calculateWorkingDays('2026-05-08', '2026-05-11', [])).toBe(2);
  });

  it('excludes configured public holidays', () => {
    const holidays: PublicHoliday[] = [
      {
        id: 'holiday-1',
        name: 'Test Holiday',
        date: '2026-05-06',
        year: 2026,
        description: 'Mid-week holiday',
      },
    ];

    expect(calculateWorkingDays('2026-05-04', '2026-05-08', holidays)).toBe(4);
  });

  it('returns 0 for invalid or reversed ranges', () => {
    expect(calculateWorkingDays('2026-05-09', '2026-05-08', [])).toBe(0);
    expect(calculateWorkingDays('', '2026-05-08', [])).toBe(0);
  });
});
