// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WorkspaceCalendar, {
  calendarRange,
  positionEvents,
  type CalendarMode,
} from './WorkspaceCalendar';
import { api, meetingsApi, type MeetingRecord } from './api';
import MeetingsPanel from './MeetingsPanel';
import {buildCalendarPrintHtml,requestCalendarPrint} from './calendarPrint';
const date = new Date(2026, 10, 20);
const record = (id: string, start: Date, end: Date): MeetingRecord => ({
  id,
  title: 'Planning ' + id,
  agenda: '',
  starts_at: start.toISOString(),
  ends_at: end.toISOString(),
  time_zone: 'UTC',
  meeting_url: '',
  notes: '',
  call_ended: false,
  organizer_in_call: false,
  cancelled: false,
  revision: 1,
  organizer: { id: 'owner', full_name: 'Owner', email: 'owner@example.test' },
  channel: null,
  my_response: 'accepted',
  attendees: [],
  action_items: [],
});
const meeting = record(
  'A',
  new Date(2026, 10, 20, 10),
  new Date(2026, 10, 20, 11),
);
function props(mode: CalendarMode = 'Month') {
  return {
    date,
    mode,
    events: [meeting],
    selectedId: '',
    userId: 'owner',
    query: '',
    loading: false,
    busy: false,
    onDate: vi.fn(),
    onMode: vi.fn(),
    onQuery: vi.fn(),
    onOpen: vi.fn(),
    onCreate: vi.fn(),
    onRefresh: vi.fn(),
  };
}
afterEach(cleanup);
describe('Calendar date ranges and event placement', () => {
  it('uses Monday starts and a five-day work week without UTC date conversion', () => {
    const month = calendarRange(date, 'Month');
    expect(month.from.getDay()).toBe(1);
    expect(month.from.getDate()).toBe(26);
    expect(month.from.getMonth()).toBe(9);
    const work = calendarRange(date, 'Work week');
    expect(work.from.getDay()).toBe(1);
    expect(work.to.getDay()).toBe(6);
    expect(work.from.getDate()).toBe(16);
    expect(calendarRange(date, 'Day').from.getDate()).toBe(20);
  });
  it('places overlapping events side by side and reuses columns once free', () => {
    const events = [
      meeting,
      record(
        'B',
        new Date(2026, 10, 20, 10, 30),
        new Date(2026, 10, 20, 11, 30),
      ),
      record('C', new Date(2026, 10, 20, 11), new Date(2026, 10, 20, 12)),
    ];
    const positioned = positionEvents(events, date);
    expect(positioned.map((x) => x.columns)).toEqual([2, 2, 2]);
    expect(positioned.map((x) => x.column)).toEqual([0, 1, 0]);
  });
  it('clips an overnight meeting to each displayed day', () => {
    const overnight = record(
      'night',
      new Date(2026, 10, 19, 23, 30),
      new Date(2026, 10, 20, 0, 30),
    );
    expect(positionEvents([overnight], date)[0].start).toBe(0);
    expect(positionEvents([overnight], date)[0].end).toBe(30);
    expect(positionEvents([overnight], new Date(2026, 10, 19))[0].end).toBe(
      1440,
    );
  });
});
describe('Workspace calendar controls', () => {
  it('opens an existing event and filters the calendar without changing its data', async () => {
    const p = props();
    const user = userEvent.setup();
    render(<WorkspaceCalendar {...p} />);
    await user.click(screen.getAllByRole('button', { name: /Planning A/ })[0]);
    expect(p.onOpen).toHaveBeenCalledWith('A');
    await user.click(
      screen.getByRole('checkbox', { name: 'Workspace meetings' }),
    );
    expect(screen.queryByRole('button', { name: /Planning A/ })).toBeNull();
    expect(p.events).toHaveLength(1);
  });
  it('switches views and selects a mini-calendar date', async () => {
    const p = props(),
      user = userEvent.setup();
    render(<WorkspaceCalendar {...p} />);
    await user.click(
      within(
        screen.getByRole('navigation', { name: 'Calendar views' }),
      ).getByRole('button', { name: 'Work week' }),
    );
    expect(p.onMode).toHaveBeenCalledWith('Work week');
    await user.click(
      screen.getByRole('button', {
        name: 'Select Saturday, November 21, 2026',
      }),
    );
    expect(p.onDate.mock.calls[0][0].getDate()).toBe(21);
  });
  it('prefills new events from the selected day and time slot', async () => {
    const p = props('Day'),
      user = userEvent.setup();
    render(<WorkspaceCalendar {...p} />);
    await user.click(
      screen.getByRole('button', {
        name: 'Create event Friday, November 20, 2026 at 14:00',
      }),
    );
    const value = p.onCreate.mock.calls[0][0];
    expect(value.getDate()).toBe(20);
    expect(value.getHours()).toBe(14);
  });
  it('filters organized and invited meetings independently', async () => {
    const p = props(),
      user = userEvent.setup();
    render(<WorkspaceCalendar {...p} />);
    await user.click(screen.getByRole('button', { name: 'Filter calendar' }));
    await user.click(screen.getByRole('checkbox', { name: 'Organized by me' }));
    expect(screen.queryByRole('button', { name: /Planning A/ })).toBeNull();
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Invited meetings',
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
  });
});


