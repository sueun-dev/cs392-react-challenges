import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Course } from '../schedule';
import CoursePlan from './CoursePlan';

const intro: Course = { term: 'Fall', number: '101', meets: 'MWF 11:00-11:50', title: 'Intro to Computing' };
const systems: Course = { term: 'Fall', number: '213', meets: 'TuTh 3:30-4:50', title: 'Intro to systems' };
const planned: [string, Course][] = [['f101', intro], ['f213', systems]];

const readText = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsText(file);
});

const renderPlan = (courses = planned, notes: Record<string, string> = {}) => {
  const onNoteChange = vi.fn();
  render(<CoursePlan courses={courses} notes={notes} onNoteChange={onNoteChange} />);
  return onNoteChange;
};

describe('CoursePlan notes', () => {
  it('shows an empty message and no note boxes when nothing is planned', () => {
    renderPlan([]);
    expect(screen.getByText(/No courses selected/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { hidden: true })).not.toBeInTheDocument();
  });

  it('shows one note box per planned course with its saved text', () => {
    renderPlan(planned, { f101: 'Ask about the project' });
    expect(screen.getByLabelText('Note for Fall CS 101')).toHaveValue('Ask about the project');
    expect(screen.getByLabelText('Note for Fall CS 213')).toHaveValue('');
  });

  it('limits the note length in the text box', () => {
    renderPlan();
    expect(screen.getByLabelText('Note for Fall CS 101')).toHaveAttribute('maxlength', '280');
  });

  it('reports the course id and the new text when a note is typed', () => {
    const onNoteChange = renderPlan();
    fireEvent.change(screen.getByLabelText('Note for Fall CS 213'), { target: { value: 'Hard' } });
    expect(onNoteChange).toHaveBeenCalledTimes(1);
    expect(onNoteChange).toHaveBeenCalledWith('f213', 'Hard');
  });

  it('shows the notes again after switching between the calendar and the list', () => {
    renderPlan(planned, { f101: 'Keep me' });
    fireEvent.click(screen.getByRole('button', { name: 'Calendar', hidden: true }));
    expect(screen.queryByLabelText('Note for Fall CS 101')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'List', hidden: true }));
    expect(screen.getByLabelText('Note for Fall CS 101')).toHaveValue('Keep me');
  });

  it('counts the planned courses on the button', () => {
    renderPlan();
    expect(screen.getByRole('button', { name: 'Course plan (2)' })).toBeInTheDocument();
  });
});

describe('CoursePlan calendar export', () => {
  const exportButton = () => screen.queryByRole('button', { name: 'Export calendar (.ics)', hidden: true });

  const stubDownloads = () => {
    const createObjectURL = vi.fn((file: Blob | MediaSource) => (file instanceof Blob ? 'blob:plan' : ''));
    const revokeObjectURL = vi.fn();
    class DownloadURL extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    }
    vi.stubGlobal('URL', DownloadURL);

    const clicked: { download: string; href: string; attached: boolean }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ download: this.download, href: this.href, attached: this.isConnected });
    });
    return { createObjectURL, revokeObjectURL, clicked };
  };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('offers a calendar file only when courses are planned', () => {
    renderPlan([]);
    expect(exportButton()).not.toBeInTheDocument();
    expect(screen.queryByText(/quarter dates/)).not.toBeInTheDocument();
  });

  it('says which academic year the dates come from', () => {
    renderPlan();
    expect(screen.getByText('The calendar file uses Northwestern 2018-19 quarter dates.')).toBeInTheDocument();
  });

  it('downloads the plan as course-plan.ics', async () => {
    const { createObjectURL, revokeObjectURL, clicked } = stubDownloads();
    renderPlan();
    fireEvent.click(exportButton()!);

    expect(clicked).toEqual([{ download: 'course-plan.ics', href: 'blob:plan', attached: true }]);
    expect(document.querySelector('a[download]')).not.toBeInTheDocument();
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:plan');

    const file = createObjectURL.mock.calls[0][0] as Blob;
    expect(file.type).toBe('text/calendar;charset=utf-8');
    const text = await readText(file);
    expect(text).toContain('SUMMARY:CS 101: Intro to Computing');
    expect(text).toContain('SUMMARY:CS 213: Intro to systems');
  });

  it('exports the courses planned at the time of the click', async () => {
    const { createObjectURL } = stubDownloads();
    const { rerender } = render(<CoursePlan courses={[planned[0]]} notes={{}} onNoteChange={vi.fn()} />);
    rerender(<CoursePlan courses={planned} notes={{}} onNoteChange={vi.fn()} />);
    fireEvent.click(exportButton()!);

    expect(await readText(createObjectURL.mock.calls[0][0] as Blob)).toContain('SUMMARY:CS 213: Intro to systems');
  });

  it('names the courses that cannot go into the calendar file', () => {
    renderPlan([...planned, ['x', { ...intro, number: '999', meets: 'TBA' }]]);
    expect(screen.getByText(/Not in the calendar file: Fall CS 999 \(no meeting time\)/)).toBeInTheDocument();
    expect(exportButton()).toBeEnabled();
  });

  it('turns the export off when no planned course can be exported', () => {
    const { createObjectURL } = stubDownloads();
    renderPlan([['x', { ...intro, number: '999', meets: 'TBA' }]]);

    expect(exportButton()).toBeDisabled();
    fireEvent.click(exportButton()!);
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
