import { parseMeeting, type DayCode } from './meetings';
import { termOrder, type Course } from './schedule';

type TermDates = { first: string; last: string; noClasses: string[] };

export const termDates: Record<string, TermDates> = {
  Fall: { first: '2018-09-25', last: '2018-12-07', noClasses: ['2018-11-22', '2018-11-23'] },
  Winter: { first: '2019-01-07', last: '2019-03-15', noClasses: ['2019-01-21'] },
  Spring: { first: '2019-04-02', last: '2019-06-07', noClasses: ['2019-05-27'] },
};

const weekdayIndex: Record<DayCode, number> = { Su: 0, M: 1, Tu: 2, W: 3, Th: 4, F: 5, Sa: 6 };
const icsDay: Record<DayCode, string> = { Su: 'SU', M: 'MO', Tu: 'TU', W: 'WE', Th: 'TH', F: 'FR', Sa: 'SA' };
const timeZone = 'America/Chicago';
const dayMs = 24 * 60 * 60 * 1000;

const chicagoZone = [
  'BEGIN:VTIMEZONE',
  `TZID:${timeZone}`,
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:-0600',
  'TZOFFSETTO:-0500',
  'TZNAME:CDT',
  'DTSTART:19700308T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:-0500',
  'TZOFFSETTO:-0600',
  'TZNAME:CST',
  'DTSTART:19701101T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

const toDate = (isoDay: string) => new Date(`${isoDay}T00:00:00Z`);

const pad = (value: number) => String(value).padStart(2, '0');

const dayStamp = (date: Date) =>
  `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;

const timeStamp = (minutes: number) => `${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}00`;

const utcStamp = (date: Date) =>
  `${dayStamp(date)}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;

const escapeText = (text: string) =>
  text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

const foldLine = (line: string) => {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74));
    rest = rest.slice(74);
  }
  parts.push(rest);
  return parts.join('\r\n ');
};

const firstMeetingDay = (first: string, days: DayCode[]) => {
  const start = toDate(first);
  const wanted = days.map(day => weekdayIndex[day]);
  const offset = [0, 1, 2, 3, 4, 5, 6].find(step => wanted.includes((start.getUTCDay() + step) % 7)) ?? 0;
  return new Date(start.getTime() + offset * dayMs);
};

export type SkippedCourse = { courseId: string; label: string; reason: string };

export type CalendarExport = { text: string; exported: number; skipped: SkippedCourse[] };

const courseEvent = (courseId: string, course: Course, now: Date): string[] | string => {
  const dates = termDates[course.term];
  if (!dates) return `no ${course.term} dates`;

  const meeting = parseMeeting(course.meets);
  if (!meeting) return 'no meeting time';

  const start = firstMeetingDay(dates.first, meeting.days);
  const until = new Date(toDate(dates.last).getTime() + dayMs + 5 * 60 * 60 * 1000 - 1000);
  const skippedDays = dates.noClasses
    .map(toDate)
    .filter(day => meeting.days.some(code => weekdayIndex[code] === day.getUTCDay()))
    .map(day => `${dayStamp(day)}T${timeStamp(meeting.start)}`);

  return [
    'BEGIN:VEVENT',
    `UID:${courseId}-${course.term.toLowerCase()}@cs392-react-challenges`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART;TZID=${timeZone}:${dayStamp(start)}T${timeStamp(meeting.start)}`,
    `DTEND;TZID=${timeZone}:${dayStamp(start)}T${timeStamp(meeting.end)}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${meeting.days.map(day => icsDay[day]).join(',')};UNTIL=${utcStamp(until)}`,
    ...(skippedDays.length > 0 ? [`EXDATE;TZID=${timeZone}:${skippedDays.join(',')}`] : []),
    `SUMMARY:${escapeText(`CS ${course.number}: ${course.title}`)}`,
    `DESCRIPTION:${escapeText(`${course.term} quarter, meets ${course.meets}`)}`,
    'END:VEVENT',
  ];
};

const termRank = (term: string) => {
  const rank = termOrder.indexOf(term);
  return rank === -1 ? termOrder.length : rank;
};

export const buildCalendarExport = (courses: [string, Course][], now = new Date()): CalendarExport => {
  const events: string[] = [];
  const skipped: SkippedCourse[] = [];

  const ordered = [...courses].sort(([, a], [, b]) => termRank(a.term) - termRank(b.term));
  for (const [courseId, course] of ordered) {
    const event = courseEvent(courseId, course, now);
    if (typeof event === 'string') {
      skipped.push({ courseId, label: `${course.term} CS ${course.number}`, reason: event });
    } else {
      events.push(...event);
    }
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CS392 React Challenges//Course Plan//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...chicagoZone,
    ...events,
    'END:VCALENDAR',
  ];

  return {
    text: `${lines.map(foldLine).join('\r\n')}\r\n`,
    exported: courses.length - skipped.length,
    skipped,
  };
};

export const downloadCalendar = (text: string, fileName: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};
