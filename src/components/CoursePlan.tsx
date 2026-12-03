import { useRef, useState } from 'react';
import type { CourseNotes } from '../courseNotes';
import { academicYear, buildCalendarExport, downloadCalendar } from '../icsExport';
import type { Course } from '../schedule';
import PlanNote from './PlanNote';
import SegmentedControl from './SegmentedControl';
import WeekCalendar from './WeekCalendar';

type PlanView = 'list' | 'calendar';

const planViews = [
  { value: 'list', label: 'List' },
  { value: 'calendar', label: 'Calendar' },
] as const;

type PlanProps = {
  courses: [string, Course][];
  notes: CourseNotes;
  onNoteChange: (courseId: string, text: string) => void;
};

const PlanList = ({ courses, notes, onNoteChange }: PlanProps) => (
  <ul className="plan-list">
    {courses.map(([courseId, course]) => (
      <li key={courseId}>
        <h3>{course.term} CS {course.number}</h3>
        <p>{course.title}</p>
        <p className="plan-meeting">{course.meets}</p>
        <PlanNote course={course} value={notes[courseId] ?? ''}
          onChange={text => onNoteChange(courseId, text)} />
      </li>
    ))}
  </ul>
);

const CoursePlan = ({ courses, notes, onNoteChange }: PlanProps) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<PlanView>('list');
  const { exported, skipped } = buildCalendarExport(courses);

  return (
    <>
      <button type="button" className="action-button"
        onClick={() => dialog.current?.showModal()}>
        Course plan ({courses.length})
      </button>
      <dialog ref={dialog} aria-labelledby="course-plan-title" className="course-plan"
        data-view={view}
        onClick={event => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}>
        <div className="plan-content">
          <h2 id="course-plan-title">Course plan</h2>
          {courses.length === 0 ? (
            <p className="plan-empty">No courses selected. Click a course card to select it.</p>
          ) : (
            <>
              <SegmentedControl label="Plan view" className="plan-view-selector"
                options={planViews} value={view} onChange={setView} />
              {view === 'calendar'
                ? <WeekCalendar courses={courses} />
                : <PlanList courses={courses} notes={notes} onNoteChange={onNoteChange} />}
            </>
          )}
          {courses.length > 0 && (
            <p className="week-note">
              The calendar file uses Northwestern {academicYear} quarter dates.
            </p>
          )}
          {skipped.length > 0 && (
            <p className="week-note">
              Not in the calendar file: {skipped.map(({ label, reason }) => `${label} (${reason})`).join(', ')}.
            </p>
          )}
          <div className="plan-footer flex justify-end gap-2">
            {courses.length > 0 && (
              <button type="button" className="action-button" data-variant="secondary"
                disabled={exported === 0}
                onClick={() => downloadCalendar(buildCalendarExport(courses).text, 'course-plan.ics')}>
                Export calendar (.ics)
              </button>
            )}
            <button type="button" className="action-button"
              onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
};

export default CoursePlan;
