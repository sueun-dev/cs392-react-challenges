import { describe, expect, it } from 'vitest';
import { buildCalendarExport } from './icsExport';
import type { Course } from './schedule';

const now = new Date('2018-09-01T12:00:00Z');
const intro: Course = { term: 'Fall', number: '101', meets: 'MWF 11:00-11:50', title: 'Concepts, Philosophy; Connections' };
const systems: Course = { term: 'Winter', number: '213', meets: 'TuTh 3:30-4:50', title: 'Intro to systems' };
const spring: Course = { term: 'Spring', number: '336', meets: 'MW 18:00-19:30', title: 'Algorithms' };

const unfold = (text: string) => text.replace(/\r\n /g, '');
const lines = (text: string) => unfold(text).split('\r\n');

describe('buildCalendarExport', () => {
  it('wraps the events in one calendar with CRLF line endings', () => {
    const { text } = buildCalendarExport([['f101', intro]], now);
    expect(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text.replace(/\r\n/g, '')).not.toContain('\n');
    expect(lines(text)).toContain('TZID:America/Chicago');
  });

  it('repeats a course weekly from its first class day to the end of the quarter', () => {
    const output = lines(buildCalendarExport([['f101', intro]], now).text);
    expect(output).toContain('DTSTART;TZID=America/Chicago:20180926T110000');
    expect(output).toContain('DTEND;TZID=America/Chicago:20180926T115000');
    expect(output).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20181208T045959Z');
    expect(output).toContain('UID:f101-fall@cs392-react-challenges');
    expect(output).toContain('DTSTAMP:20180901T120000Z');
  });

  it('skips holidays that fall on a meeting day', () => {
    const fall = lines(buildCalendarExport([['f101', intro]], now).text);
    expect(fall).toContain('EXDATE;TZID=America/Chicago:20181123T110000');

    const winter = lines(buildCalendarExport([['w213', systems]], now).text);
    expect(winter.some(line => line.startsWith('EXDATE'))).toBe(false);

    const late = lines(buildCalendarExport([['s336', spring]], now).text);
    expect(late).toContain('EXDATE;TZID=America/Chicago:20190527T180000');
  });

  it('uses afternoon times for 12-hour meeting times', () => {
    const output = lines(buildCalendarExport([['w213', systems]], now).text);
    expect(output).toContain('DTSTART;TZID=America/Chicago:20190108T153000');
    expect(output).toContain('DTEND;TZID=America/Chicago:20190108T165000');
  });

  it('escapes commas and semicolons in the summary', () => {
    const output = lines(buildCalendarExport([['f101', intro]], now).text);
    expect(output).toContain('SUMMARY:CS 101: Concepts\\, Philosophy\\; Connections');
  });

  it('folds lines longer than 75 characters', () => {
    const long = { ...intro, title: 'A'.repeat(200) };
    const { text } = buildCalendarExport([['f101', long]], now);
    expect(text.split('\r\n').every(line => line.length <= 75)).toBe(true);
    expect(lines(text)).toContain(`SUMMARY:CS 101: ${'A'.repeat(200)}`);
  });

  it('reports courses it cannot place instead of dropping them silently', () => {
    const result = buildCalendarExport([
      ['f101', intro],
      ['x', { ...intro, number: '999', meets: 'TBA' }],
      ['u', { ...intro, term: 'Summer', number: '998' }],
    ], now);
    expect(result.exported).toBe(1);
    expect(result.skipped).toEqual([
      { courseId: 'x', label: 'Fall CS 999', reason: 'no meeting time' },
      { courseId: 'u', label: 'Summer CS 998', reason: 'no Summer dates' },
    ]);
    expect(lines(result.text).filter(line => line === 'BEGIN:VEVENT')).toHaveLength(1);
  });
});
