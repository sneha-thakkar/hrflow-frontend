import { eachDayOfInterval, format, isValid, isWeekend, parseISO } from 'date-fns';
import { PublicHoliday } from '../interfaces/public-holiday.interface';

export function calculateWorkingDays(
  fromDate: string,
  toDate: string,
  publicHolidays: PublicHoliday[],
): number {
  const start = parseISO(fromDate);
  const end = parseISO(toDate);

  if (!isValid(start) || !isValid(end) || end < start) {
    return 0;
  }

  const holidaySet = new Set(publicHolidays.map((holiday) => holiday.date));

  return eachDayOfInterval({ start, end }).reduce((total, day) => {
    if (isWeekend(day)) {
      return total;
    }

    const dayKey = format(day, 'yyyy-MM-dd');
    if (holidaySet.has(dayKey)) {
      return total;
    }

    return total + 1;
  }, 0);
}