describe('Meetings to Calendar synchronization', () => {
  it('opens the date of a meeting created in Meetings and loads it in Calendar', async () => {
    const future = new Date();
    future.setMonth(future.getMonth() + 2, 15);
    future.setHours(10, 0, 0, 0);
    const end = new Date(future.getTime() + 60 * 60000);
    const scheduled = record('future', future, end);
    const chatCall = {...record('chat', future, end), title: 'Private chat call', is_chat_call: true};
    let created = false;
    const list = vi.spyOn(meetingsApi, 'list').mockImplementation(async (from, to) => ({
      results: created && future < new Date(to) && end > new Date(from) ? [scheduled, chatCall] : [],
      limit: 500,
    }));
    const create = vi.spyOn(meetingsApi, 'create').mockImplementation(async () => { created = true; return scheduled; });
    vi.spyOn(meetingsApi, 'detail').mockResolvedValue(scheduled);
    vi.spyOn(api, 'chatDirectory').mockResolvedValue({departments: [], teams: [], members: [], can_manage: true, can_create_groups: true, can_assign_tasks: true});
    const saved = vi.fn(), open = vi.fn(), changed = vi.fn();
    const panelProps = {workspaceId: 'workspace', userId: 'owner', members: [], teams: [], callsEnabled: false, onChanged: changed};
    const user = userEvent.setup();
    const view = render(<MeetingsPanel {...panelProps} onMeetingSaved={saved} onOpenCalendar={open}/>);
    try {
      await user.click(screen.getByRole('button', {name:'Schedule meeting'}));
      const dialog = within(screen.getByRole('dialog', {name:'Schedule meeting'}));
      await user.type(dialog.getByLabelText('Meeting title'), scheduled.title);
      const inputValue = (value:Date) => new Date(value.getTime()-value.getTimezoneOffset()*60000).toISOString().slice(0,16);
      fireEvent.change(dialog.getByLabelText('Starts'), {target:{value:inputValue(future)}});
      fireEvent.change(dialog.getByLabelText('Ends'), {target:{value:inputValue(end)}});
      await user.click(dialog.getByRole('button', {name:'Create meeting'}));
      await waitFor(() => expect(saved).toHaveBeenCalledWith(scheduled));
      expect(create).toHaveBeenCalledOnce();
      await user.click(await screen.findByRole('button', {name:'View in calendar'}));
      expect(open).toHaveBeenCalledWith(scheduled);
      view.unmount();
      list.mockClear();
      render(<MeetingsPanel {...panelProps} calendar calendarDate={scheduled.starts_at}/>);
      await waitFor(() => expect(list).toHaveBeenCalledWith(calendarRange(future,'Month').from.toISOString(),calendarRange(future,'Month').to.toISOString()));
      expect((await screen.findAllByRole('button', {name:/Planning future/})).length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', {name:/Private chat call/})).toBeNull();
    } finally {
      cleanup();
      vi.restoreAllMocks();
    }
  });
});

describe('Cancelled meetings in Calendar', () => {
  it.each(['Month', 'Week', 'Work week', 'Day'] as CalendarMode[])('shows cancelled meetings with their status in %s view', async mode => {
    const p = props(mode);
    const cancelled = {...record('cancelled', new Date(2026,10,20,12), new Date(2026,10,20,13)), cancelled:true};
    const user = userEvent.setup();
    render(<WorkspaceCalendar {...p} events={[meeting,cancelled]}/>);
    const calendar = document.querySelector('.wc-main') as HTMLElement;
    const event = within(calendar).getByRole('button', {name:/Cancelled: Planning cancelled/});
    expect(event.classList.contains('cancelled')).toBe(true);
    expect(within(event).getByText('Cancelled')).toBeTruthy();
    expect(screen.getByText('2 meetings in this view')).toBeTruthy();
    await user.click(event);
    expect(p.onOpen).toHaveBeenCalledWith('cancelled');
  });

  it('filters cancelled meetings separately from ended meetings', async () => {
    const p = props();
    const cancelled = {...meeting,id:'cancelled',title:'Cancelled planning',cancelled:true};
    vi.spyOn(Date,'now').mockReturnValue(new Date(2026,11,1).getTime());
    const user = userEvent.setup();
    render(<WorkspaceCalendar {...p} events={[meeting,cancelled]}/>);
    try {
      await user.click(screen.getByRole('button',{name:'Filter calendar'}));
      expect((screen.getByRole('checkbox',{name:'Cancelled meetings'}) as HTMLInputElement).checked).toBe(true);
      await user.click(screen.getByRole('checkbox',{name:'Ended meetings'}));
      expect(screen.queryByRole('button',{name:/Planning A/})).toBeNull();
      expect(screen.getAllByRole('button',{name:/Cancelled: Cancelled planning/}).length).toBeGreaterThan(0);
      await user.click(screen.getByRole('checkbox',{name:'Cancelled meetings'}));
      expect(screen.queryByRole('button',{name:/Cancelled: Cancelled planning/})).toBeNull();
      expect(screen.getByText('0 meetings in this view')).toBeTruthy();
    } finally { vi.restoreAllMocks(); }
  });

  it('keeps a meeting visible when created and cancelled in Meetings before switching to Calendar', async () => {
    const future = new Date();future.setDate(future.getDate()+2);future.setHours(10,0,0,0);
    const end = new Date(future.getTime()+3600000);
    const scheduled=record('cancel-flow',future,end);
    let current:MeetingRecord|null=null;
    vi.spyOn(meetingsApi,'list').mockImplementation(async(from,to)=>({results:current&&future<new Date(to)&&end>new Date(from)?[current,{...scheduled,id:'private-call',title:'Private chat call',is_chat_call:true}]:[],limit:500}));
    vi.spyOn(meetingsApi,'create').mockImplementation(async()=>{current=scheduled;return current;});
    vi.spyOn(meetingsApi,'detail').mockImplementation(async()=>current||scheduled);
    vi.spyOn(window,'confirm').mockReturnValue(true);
    const cancel=vi.spyOn(meetingsApi,'cancel').mockImplementation(async()=>{current={...scheduled,cancelled:true,revision:2};return current;});
    vi.spyOn(meetingsApi,'read').mockResolvedValue({status:'read'});
    vi.spyOn(api,'chatDirectory').mockResolvedValue({departments:[],teams:[],members:[],can_manage:true,can_create_groups:true,can_assign_tasks:true});
    const panelProps={workspaceId:'workspace',userId:'owner',members:[],teams:[],callsEnabled:false,onChanged:vi.fn(),onOpenCalendar:vi.fn()};
    const user=userEvent.setup();
    const view=render(<MeetingsPanel {...panelProps}/>);
    try {
      await user.click(screen.getByRole('button',{name:'Schedule meeting'}));
      const dialog=within(screen.getByRole('dialog',{name:'Schedule meeting'}));
      await user.type(dialog.getByLabelText('Meeting title'),scheduled.title);
      const local=(value:Date)=>new Date(value.getTime()-value.getTimezoneOffset()*60000).toISOString().slice(0,16);
      fireEvent.change(dialog.getByLabelText('Starts'),{target:{value:local(future)}});
      fireEvent.change(dialog.getByLabelText('Ends'),{target:{value:local(end)}});
      await user.click(dialog.getByRole('button',{name:'Create meeting'}));
      await user.click(await screen.findByRole('button',{name:/Planning cancel-flow/}));
      await user.click(screen.getByRole('button',{name:'Cancel meeting'}));
      await waitFor(()=>expect(cancel).toHaveBeenCalledWith(scheduled.id,1));
      await screen.findByText('Meeting cancelled.');
      await user.click(screen.getByRole('button',{name:'View in calendar'}));
      expect(panelProps.onOpenCalendar).toHaveBeenCalledWith(expect.objectContaining({id:scheduled.id,cancelled:true}));
      view.rerender(<MeetingsPanel {...panelProps} calendar calendarDate={scheduled.starts_at}/>);
      const calendar=document.querySelector('.wc-main') as HTMLElement;
      expect(await within(calendar).findByRole('button',{name:/Cancelled: Planning cancel-flow/})).toBeTruthy();
      expect(screen.getByText('1 meeting in this view')).toBeTruthy();
      expect(screen.queryByRole('button',{name:/Private chat call/})).toBeNull();
      expect(screen.queryByRole('button',{name:'Join meeting'})).toBeNull();
    } finally { cleanup();vi.restoreAllMocks(); }
  });
});


describe('Mobile month agenda',()=>{
  it('shows full meeting details below the dates and keeps month navigation',async()=>{
    vi.stubGlobal('innerWidth',390);
    try{
      const p=props(),user=userEvent.setup();
      render(<WorkspaceCalendar {...p}/>);
      const agenda=screen.getByRole('region',{name:'Selected day meetings'});
      await user.click(within(agenda).getByRole('button',{name:/Planning A/}));
      expect(p.onOpen).toHaveBeenCalledWith('A');
      await user.click(screen.getByRole('button',{name:/Show Saturday, November 21, 2026/}));
      expect(p.onDate.mock.calls.at(-1)?.[0].getDate()).toBe(21);
      expect(p.onMode).not.toHaveBeenCalled();
      await user.click(within(agenda).getByRole('button',{name:'Create meeting on selected day'}));
      expect(p.onCreate.mock.calls[0][0].getDate()).toBe(20);
      await user.click(within(agenda).getByRole('button',{name:'Open day view'}));
      expect(p.onMode).toHaveBeenCalledWith('Day');
    }finally{vi.unstubAllGlobals();}
  });
});


describe('Calendar printing',()=>{
  it('prints a local-time schedule within the displayed range with safe text and status',()=>{
    const range=calendarRange(date,'Day');
    const cancelled={...meeting,id:'cancelled',title:'<script>unsafe</script>',cancelled:true};
    const outside=record('outside',new Date(2026,10,22,10),new Date(2026,10,22,11));
    const html=buildCalendarPrintHtml('20 November','Day',range.from,range.to,[meeting,cancelled,outside],'owner');
    expect(html).toContain('Planning A');expect(html).toContain('Cancelled');
    expect(html).toContain('&lt;script&gt;unsafe&lt;/script&gt;');expect(html).not.toContain('<script>');
    expect(html).not.toContain('Planning outside');expect(html).toContain('2 meetings in this view');
  });
  it('keeps the existing browser print action',async()=>{
    const print=vi.spyOn(window,'print').mockImplementation(()=>{});
    const user=userEvent.setup();render(<WorkspaceCalendar {...props()}/>);
    await user.click(screen.getByRole('button',{name:'Print'}));expect(print).toHaveBeenCalledOnce();
  });
  it('does not navigate unsupported Android versions to a missing native endpoint',()=>{
    const ua=vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android TeamWorkspaceAndroid/1.3');
    try{expect(requestCalendarPrint('<html></html>')).toBe('upgrade');}finally{ua.mockRestore();}
  });
});
