import { parseMeeting, type DayCode, type Meeting } from './meetings';
import { termOrder, type Course } from './schedule';

type Recess = { from: string; until: string };

type TermDates = { first: string; last: string; recesses: Recess[] };

export const academicYear = '2018-19';

export const termDates: Record<string, TermDates> = {
  Fall: {
    first: '2018-09-27',
    last: '2018-12-08',
    recesses: [{ from: '2018-11-21T18:00', until: '2018-11-26T08:00' }],
  },
  Winter: {
    first: '2019-01-07',
    last: '2019-03-16',
    recesses: [{ from: '2019-01-21T00:00', until: '2019-01-22T00:00' }],
  },
  Spring: {
    first: '2019-04-01',
    last: '2019-06-08',
    recesses: [{ from: '2019-05-27T00:00', until: '2019-05-28T00:00' }],
  },
};

const weekdayIndex: Record<DayCode, number> = { Su: 0, M: 1, Tu: 2, W: 3, Th: 4, F: 5, Sa: 6 };
const icsDay: Record<DayCode, string> = { Su: 'SU', M: 'MO', Tu: 'TU', W: 'WE', Th: 'TH', F: 'FR', Sa: 'SA' };
const timeZone = 'America/Chicago';
const minuteMs = 60 * 1000;
const dayMs = 24 * 60 * minuteMs;
const standardOffsetMs = 6 * 60 * minuteMs;
const firstLineBytes = 75;
const nextLineBytes = 74;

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

const wallClock = (dateTime: string) => new Date(`${dateTime}Z`).getTime();

const dayStart = (day: string) => wallClock(`${day}T00:00`);

const pad = (value: number) => String(value).padStart(2, '0');

const dayStamp = (date: Date) =>
  `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;

const clockStamp = (date: Date) =>
  `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;

const localStamp = (time: number) => {
  const date = new Date(time);
  return `${dayStamp(date)}T${clockStamp(date)}`;
};

const utcStamp = (time: number) => `${localStamp(time)}Z`;

const escapeText = (text: string) =>
  text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

const encoder = new TextEncoder();

const foldLine = (line: string) => {
  const parts: string[] = [];
  let part = '';
  let size = 0;
  let limit = firstLineBytes;

  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (size + bytes > limit) {
      parts.push(part);
      part = '';
      size = 0;
      limit = nextLineBytes;
    }
    part += character;
    size += bytes;
  }
  parts.push(part);
  return parts.join('\r\n ');
};

const meetsOn = (meeting: Meeting, day: number) =>
  meeting.days.some(code => weekdayIndex[code] === new Date(day).getUTCDay());

const classStarts = (meeting: Meeting, from: number, until: number) => {
  const starts: number[] = [];
  for (let day = Math.floor(from / dayMs) * dayMs; day < until; day += dayMs) {
    const start = day + meeting.start * minuteMs;
    if (meetsOn(meeting, day) && start >= from && start < until) starts.push(start);
  }
  return starts;
};

export type SkippedCourse = { courseId: string; label: string; reason: string };

export type CalendarExport = { text: string; exported: number; skipped: SkippedCourse[] };

const courseEvent = (courseId: string, course: Course, now: Date): string[] | string => {
  const dates = termDates[course.term];
  if (!dates) return `no ${course.term} dates`;

  const meeting = parseMeeting(course.meets);
  if (!meeting) return 'no meeting time';

  const termEnd = dayStart(dates.last) + dayMs;
  const [first] = classStarts(meeting, dayStart(dates.first), termEnd);
  if (first === undefined) return `no class days in ${course.term}`;

  const length = (meeting.end - meeting.start) * minuteMs;
  const lastDayStart = dayStart(dates.last) + meeting.start * minuteMs;
  const cancelled = dates.recesses
    .flatMap(({ from, until }) => classStarts(meeting, wallClock(from), wallClock(until)))
    .filter(start => start >= first && start < termEnd);

  return [
    'BEGIN:VEVENT',
    `UID:${courseId}-${course.term.toLowerCase()}@cs392-react-challenges`,
    `DTSTAMP:${utcStamp(now.getTime())}`,
    `DTSTART;TZID=${timeZone}:${localStamp(first)}`,
    `DTEND;TZID=${timeZone}:${localStamp(first + length)}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${meeting.days.map(day => icsDay[day]).join(',')};UNTIL=${utcStamp(lastDayStart + standardOffsetMs)}`,
    ...(cancelled.length > 0 ? [`EXDATE;TZID=${timeZone}:${cancelled.map(localStamp).join(',')}`] : []),
    `SUMMARY:${escapeText(`CS ${course.number}: ${course.title}`)}`,
    `DESCRIPTION:${escapeText(`${course.term} quarter ${academicYear}, meets ${course.meets}`)}`,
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
