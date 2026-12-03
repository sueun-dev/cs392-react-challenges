import { describe, expect, it } from 'vitest';
import { buildCalendarExport } from './icsExport';
import type { Course } from './schedule';

const now = new Date('2018-09-01T12:00:00Z');
const course = (term: string, meets: string, number = '101', title = 'Intro'): Course =>
  ({ term, number, meets, title });

const unfold = (text: string) => text.replace(/\r\n /g, '');
const exportLines = (...courses: Course[]) =>
  unfold(buildCalendarExport(courses.map((item, index) => [`c${index}`, item]), now).text).split('\r\n');
const valueOf = (lines: string[], name: string) =>
  lines.slice(lines.indexOf('BEGIN:VEVENT'))
    .filter(line => line.startsWith(name))
    .map(line => line.slice(line.indexOf(':') + 1));
const byteLength = (line: string) => new TextEncoder().encode(line).length;

describe('buildCalendarExport file format', () => {
  it('wraps the events in one calendar with CRLF line endings', () => {
    const { text } = buildCalendarExport([['f101', course('Fall', 'MWF 11:00-11:50')]], now);
    expect(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(text.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n')).toBe(true);
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(text).toContain('\r\nBEGIN:VTIMEZONE\r\nTZID:America/Chicago\r\n');
  });

  it('gives each event a stable id and a timestamp', () => {
    const { text } = buildCalendarExport([['f101', course('Fall', 'MWF 11:00-11:50')]], now);
    const lines = unfold(text).split('\r\n');
    expect(lines).toContain('UID:f101-fall@cs392-react-challenges');
    expect(lines).toContain('DTSTAMP:20180901T120000Z');
  });

  it('still makes a valid empty calendar when nothing is planned', () => {
    const result = buildCalendarExport([], now);
    expect(result).toMatchObject({ exported: 0, skipped: [] });
    expect(result.text).toContain('BEGIN:VCALENDAR');
    expect(result.text).not.toContain('BEGIN:VEVENT');
  });

  it('writes the terms in quarter order', () => {
    const lines = exportLines(
      course('Spring', 'MW 10:00-11:00', '3'),
      course('Fall', 'MW 10:00-11:00', '1'),
      course('Winter', 'MW 10:00-11:00', '2'),
    );
    expect(valueOf(lines, 'SUMMARY')).toEqual(['CS 1: Intro', 'CS 2: Intro', 'CS 3: Intro']);
  });

  it('escapes commas, semicolons, backslashes and line breaks in text', () => {
    const lines = exportLines(course('Fall', 'MWF 11:00-11:50', '101', 'Concepts, Ideas; A\\B\nMore'));
    expect(valueOf(lines, 'SUMMARY')).toEqual(['CS 101: Concepts\\, Ideas\\; A\\\\B\\nMore']);
    expect(valueOf(lines, 'DESCRIPTION')).toEqual(['Fall quarter 2018-19\\, meets MWF 11:00-11:50']);
  });

  it('folds long lines at 75 bytes and keeps the text whole', () => {
    const title = 'A'.repeat(200);
    const { text } = buildCalendarExport([['f101', course('Fall', 'MWF 11:00-11:50', '101', title)]], now);
    const physical = text.split('\r\n');
    const summaryAt = physical.findIndex(line => line.startsWith('SUMMARY'));

    expect(physical.every(line => byteLength(line) <= 75)).toBe(true);
    expect(byteLength(physical[summaryAt])).toBe(75);
    expect(physical[summaryAt + 1]).toMatch(/^ A{74}$/);
    expect(valueOf(unfold(text).split('\r\n'), 'SUMMARY')).toEqual([`CS 101: ${title}`]);
  });

  it('counts bytes, not characters, and never splits a character when folding', () => {
    const title = `${'데이터 구조 '.repeat(12)}🎓🎓🎓 résumé`;
    const { text } = buildCalendarExport([['f101', course('Fall', 'MWF 11:00-11:50', '101', title)]], now);
    const physical = text.split('\r\n');

    expect(physical.every(line => byteLength(line) <= 75)).toBe(true);
    expect(physical.every(line => new TextDecoder().decode(new TextEncoder().encode(line)) === line)).toBe(true);
    expect(valueOf(unfold(text).split('\r\n'), 'SUMMARY')).toEqual([`CS 101: ${title}`]);
  });
});

describe('buildCalendarExport class dates', () => {
  it('starts on the first class day of the quarter, not always on its first day', () => {
    const starts = (term: string, meets: string) => valueOf(exportLines(course(term, meets)), 'DTSTART')[0];
    expect(starts('Fall', 'TuTh 9:30-10:50')).toBe('20180927T093000');
    expect(starts('Fall', 'MWF 11:00-11:50')).toBe('20180928T110000');
    expect(starts('Fall', 'Tu 14:00-17:00')).toBe('20181002T140000');
    expect(starts('Winter', 'MW 10:00-11:20')).toBe('20190107T100000');
    expect(starts('Winter', 'TuTh 9:30-10:50')).toBe('20190108T093000');
    expect(starts('Spring', 'MWF 10:00-10:50')).toBe('20190401T100000');
    expect(starts('Spring', 'TuTh 9:30-10:50')).toBe('20190402T093000');
  });

  it('ends each class on the same day at its end time, in Chicago time', () => {
    const lines = exportLines(course('Fall', 'MWF 12:30-13:50'));
    expect(lines).toContain('DTSTART;TZID=America/Chicago:20180928T123000');
    expect(lines).toContain('DTEND;TZID=America/Chicago:20180928T135000');
  });

  it('uses afternoon times for meetings written on a 12-hour clock', () => {
    const lines = exportLines(course('Winter', 'TuTh 3:30-4:50'));
    expect(lines).toContain('DTSTART;TZID=America/Chicago:20190108T153000');
    expect(lines).toContain('DTEND;TZID=America/Chicago:20190108T165000');
  });

  it('repeats weekly on the meeting days through the last class day', () => {
    const rule = (term: string, meets: string) => valueOf(exportLines(course(term, meets)), 'RRULE')[0];
    expect(rule('Fall', 'MWF 11:00-11:50')).toBe('FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20181208T170000Z');
    expect(rule('Winter', 'TuTh 3:30-4:50')).toBe('FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20190316T213000Z');
    expect(rule('Spring', 'MW 18:00-19:30')).toBe('FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20190609T000000Z');
  });

  it('keeps a class on the last Saturday of the quarter', () => {
    const lines = exportLines(course('Fall', 'SaSu 10:00-11:00'));
    expect(lines).toContain('DTSTART;TZID=America/Chicago:20180929T100000');
    expect(valueOf(lines, 'RRULE')).toEqual(['FREQ=WEEKLY;BYDAY=SA,SU;UNTIL=20181208T160000Z']);
  });
});

describe('buildCalendarExport days without classes', () => {
  const cancelled = (term: string, meets: string) => valueOf(exportLines(course(term, meets)), 'EXDATE');

  it('drops Thanksgiving Thursday and Friday', () => {
    expect(cancelled('Fall', 'TuTh 9:30-10:50')).toEqual(['20181122T093000']);
    expect(cancelled('Fall', 'MWF 11:00-11:50')).toEqual(['20181123T110000']);
    expect(cancelled('Fall', 'SaSu 10:00-11:00')).toEqual(['20181124T100000,20181125T100000']);
  });

  it('drops Wednesday classes only when they start at 6 p.m. or later', () => {
    expect(cancelled('Fall', 'MW 18:00-19:30')).toEqual(['20181121T180000']);
    expect(cancelled('Fall', 'MW 16:00-16:50')).toEqual([]);
    expect(cancelled('Fall', 'MWF 16:00-19:00')).toEqual(['20181123T160000']);
  });

  it('keeps Monday classes after Thanksgiving, which resume at 8 a.m.', () => {
    expect(cancelled('Fall', 'M 8:00-9:00')).toEqual([]);
    expect(cancelled('Fall', 'M 6:00-9:00')).toEqual([]);
  });

  it('drops Martin Luther King Jr. Day and Memorial Day', () => {
    expect(cancelled('Winter', 'MW 10:00-11:20')).toEqual(['20190121T100000']);
    expect(cancelled('Winter', 'TuTh 9:30-10:50')).toEqual([]);
    expect(cancelled('Spring', 'MW 18:00-19:30')).toEqual(['20190527T180000']);
    expect(cancelled('Spring', 'TuTh 9:30-10:50')).toEqual([]);
  });

  it('writes the cancelled classes with the same time zone as the start', () => {
    expect(exportLines(course('Fall', 'TuTh 9:30-10:50')))
      .toContain('EXDATE;TZID=America/Chicago:20181122T093000');
  });
});

describe('buildCalendarExport courses it cannot place', () => {
  it('reports them instead of dropping them silently', () => {
    const fall = course('Fall', 'MWF 11:00-11:50');
    const result = buildCalendarExport([
      ['f101', fall],
      ['x', { ...fall, number: '999', meets: 'TBA' }],
      ['u', { ...fall, term: 'Summer', number: '998' }],
    ], now);

    expect(result.exported).toBe(1);
    expect(result.skipped).toEqual([
      { courseId: 'x', label: 'Fall CS 999', reason: 'no meeting time' },
      { courseId: 'u', label: 'Summer CS 998', reason: 'no Summer dates' },
    ]);
    expect(result.text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });

  it('exports nothing when every course is unplaceable', () => {
    const result = buildCalendarExport([['x', course('Fall', 'TBA')]], now);
    expect(result.exported).toBe(0);
    expect(result.text).not.toContain('BEGIN:VEVENT');
  });
});
