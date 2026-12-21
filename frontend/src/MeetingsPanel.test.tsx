import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MeetingsPanel from './MeetingsPanel';
if(!HTMLDialogElement.prototype.showModal)HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
if(!HTMLDialogElement.prototype.close)HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
import { api, hodApi, meetingsApi, type MeetingRecord } from './api';
vi.mock('./api', () => ({
  api: { channels: vi.fn(), teamMembers: vi.fn(), chatDirectory: vi.fn() },
  hodApi: { meetingAdmins: vi.fn() },
  callsApi: { config: vi.fn(), end: vi.fn() },
  meetingsApi: {
    list: vi.fn(),
    detail: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    cancel: vi.fn(),
    remove: vi.fn(),
    rsvp: vi.fn(),
    read: vi.fn(),
    addAction: vi.fn(),
    completeAction: vi.fn(),
  },
}));
const start = new Date(Date.now() + 86400000);
const end = new Date(start.getTime() + 3600000);
const meeting: MeetingRecord = {
  id: 'meeting-1',
  title: 'Project review',
  agenda: 'Discuss the release',
  starts_at: start.toISOString(),
  ends_at: end.toISOString(),
  time_zone: 'UTC',
  meeting_url: 'https://meet.example.test/review',
  notes: '',
  call_ended: false,
  organizer_in_call: false,
  cancelled: false,
  revision: 1,
  organizer: { id: 'owner', full_name: 'Owner', email: 'owner@example.test' },
  channel: null,
  my_response: 'pending',
  attendees: [
    {
      user: { id: 'member', full_name: 'Member', email: 'member@example.test' },
      response: 'pending',
    },
  ],
  action_items: [],
};
const members = [
  {
    id: 'membership',
    role: 'member',
    joined_at: '2026-01-01',
    user: {
      id: 'member',
      email: 'member@example.test',
      full_name: 'Member',
      email_verified: true,
    },
  },
];
beforeEach(() => {
  vi.mocked(api.chatDirectory).mockResolvedValue({departments:[],teams:[],members:[],can_manage:true,can_create_groups:true,can_assign_tasks:true});
  vi.mocked(meetingsApi.list).mockResolvedValue({
    results: [meeting],
    limit: 500,
  });
  vi.mocked(meetingsApi.detail).mockResolvedValue(meeting);
  vi.mocked(meetingsApi.read).mockResolvedValue({ status: 'read' });
  vi.mocked(meetingsApi.create).mockResolvedValue(meeting);
  vi.mocked(meetingsApi.remove).mockResolvedValue({ status: 'deleted' });
  vi.mocked(meetingsApi.rsvp).mockResolvedValue({
    ...meeting,
    my_response: 'accepted',
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const mount = (userId = 'member', calendar = false) =>
  render(
    <MeetingsPanel
      workspaceId="org-1"
      userId={userId}
      members={members}
      teams={[]}
      calendar={calendar}
      onChanged={() => {}}
    />,
  );
describe('Meetings dashboard', () => {
  it('schedules an internal meeting without an external link', async () => {
    const user = userEvent.setup();
    mount('owner');
    await user.click(screen.getByRole('button', { name: 'Schedule meeting' }));
    const form = screen.getByRole('dialog', { name: 'Schedule meeting' });
    await user.type(
      within(form).getByLabelText('Meeting title'),
      'Release planning',
    );
    expect(within(form).queryByLabelText('Meeting link')).toBeNull();
    await user.click(within(form).getByRole('checkbox', { name: /Member/ }));
    await user.click(
      within(form).getByRole('button', { name: 'Create meeting' }),
    );
    await waitFor(() =>
      expect(meetingsApi.create).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Release planning',
          attendee_ids: ['member'],
        }),
      ),
    );
  });
  it('allows HOD to select a workspace admin outside their department but not other employees', async()=>{
    vi.mocked(hodApi.meetingAdmins).mockResolvedValue({admins:[{id:'admin-member',user_id:'admin-user',name:'Office Admin',email:'admin@example.test'}]});
    const user=userEvent.setup();
    render(<MeetingsPanel workspaceId="org-1" userId="head" members={[
      {...members[0],department_id:'sales'},
      {...members[0],id:'other-membership',department_id:'engineering',user:{...members[0].user,id:'other-user',full_name:'Other Employee'}},
    ]} teams={[]} hod={{department_id:'sales',department_name:'Sales',modules:['meetings']}} onChanged={()=>{}}/>);
    await user.click(screen.getByRole('button',{name:'Schedule meeting'}));
    const form=screen.getByRole('dialog',{name:'Schedule meeting'});
    await user.type(within(form).getByLabelText('Meeting title'),'Admin review');
    await user.click(await within(form).findByRole('checkbox',{name:/Office Admin/}));
    await user.click(within(form).getByRole('checkbox',{name:/Member/}));
    expect(within(form).queryByRole('checkbox',{name:/Other Employee/})).toBeNull();
    await user.click(within(form).getByRole('button',{name:'Create meeting'}));
    await waitFor(()=>expect(meetingsApi.create).toHaveBeenCalledWith(expect.objectContaining({attendee_ids:['admin-user','member']})));
  });
  it('lets an invited member accept and open the internal call screen', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(
      await screen.findByRole('button', { name: /Project review/ }),
    );

    await user.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() =>
      expect(meetingsApi.rsvp).toHaveBeenCalledWith('meeting-1', 'accepted', ''),
    );
    expect(screen.queryByRole('button', { name: 'Cancel meeting' })).toBeNull();
    await user.click(
      await screen.findByRole('button', { name: 'Join meeting' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Call: Project review' }),
    ).toBeTruthy();
  });
  it('uses the same record in Calendar and opens its details', async () => {
    const user = userEvent.setup();
    mount('member', true);
    await user.click(
      await screen.findByRole('button', { name: /Project review/ }),
    );
    expect(await screen.findByText('Discuss the release')).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: 'Download calendar file' })
        .getAttribute('href'),
    ).toBe('/api/meetings/meeting-1/calendar.ics');
  });
  it('does not offer to join a call ended by the organizer', async () => {
    vi.mocked(meetingsApi.detail).mockResolvedValue({
      ...meeting,
      call_ended: true,
    });
    const user = userEvent.setup();
    mount();
    await user.click(
      await screen.findByRole('button', { name: /Project review/ }),
    );
    expect(await screen.findByText('This call has ended.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Join meeting' })).toBeNull();
  });
});

