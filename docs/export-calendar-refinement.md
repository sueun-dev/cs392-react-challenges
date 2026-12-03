# Export calendar refinement

Baseline: commit `efaaa69` (`Export the course plan as an .ics calendar file`).

## Specification prompt

Review the existing Export calendar code for mistakes and fix them, without adding features. Check the quarter dates against the registrar's 2018-19 calendar, make long and non-English text follow the iCalendar rules, make the download test clean up after itself, add the missing test cases, and check the exported file with a real iCalendar parser.

## AI use

AI wrote the export code in the baseline commit. In this revision AI read the quarter dates from the registrar's calendar and corrected them, rewrote the line folding and the rule for cancelled classes, and wrote the new tests. AI also ran the linter, the tests, the build, and the parser check described below.

## What changed and why

| Area | Before refinement | After refinement | Reason |
| --- | --- | --- | --- |
| Quarter dates | Estimated from the exam weeks: Fall started September 25, Spring started April 2, and every quarter ended on a Friday. | Read from the [registrar's 2018-19 calendar](https://www.registrar.northwestern.edu/documents/calendars/2018-19-nu-academic-calendar.pdf): Fall September 27 to December 8, Winter January 7 to March 16, Spring April 1 to June 8. | Two start dates were wrong, so the file had classes on days before the quarter began or missed the first Monday. Quarters end on a Saturday. |
| Days without classes | A list of whole days: Thanksgiving Thursday and Friday, Martin Luther King Jr. Day, Memorial Day. | A list of periods with a start and an end time. Thanksgiving runs from Wednesday 6 p.m. to Monday 8 a.m. | The calendar cancels Wednesday evening classes, and weekend classes inside the break. |
| Finding class days | One function found the first class day, and a separate filter matched holidays to weekdays. | One function, `classStarts`, lists the start of every class between two times. It finds the first class and the cancelled classes. | One rule decides when a course meets. |
| End of the weekly repeat | A fixed time, 04:59:59 UTC after the last day. In winter that is 10:59 p.m. Chicago time. | The class start time on the last class day, written with the standard-time offset. | It is right for any start time, in standard time and in daylight time. |
| Line folding | A line was cut every 74 characters. | A line is cut at 75 bytes, later lines at 74 bytes plus the leading space, and never inside a character. | The iCalendar standard counts bytes. A Korean title or an emoji made lines longer than allowed. |
| Plan dialog | Nothing said which year the dates come from. | A note says the file uses the 2018-19 quarter dates, and each event description names the year. | The events are placed in 2018 and 2019, which is surprising without a hint. |
| Download test | The test replaced `URL` with a plain object and cleaned up on its last lines. | The test replaces `URL` with a subclass and cleans up in `afterEach`. It also reads the downloaded file. | A failing test left the fake `URL` in place for the next tests. |
| Tests | 10 tests for the export. | 25 tests for the export: first class day in each quarter, the last Saturday, each break, the 6 p.m. and 8 a.m. edges, weekend classes, folding by bytes, escaping, quarter order, an empty plan, and the disabled button. | The earlier tests passed with the wrong dates, because they repeated the same wrong dates. |

## Relevant code comparison

### Before refinement

```ts
// icsExport.ts
export const termDates: Record<string, TermDates> = {
  Fall: { first: '2018-09-25', last: '2018-12-07', noClasses: ['2018-11-22', '2018-11-23'] },
  Winter: { first: '2019-01-07', last: '2019-03-15', noClasses: ['2019-01-21'] },
  Spring: { first: '2019-04-02', last: '2019-06-07', noClasses: ['2019-05-27'] },
};

const skippedDays = dates.noClasses
  .map(toDate)
  .filter(day => meeting.days.some(code => weekdayIndex[code] === day.getUTCDay()))
  .map(day => `${dayStamp(day)}T${timeStamp(meeting.start)}`);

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
```

### After refinement

```ts
// icsExport.ts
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

const classStarts = (meeting: Meeting, from: number, until: number) => {
  const starts: number[] = [];
  for (let day = Math.floor(from / dayMs) * dayMs; day < until; day += dayMs) {
    const start = day + meeting.start * minuteMs;
    if (meetsOn(meeting, day) && start >= from && start < until) starts.push(start);
  }
  return starts;
};

const [first] = classStarts(meeting, dayStart(dates.first), termEnd);
const cancelled = dates.recesses
  .flatMap(({ from, until }) => classStarts(meeting, wallClock(from), wallClock(until)))
  .filter(start => start >= first && start < termEnd);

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
```

The download function, the button, the escaping of text, and the time zone block did not change.

## Optimization notes

- `icsExport.ts` went from 148 lines to 195. The new lines are the break periods, `classStarts`, and the folding by bytes.
- Folding by bytes encodes one character at a time. Building the file for all 91 courses takes about 6 ms in Node, and a plan holds only a few courses, so there is no faster path and no cache.
- The dialog builds the export on each render to know which courses are skipped. For a plan of a few courses this is well under a millisecond, so there is no `useMemo`.

## Verification

- Lint and the production build passed.
- All 132 tests passed in 13 test files (117 before this refinement).
- The code was broken on purpose in 12 ways, one at a time: fold at 76 bytes, fold by characters, Thanksgiving from midnight, break end included, Fall starting September 25, Fall ending on Friday, the daylight-time offset for the end of the repeat, no `revokeObjectURL`, the link left in the page, no backslash escaping, quarters not sorted, and LF line endings. Each one made at least one test fail.
- The exported file for all 91 courses in the live data, plus a Korean and emoji title, a weekend course, and an evening course, was read with the ical.js 2 parser. It was run outside the repository and is not a project dependency. The parser listed 2,142 class meetings for 94 courses. All of them matched a list written separately from the registrar's calendar, and every time matched Chicago time from the system time zone data (972 meetings in standard time, 1,170 in daylight time). No line was longer than 75 bytes.
- The plan dialog was opened in a browser at about 800 px with two Fall courses. The note and the button were in place, and the file content for those two courses was correct.
- Not checked: the browser saving the file to disk, because the check stopped at the download link. Importing the file into Google Calendar, Apple Calendar, or Outlook was also not checked.

## Known limitations

- The dates are fixed to 2018-19 in the code, because the course data has no year or dates. Another year needs an edit of `termDates`. Storing the dates in the database would remove this.
- There are no Summer dates, so a Summer course is left out of the file and named in the dialog.
- The Weinberg reading period is not applied. Every course repeats until the last class day.
- Final exams are not in the file.
- Every time is written in Chicago time.
- Events have no location, because the course data has none.