describe('Ended meeting deletion', () => {
  const ended = {
    ...meeting,
    starts_at: new Date(Date.now() - 7200000).toISOString(),
    ends_at: new Date(Date.now() - 3600000).toISOString(),
  };
  it.each([ended, { ...meeting, call_ended: true }])(
    'replaces Cancel with Delete and removes the completed meeting',
    async (row) => {
      vi.mocked(meetingsApi.list).mockResolvedValue({
        results: [row],
        limit: 500,
      });
      vi.mocked(meetingsApi.detail).mockResolvedValue(row);
      const user = userEvent.setup();
      mount('owner');
      if (!row.call_ended)
        await user.click(screen.getByRole('button', { name: 'Past' }));
      await user.click(
        await screen.findByRole('button', { name: /Project review/ }),
      );
      const button = await screen.findByRole('button', {
        name: 'Delete meeting',
      });
      expect(
        screen.queryByRole('button', { name: 'Cancel meeting' }),
      ).toBeNull();
      vi.mocked(meetingsApi.list).mockResolvedValue({
        results: [],
        limit: 500,
      });
      await user.click(button);
      await waitFor(() =>
        expect(meetingsApi.remove).toHaveBeenCalledWith('meeting-1', 1),
      );
      expect(window.confirm).toHaveBeenCalledWith(
        expect.stringContaining(
          'permanently removes its notes and action items',
        ),
      );
      expect(await screen.findByText('Meeting deleted.')).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: /Project review/ }),
      ).toBeNull();
    },
  );
  it('keeps Cancel for upcoming meetings and hides Delete from attendees', async () => {
    const user = userEvent.setup();
    const ui = mount('owner');
    await user.click(
      await screen.findByRole('button', { name: /Project review/ }),
    );
    expect(
      await screen.findByRole('button', { name: 'Cancel meeting' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete meeting' })).toBeNull();
    ui.unmount();
    vi.mocked(meetingsApi.list).mockResolvedValue({
      results: [ended],
      limit: 500,
    });
    vi.mocked(meetingsApi.detail).mockResolvedValue(ended);
    mount('member');
    await user.click(screen.getByRole('button', { name: 'Past' }));
    await user.click(
      await screen.findByRole('button', { name: /Project review/ }),
    );
    expect(await screen.findByText('Discuss the release')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete meeting' })).toBeNull();
  });
  it('does not delete when confirmation is declined', async () => {
    vi.mocked(meetingsApi.detail).mockResolvedValue({
      ...meeting,
      call_ended: true,
    });
    vi.mocked(window.confirm).mockReturnValue(false);
    const user = userEvent.setup();
    mount('owner');
    await user.click(
      await screen.findByRole('button', { name: /Project review/ }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Delete meeting' }),
    );
    expect(meetingsApi.remove).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete meeting' })).toBeTruthy();
  });
  it('keeps meeting details when deletion fails', async () => {
    vi.mocked(meetingsApi.detail).mockResolvedValue({
      ...meeting,
      call_ended: true,
    });
    vi.mocked(meetingsApi.remove).mockRejectedValue(
      new Error('Please refresh this meeting.'),
    );
    const user = userEvent.setup();
    mount('owner');
    await user.click(
      await screen.findByRole('button', { name: /Project review/ }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Delete meeting' }),
    );
    expect(
      await screen.findByText('Please refresh this meeting.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete meeting' })).toBeTruthy();
  });
});


describe('Calendar meeting history',()=>{
  it('includes cancelled scheduled meetings and excludes chat calls',async()=>{
    const cancelled={...meeting,id:'cancelled-meeting',title:'Cancelled review',cancelled:true};
    vi.mocked(meetingsApi.list).mockResolvedValue({results:[meeting,cancelled,{...meeting,id:'chat-call',title:'Video call · Private conversation',is_chat_call:true}],limit:500});
    mount('member',true);
    expect((await screen.findAllByRole('button',{name:/Cancelled: Cancelled review/})).length).toBeGreaterThan(0);
    expect(screen.getByText('2 meetings in this view')).toBeTruthy();
    expect(screen.queryByRole('button',{name:/Private conversation/})).toBeNull();
  });
});


describe('Skip meeting dialog',()=>{
  async function openSkip(){
    const user=userEvent.setup();mount();
    await user.click(await screen.findByRole('button',{name:/Project review/}));
    await user.click(await screen.findByRole('button',{name:'Decline'}));
    return {user,dialog:screen.getByRole('dialog',{name:'Skip meeting?'})};
  }
  it('cancels without changing the RSVP',async()=>{
    const {user,dialog}=await openSkip();
    await user.click(within(dialog).getByRole('button',{name:'Cancel'}));
    expect(meetingsApi.rsvp).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog',{name:'Skip meeting?'})).toBeNull();
  });
  it.each(['','Unavailable today'])('submits the optional reason %s',async(reason)=>{
    const {user,dialog}=await openSkip();
    vi.mocked(meetingsApi.rsvp).mockResolvedValue({...meeting,my_response:'declined'});
    if(reason)await user.type(within(dialog).getByRole('textbox'),reason);
    await user.click(within(dialog).getByRole('button',{name:'Skip meeting'}));
    await waitFor(()=>expect(meetingsApi.rsvp).toHaveBeenCalledWith('meeting-1','declined',reason));
    await waitFor(()=>expect(screen.queryByRole('dialog',{name:'Skip meeting?'})).toBeNull());
  });
  it('keeps the reason and shows the error if saving fails',async()=>{
    const {user,dialog}=await openSkip();
    vi.mocked(meetingsApi.rsvp).mockRejectedValueOnce(new Error('Could not save response'));
    await user.type(within(dialog).getByRole('textbox'),'Another appointment');
    await user.click(within(dialog).getByRole('button',{name:'Skip meeting'}));
    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent','Could not save response');
    expect(within(dialog).getByRole('textbox')).toHaveProperty('value','Another appointment');
  });
});


describe('Meeting response details',()=>{
  const declined={...meeting,my_response:'declined' as const,attendees:[{...meeting.attendees[0],response:'declined' as const,skip_reason:'Unavailable today'}]};
  it('shows the saved decline reason and pre-fills it when editing',async()=>{
    vi.mocked(meetingsApi.detail).mockResolvedValue(declined);
    const user=userEvent.setup();mount();
    await user.click(await screen.findByRole('button',{name:/Project review/}));
    const summary=await screen.findByLabelText('Your meeting response');
    expect(summary.textContent).toContain('Unavailable today');
    await user.click(screen.getByRole('button',{name:'Decline'}));
    expect(within(screen.getByRole('dialog',{name:'Skip meeting?'})).getByRole('textbox')).toHaveProperty('value','Unavailable today');
  });
  it('shows a permitted decline reason in the organizer participant list',async()=>{
    vi.mocked(meetingsApi.detail).mockResolvedValue({...declined,my_response:'accepted'});
    const user=userEvent.setup();mount('owner');
    await user.click(await screen.findByRole('button',{name:/Project review/}));
    expect(await screen.findByText('Decline reason:')).toBeTruthy();
    expect(screen.getByText('Unavailable today',{exact:false})).toBeTruthy();
  });
  it('does not display another attendee reason when the API omits it',async()=>{
    vi.mocked(meetingsApi.detail).mockResolvedValue({...meeting,attendees:[{user:{id:'other-member',full_name:'Other attendee',email:'other@example.test'},response:'declined'}]});
    const user=userEvent.setup();mount();
    await user.click(await screen.findByRole('button',{name:/Project review/}));
    await screen.findByText('Other attendee');
    expect(screen.queryByText('Decline reason:')).toBeNull();
  });
});
