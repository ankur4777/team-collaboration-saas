import EmployeeIdentity from './EmployeeIdentity';
import {WorkspaceToast} from './WorkspaceToastStack';
import {useAndroidBack} from './useAndroidBack';
import {subscribeWorkspaceRefresh} from './useWorkspaceLiveRefresh';
import { useAutoDismissMessage } from './useAutoDismissMessage';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  Clock,
  Copy,
  Plus,
  RefreshCw,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  api,
  meetingsApi,
  hodApi,
  type HodMeetingAdmin,
  type MeetingRecord,
  type MeetingPayload,
  type Member,
  type HodInfo,
  type Team,
  type Channel,
  type ChatThread,
} from './api';
import './MeetingsPanel.css';
import CallRoom from './CallRoom';
import WorkspaceDialog from './WorkspaceDialog';
import './OrganizationWork.css';
import WorkspaceCalendar, {
  calendarRange,
  type CalendarMode,
} from './WorkspaceCalendar';

type Props = {
  workspaceId: string | null;
  userId: string;
  members: Member[];
  teams: Team[];
  hod?: HodInfo;
  calendar?: boolean;
  callsEnabled?: boolean;
  requestedMeeting?: { id: string; nonce: number } | null;
  onChanged: () => void;
  calendarDate?: string;
  onMeetingSaved?: (meeting: MeetingRecord) => void;
  onOpenCalendar?: (meeting: MeetingRecord) => void;
};
type Tab = 'Today' | 'Upcoming' | 'Past' | 'Cancelled';
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const displayZone = (timeZone:string) => timeZone === 'Asia/Calcutta' ? 'Asia/Kolkata' : timeZone;
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : 'Could not complete the meeting request.';
function localInput(value: Date) {
  const d = new Date(value.getTime() - value.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}
function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function dayStart(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function plusDays(d: Date, n: number) {
  const next = new Date(d);
  next.setDate(next.getDate() + n);
  return next;
}
function when(value: string) {
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

// Chat calls use meeting records for their call rooms, but are not scheduled meetings.
function isChatCall(meeting: MeetingRecord) {
  return !!meeting.is_chat_call || /^(?:voice|video) call\s+·/i.test(meeting.title);
}

function MeetingEditor({
  meeting,
  now,
  initialStart,
  members,
  userId,
  hod,
  onClose,
  onSave,
}: {
  meeting: MeetingRecord | null;
  now: boolean;
  initialStart?: Date;
  teams: Team[];
  members: Member[];
  userId: string;
  hod?: HodInfo;
  onClose: () => void;
  onSave: (data: MeetingPayload) => Promise<void>;
}) {
  const start = initialStart ? new Date(initialStart) : new Date();
  start.setSeconds(0, 0);
  if (!now && !initialStart) start.setMinutes(start.getMinutes() + 30);
  const [title, setTitle] = useState(meeting?.title || '');
  const [agenda, setAgenda] = useState(meeting?.agenda || '');
  const [starts, setStarts] = useState(
    localInput(meeting ? new Date(meeting.starts_at) : start),
  );
  const [ends, setEnds] = useState(
    localInput(
      meeting
        ? new Date(meeting.ends_at)
        : new Date(start.getTime() + 30 * 60000),
    ),
  );
  const [notes, setNotes] = useState(meeting?.notes || '');
  const teamId = meeting?.channel?.team_id || '';
  const channelId = meeting?.channel?.id || '';
  const [, setChannels] = useState<Channel[]>([]);
  const [departments, setDepartments] = useState<Array<{id:string;name:string}>>([]);
  const [meetingAdmins,setMeetingAdmins] = useState<HodMeetingAdmin[]>([]);
  const [adminsLoading,setAdminsLoading] = useState(Boolean(hod));
  useEffect(()=>{
    if(!hod){setMeetingAdmins([]);setAdminsLoading(false);return;}
    let active=true;
    setAdminsLoading(true);
    hodApi.meetingAdmins().then(data=>{if(active)setMeetingAdmins(data.admins);})
      .catch(e=>{if(active)setError(errorText(e));})
      .finally(()=>{if(active)setAdminsLoading(false);});
    return()=>{active=false;};
  },[hod?.department_id]);
  const [departmentId, setDepartmentId] = useState(() => {
    if (hod) return hod.department_id;
    const selectedIds = new Set(meeting?.attendees.map((a) => a.user.id) || []);
    const selectedDepartments = new Set(
      members
        .filter((member) => selectedIds.has(member.user.id))
        .map((member) => member.department_id || 'unassigned'),
    );
    return selectedDepartments.size === 1 ? [...selectedDepartments][0] : '';
  });
  const [teamUsers, setTeamUsers] = useState<string[] | null>(null);
  const [attendees, setAttendees] = useState<string[]>(
    meeting?.attendees.map((a) => a.user.id) || [],
  );
  const [inviteChannel] = useState(false);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [teamLoading, setTeamLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>('input')?.focus();
  }, []);
  useEffect(() => {
    let active = true;
    api.chatDirectory()
      .then((directory) => {
        if (active) setDepartments(directory.departments);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!teamId) {
      setChannels([]);
      setTeamUsers(null);
      setTeamLoading(false);
      return;
    }
    let active = true;
    setTeamLoading(true);
    setTeamUsers(null);
    Promise.all([api.channels(teamId), api.teamMembers(teamId)])
      .then(([c, m]) => {
        if (active) {
          setChannels(c.filter(row=>!row.is_private));
          setTeamUsers(m.map((v) => v.user.id));
        }
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      })
      .finally(() => {
        if (active) setTeamLoading(false);
      });
    return () => {
      active = false;
    };
  }, [teamId]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const a = new Date(starts),
      b = new Date(ends);
    if (
      !Number.isFinite(a.getTime()) ||
      !Number.isFinite(b.getTime()) ||
      b <= a ||
      localInput(a) !== starts ||
      localInput(b) !== ends
    ) {
      setError('Choose valid local times, with the end after the start.');
      return;
    }
    setBusy(true);
    try {
      await onSave({
        title,
        agenda,
        starts_at: a.toISOString(),
        ends_at: b.toISOString(),
        time_zone: zone(),
        attendee_ids: attendees.filter(
          (id) => (!channelId || teamUsers?.includes(id)) &&
            (!hod || departmentCandidates.some((member) => member.user.id === id)),
        ),
        channel_id: channelId || null,
        invite_channel: inviteChannel && Boolean(channelId),
        notes,
        revision: meeting?.revision,
      });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function trap(e: React.KeyboardEvent) {
    if (e.key === 'Escape' && !busy) {
      e.preventDefault();
      onClose();
    }
    if (e.key !== 'Tab') return;
    const all = Array.from(
      ref.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled])',
      ) || [],
    );
    const first = all[0],
      last = all[all.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  }
  type Invitee=Pick<Member,'id'|'role'|'department_id'|'suspended_until'> &
    {user:Pick<Member['user'],'id'|'full_name'|'email'|'job_title'>};
  const adminCandidates:Invitee[]=meetingAdmins.map(a=>({id:a.id,role:'admin',
    user:{id:a.user_id,full_name:a.name,email:a.email,job_title:'Workspace Admin'}}));
  const invitees:Invitee[]=hod?[...members.filter(m=>m.role!=='admin'),...adminCandidates]:members;
  const departmentCandidates = invitees.filter(
    (m) =>
      m.user.id !== userId &&
      (!hod || ((m.role==='admin'||(m.department_id === hod.department_id && m.role === 'member')) &&
        (!m.suspended_until || new Date(m.suspended_until).getTime() <= Date.now()))) &&
      (!channelId || teamUsers?.includes(m.user.id)) &&
      (Boolean(hod)&&m.role==='admin' || !departmentId ||
        (departmentId === 'unassigned'
          ? !m.department_id
          : m.department_id === departmentId)),
  );
  const candidates = departmentCandidates.filter(
    (m) =>
      (m.user.full_name + ' ' + m.user.email + ' ' + (m.role==='admin'?'Workspace Admin':''))
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const allCandidatesSelected =
    candidates.length > 0 && candidates.every((m) => attendees.includes(m.user.id));
  return (
    <div className="meeting-shade">
      <div
        ref={ref}
        className="meeting-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="meeting-form-title"
        onKeyDown={trap}
      >
        <header>
          <div>
            <span className="eyebrow">TEAMWORKSPACE MEETINGS</span>
            <h2 id="meeting-form-title">
              {meeting ? 'Edit meeting' : now ? 'Meet now' : 'Schedule meeting'}
            </h2>
          </div>
          <button
            className="icon-button"
            aria-label="Close meeting form"
            disabled={busy}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>
        <form onSubmit={(e) => void submit(e)}>
          <fieldset disabled={busy}>
            <label>
              Meeting title
              <input
                required
                maxLength={180}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Weekly project review"
              />
            </label>
            <div className="meeting-form-grid">
              <label>
                Starts
                <input
                  type="datetime-local"
                  required
                  value={starts}
                  onChange={(e) => setStarts(e.target.value)}
                />
              </label>
              <label>
                Ends
                <input
                  type="datetime-local"
                  required
                  value={ends}
                  onChange={(e) => setEnds(e.target.value)}
                />
              </label>
            </div>
            <p className="meeting-hint">
              <Clock size={14} />
              Times use your browser time zone: {displayZone(zone())}.
            </p>
            <p className="meeting-hint">
              <Video size={14} />
              Voice and video happen directly inside TeamWorkspace. A call room
              is created automatically.
            </p>
            <label>
              Agenda
              <textarea
                maxLength={10000}
                rows={3}
                value={agenda}
                onChange={(e) => setAgenda(e.target.value)}
                placeholder="What will you discuss?"
              />
            </label>
            <label>
              Department
              <select
                value={hod?.department_id || departmentId}
                disabled={Boolean(hod)}
                onChange={(e) => setDepartmentId(e.target.value)}
              >
                {hod ? <option value={hod.department_id}>{hod.department_name}</option> : <>
                  <option value="">All departments</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                  <option value="unassigned">Unassigned</option>
                </>}
              </select>
            </label>
            <label>
              {hod?'Invite department employees or workspace admins':'Invite teammates'}
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search workspace employees"
              />
            </label>
            {hod&&adminsLoading&&<p className="meeting-hint" role="status">Loading workspace admins…</p>}
            <label className="meeting-check meeting-select-all">
              <input
                type="checkbox"
                disabled={inviteChannel || candidates.length === 0}
                checked={allCandidatesSelected}
                onChange={(e) => {
                  const visibleIds = new Set(candidates.map((m) => m.user.id));
                  setAttendees((current) => {
                    if (e.target.checked) {
                      return [...new Set([...current, ...visibleIds])];
                    }
                    return current.filter((id) => !visibleIds.has(id));
                  });
                }}
              />
              <span>
                Select all {search ? 'matching ' : ''}members ({candidates.length})
              </span>
            </label>
            <div className="meeting-member-options">
              {candidates.map((m) => (
                <label className="meeting-check" key={m.id}>
                  <input
                    type="checkbox"
                    disabled={inviteChannel}
                    checked={inviteChannel || attendees.includes(m.user.id)}
                    onChange={(e) =>
                      setAttendees((v) =>
                        e.target.checked
                          ? [...v, m.user.id]
                          : v.filter((id) => id !== m.user.id),
                      )
                    }
                  />
                  <span>
                    <EmployeeIdentity person={m.user}/>
                    <small>{m.user.email}</small>
                  </span>
                </label>
              ))}
              {!candidates.length && (
                <p className="meeting-hint">
                  No matching teammates. You are automatically included as
                  organizer.
                </p>
              )}
            </div>
            {meeting && (
              <label>
                Meeting notes
                <textarea
                  rows={4}
                  maxLength={20000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>
            )}
          </fieldset>
          {error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}
          <footer>
            <button
              className="outline-button"
              type="button"
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              className="primary-button"
              disabled={
                busy || teamLoading || Boolean(channelId && teamUsers === null)
              }
            >
              {busy ? 'Saving…' : meeting ? 'Save changes' : 'Create meeting'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

export default function MeetingsPanel({
  workspaceId,
  userId,
  members,
  teams,
  hod,
  calendar = false,
  callsEnabled = true,
  requestedMeeting,
  onChanged,
  calendarDate,
  onMeetingSaved,
  onOpenCalendar,
}: Props) {
  const [tab, setTab] = useState<Tab>('Upcoming');
  const [rows, setRows] = useState<MeetingRecord[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [selected, setSelected] = useState<MeetingRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [shareChats, setShareChats] = useState<ChatThread[]>([]);
  const [shareSelected, setShareSelected] = useState<string[]>([]);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareSending, setShareSending] = useState(false);
  const [shareError, setShareError] = useState('');
  useAutoDismissMessage(notice, setNotice);
  const [version, setVersion] = useState(0);
  const [editor, setEditor] = useState<{
    meeting: MeetingRecord | null;
    now: boolean;
    startAt?: Date;
  } | null>(null);
  const [callMeeting, setCallMeeting] = useState<MeetingRecord | null>(null);
  const [declineMeeting,setDeclineMeeting]=useState<MeetingRecord|null>(null);
  const [declineReason,setDeclineReason]=useState('');
  const [declineError,setDeclineError]=useState('');
  const declineSubmitting=useRef(false);
  useEffect(()=>{setDeclineMeeting(null);setDeclineReason('');setDeclineError('');},[workspaceId,userId]);
  const [startedMeetings, setStartedMeetings] = useState<MeetingRecord[]>([]);
  const [dismissedStarts, setDismissedStarts] = useState<string[]>([]);
  const [dismissedReminders, setDismissedReminders] = useState<string[]>([]);
  const dismissedKey = `meeting-start-dismissed:${workspaceId}:${userId}`;
  const reminderKey = `meeting-reminder-dismissed:${workspaceId}:${userId}`;
  useEffect(() => {
    try { setDismissedStarts(JSON.parse(sessionStorage.getItem(dismissedKey) || '[]')); }
    catch { setDismissedStarts([]); }
  }, [dismissedKey]);
  useEffect(() => {
    try { setDismissedReminders(JSON.parse(sessionStorage.getItem(reminderKey) || '[]')); }
    catch { setDismissedReminders([]); }
  }, [reminderKey]);
  useEffect(() => {
    if (!callsEnabled || !workspaceId) return;
    let active = true;
    const refresh = () => {
      const now = new Date();
      const nowMs = now.getTime();
      meetingsApi.list(new Date(nowMs - 86400000).toISOString(), new Date(nowMs + 365 * 86400000).toISOString())
        .then((data) => {
          if (!active) return;
          setStartedMeetings(data.results.filter((m) => {
            if (isChatCall(m) || m.cancelled || m.call_ended) return false;
            const startsAt = new Date(m.starts_at).getTime();
            const startsSoon = !m.organizer_in_call && startsAt > nowMs && startsAt <= nowMs + 5 * 60 * 1000;
            const hasStarted = m.organizer_in_call && m.organizer.id !== userId;
            return startsSoon || hasStarted;
          }));
        })
        .catch(() => {});
    };
    refresh();
    const timer = window.setInterval(refresh, 10000);
    window.addEventListener('focus', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [calendar, callsEnabled, workspaceId, userId]);
  function dismissMeetingStart(id: string) {
    setDismissedStarts((previous) => {
      const next = [...new Set([...previous, id])];
      try { sessionStorage.setItem(dismissedKey, JSON.stringify(next)); } catch { /* Storage may be unavailable. */ }
      return next;
    });
  }
  function dismissMeetingReminder(id: string) {
    setDismissedReminders((previous) => {
      const next = [...new Set([...previous, id])];
      try { sessionStorage.setItem(reminderKey, JSON.stringify(next)); } catch { /* Storage may be unavailable. */ }
      return next;
    });
  }
  const meetingAlert = !callMeeting && !editor
    ? startedMeetings.find((m) => m.organizer_in_call && !dismissedStarts.includes(m.id))
      || startedMeetings.find((m) => !m.organizer_in_call && !dismissedReminders.includes(m.id))
    : undefined;
  const meetingStartsSoon = Boolean(meetingAlert && !meetingAlert.organizer_in_call);
  const alertMeetingId = meetingAlert?.id;
  useEffect(() => {
    if (!alertMeetingId) return;
    const timer = window.setTimeout(() => {
      if (meetingStartsSoon) dismissMeetingReminder(alertMeetingId);
      else dismissMeetingStart(alertMeetingId);
    }, 3_000);
    return () => window.clearTimeout(timer);
  }, [alertMeetingId, meetingStartsSoon]);
  const [query, setQuery] = useState('');
  const [date, setDate] = useState(() => dayStart(calendar && calendarDate && Number.isFinite(Date.parse(calendarDate)) ? new Date(calendarDate) : new Date()));
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('Month');
  const [taskTitle, setTaskTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const [due, setDue] = useState('');
  useAndroidBack(20,()=>{
    if(callMeeting||busy||editor||declineMeeting)return true;
    if(selectedId){setSelectedId('');return true;}
    if(calendar&&calendarMode!=='Month'){setCalendarMode('Month');return true;}
    return false;
  });
  const refreshPaused=useRef(false);refreshPaused.current=Boolean(editor||busy||declineMeeting);
  const current = useRef(selectedId);
  current.current = selectedId;
  let from: Date, to: Date;
  if (calendar) {
    const range = calendarRange(date, calendarMode);
    from = range.from;
    to = range.to;
  } else {
    const today = dayStart(new Date());
    if (tab === 'Today') {
      from = today;
      to = plusDays(today, 1);
    } else if (tab === 'Past') {
      from = plusDays(today, -365);
      to = new Date();
    } else if (tab === 'Cancelled') {
      from = plusDays(today, -180);
      to = plusDays(today, 180);
    } else {
      from = new Date();
      to = plusDays(today, 365);
    }
  }
  const fromISO = from.toISOString(),
    toISO = to.toISOString();
  // Stable range keys avoid re-fetching on every state update in Upcoming/Past views.
  const rangeKey = calendar ? `${dayKey(date)}:${calendarMode}` : tab;
  useEffect(() => {
    let active=true,initial=true;
    const refresh=async()=>{
      if(!initial&&refreshPaused.current)return;
      const first=initial;initial=false;
      if(first){setLoading(true);setError('');}
      try{
        const data=await meetingsApi.list(fromISO,toISO);
        if(!active)return;
        setRows(data.results);
        if(data.results.length===data.limit&&first)setNotice('Showing the first 500 meetings in this range. Use Calendar to narrow the dates.');
      }catch(e){if(active&&first)setError(errorText(e));}
      finally{if(active&&first)setLoading(false);}
    };
    // Serialize the first load and background loads to avoid stale overwrites.
    let pending:Promise<void>|null=refresh();
    void pending.finally(()=>{pending=null;});
    const stop=subscribeWorkspaceRefresh(()=>pending??refresh(),10000);
    return()=>{active=false;stop();};
  },[workspaceId,rangeKey,version,calendar]);
  useEffect(()=>{
    if(!selectedId){setSelected(null);return;}
    let active=true,initial=true;
    setSelected(existing=>existing?.id===selectedId?existing:null);
    const refresh=async()=>{
      if(!initial&&refreshPaused.current)return;
      const first=initial;initial=false;
      try{const row=await meetingsApi.detail(selectedId);if(active)setSelected(row);}
      catch(e){if(active&&(first||[401,403,404].includes(Number((e as {status?:number})?.status)))){setError(errorText(e));setSelectedId('');}}
    };
    let pending:Promise<void>|null=refresh();
    void pending.finally(()=>{pending=null;});
    const stop=subscribeWorkspaceRefresh(()=>pending??refresh(),10000);
    return()=>{active=false;stop();};
  },[selectedId,version,workspaceId]);
  useEffect(() => {
    if (requestedMeeting) {
      setSelectedId(requestedMeeting.id);
      if (calendar) {
        let active = true;
        meetingsApi.detail(requestedMeeting.id).then(row => {
          if (active && !isChatCall(row)) { setDate(dayStart(new Date(row.starts_at))); setCalendarMode('Month'); setQuery(''); }
        }).catch(() => {});
        setVersion(v => v + 1);
        return () => { active = false; };
      }
      setVersion((v) => v + 1);
    }
  }, [requestedMeeting?.nonce, workspaceId, calendar]);
  function select(id: string) {
    setSelectedId(id);
    setTaskTitle('');
    setAssignee('');
    setDue('');
    setError('');
    void meetingsApi
      .read(id)
      .then(onChanged)
      .catch(() => {});
  }
  async function mutate(work: () => Promise<MeetingRecord>, message: string, onError: (message:string)=>void = setError) {
    setBusy(true);
    setError('');
    try {
      const row = await work();
      if (current.current === row.id) setSelected(row);
      setNotice(message);
      setVersion((v) => v + 1);
      onChanged();
      return true;
    } catch (e) {
      onError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function submitDecline(event:FormEvent){
    event.preventDefault();
    if(!declineMeeting||busy||declineSubmitting.current)return;
    declineSubmitting.current=true;
    setDeclineError('');
    try{
      const saved=await mutate(
        ()=>meetingsApi.rsvp(declineMeeting.id,'declined',declineReason.trim()),
        'Your response was saved.',
        setDeclineError,
      );
      if(saved){setDeclineMeeting(null);setDeclineReason('');}
    }finally{declineSubmitting.current=false;}
  }
  async function deleteMeeting(row: MeetingRecord) {
    if (
      !window.confirm(
        'Delete this meeting for all attendees? This permanently removes its notes and action items.',
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      await meetingsApi.remove(row.id, row.revision);
      setRows((old) => old.filter((m) => m.id !== row.id));
      setSelectedId('');
      setSelected(null);
      setNotice('Meeting deleted.');
      setVersion((v) => v + 1);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const now = Date.now();
  const filtered = rows
    .filter((m) => !isChatCall(m))
    .filter((m) =>
      calendar
        ? true
        : tab === 'Cancelled'
          ? m.cancelled
          : !m.cancelled &&
            (tab === 'Past'
              ? new Date(m.ends_at).getTime() < now
              : tab === 'Upcoming'
                ? new Date(m.ends_at).getTime() >= now
                : true),
    )
    .filter((m) =>
      (m.title + ' ' + m.organizer.full_name)
        .toLowerCase()
        .includes(query.toLowerCase()),
    );
  async function copyMeetingLink(meeting: MeetingRecord) {
    try {
      await navigator.clipboard.writeText(meeting.meeting_url);
      setNotice('Meeting link copied. Share it in a chat or group.');
    } catch {
      setError('Could not copy the meeting link. Check browser clipboard permissions.');
    }
  }
  async function openShareDialog() {
    if (!selected || selected.organizer.id !== userId) return;
    setShareError('');
    setShareSelected([]);
    setShareOpen(true);
    if (shareChats.length || shareLoading) return;
    setShareLoading(true);
    try {
      const rows = await api.chats();
      setShareChats(rows);
    } catch (e) {
      setShareError(e instanceof Error ? e.message : 'Could not load your chats and groups.');
    } finally {
      setShareLoading(false);
    }
  }
  async function sendMeetingToChats() {
    if (!selected || !shareSelected.length || shareSending) return;
    const destinations = shareChats.filter((chat) => shareSelected.includes(chat.id));
    if (!destinations.length) return;
    setShareSending(true);
    setShareError('');
    try {
      const latest = await meetingsApi.detail(selected.id);
      const attendeeIds = [...new Set([
        ...latest.attendees.map((attendee) => attendee.user.id),
        ...destinations.flatMap((chat) => chat.participants.map((participant) => participant.user.id)),
      ])];
      const updated = await meetingsApi.update(latest.id, {
        title: latest.title,
        agenda: latest.agenda,
        starts_at: latest.starts_at,
        ends_at: latest.ends_at,
        time_zone: latest.time_zone,
        attendee_ids: attendeeIds,
        channel_id: latest.channel?.id || null,
        invite_channel: false,
        notes: latest.notes,
        revision: latest.revision,
      });
      const message = `Meeting invitation: ${updated.title}\nJoin: ${updated.meeting_url}\nScheduled for: ${when(updated.starts_at)}`;
      const results = await Promise.allSettled(destinations.map((chat) => api.sendChatMessage(chat.id, message)));
      const failed = results.filter((result) => result.status === 'rejected').length;
      setSelected(updated);
      setRows((current) => current.map((row) => row.id === updated.id ? updated : row));
      setVersion((value) => value + 1);
      setShareOpen(false);
      setNotice(failed
        ? `Meeting link sent to ${destinations.length - failed} chat(s); ${failed} could not be sent.`
        : `Meeting link sent to ${destinations.length} chat(s) and group(s).`);
      onChanged();
    } catch (e) {
      setShareError(e instanceof Error ? e.message : 'Could not share the meeting link.');
    } finally {
      setShareSending(false);
    }
  }
  const organizer = selected?.organizer.id === userId;
  const canDelete =
    !!selected &&
    (selected.cancelled ||
      selected.call_ended ||
      new Date(selected.ends_at).getTime() <= now);
  const active =
    selected &&
    !selected.cancelled &&
    !selected.call_ended &&
    new Date(selected.ends_at).getTime() > now;
  return (
    <section className={'meetings-shell' + (calendar ? ' calendar-shell' : '') + (selectedId ? ' meeting-detail-open' : '')}>
      {!calendar && (
        <header className="meetings-heading">
          <div>
            <span className="eyebrow">
              YOUR WORKSPACE / {calendar ? 'CALENDAR' : 'MEETINGS'}
            </span>
            <h1>{calendar ? 'Calendar' : 'Meetings'}</h1>
            <p>Schedule meetings, manage invitations and keep your team aligned.</p>
          </div>
          <div className="meeting-heading-actions">
            <button
              className="primary-button"
              onClick={() => setEditor({ meeting: null, now: false })}
            >
              <Plus size={16} />
              Schedule meeting
            </button>
          </div>
        </header>
      )}
      {error && (
        <div className="meeting-feedback error-banner" role="alert">
          {error}
          <button
            className="icon-button"
            aria-label="Dismiss meeting error"
            onClick={() => setError('')}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {notice && (
        <div className="meeting-feedback success-note" role="status">
          {notice}
          <button
            className="icon-button"
            aria-label="Dismiss meeting notice"
            onClick={() => setNotice('')}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {!calendar && (
        <div className="meetings-controls">
          <nav aria-label="Meeting filters">
            {(['Today', 'Upcoming', 'Past', 'Cancelled'] as Tab[]).map((t) => (
              <button
                aria-pressed={tab === t}
                key={t}
                onClick={() => {
                  setTab(t);
                  setSelectedId('');
                }}
              >
                {t}
              </button>
            ))}
          </nav>
          <input
            aria-label="Search meetings"
            placeholder="Search meetings"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className="icon-button meeting-refresh"
            aria-label="Refresh meetings"
            disabled={loading || busy}
            onClick={() => setVersion((v) => v + 1)}
          >
            <RefreshCw size={17} />
          </button>
        </div>
      )}
      <div
        className={
          'meetings-layout' +
          (selectedId ? ' meeting-selected' : '') +
          (calendar ? ' calendar-layout' : '')
        }
      >
        <div
          className="meetings-list"
          aria-label={calendar ? 'Meeting calendar' : 'Meeting list'}
        >
          {loading && rows.length === 0 && !calendar ? (
            <p className="meeting-empty">Loading meetings…</p>
          ) : calendar ? (
            <WorkspaceCalendar
              date={date}
              mode={calendarMode}
              events={filtered}
              selectedId={selectedId}
              userId={userId}
              query={query}
              loading={loading}
              busy={busy}
              onDate={setDate}
              onMode={setCalendarMode}
              onQuery={setQuery}
              onOpen={select}
              onCreate={(startAt) =>
                setEditor({ meeting: null, now: false, startAt })
              }
              onRefresh={() => setVersion((v) => v + 1)}
            />
          ) : filtered.length === 0 ? (
            <div className="meeting-empty">
              <CalendarDays size={34} />
              <h2>
                {query
                  ? 'No matching meetings'
                  : 'No ' + tab.toLowerCase() + ' meetings'}
              </h2>
              <p>Schedule a meeting and invite your teammates.</p>
              <small>
                {tab === 'Past'
                  ? 'Showing the past year.'
                  : tab === 'Cancelled'
                    ? 'Showing six months either side of today.'
                    : tab === 'Upcoming'
                      ? 'Showing the next year.'
                      : ''}
              </small>
            </div>
          ) : (
            filtered.map((m) => (
              <button
                key={m.id}
                disabled={busy}
                className={
                  'meeting-card' + (selectedId === m.id ? ' selected' : '')
                }
                onClick={() => select(m.id)}
              >
                <span className="meeting-date-tile">
                  <b>
                    {new Date(m.starts_at).toLocaleDateString(undefined, {
                      month: 'short',
                    })}
                  </b>
                  {new Date(m.starts_at).getDate()}
                </span>
                <span className="meeting-card-copy">
                  <strong>{m.title}</strong>
                  <small>
                    <Clock size={13} />
                    {when(m.starts_at)} ·{' '}
                    {Math.round(
                      (new Date(m.ends_at).getTime() -
                        new Date(m.starts_at).getTime()) /
                        60000,
                    )}{' '}
                    min
                  </small>
                  <small>
                    {m.channel ? '#' + m.channel.name + ' · ' : ''}
                    {m.organizer.full_name}{m.organizer.job_title&&` · ${m.organizer.job_title}`}
                  </small>
                </span>
                <span
                  className={
                    'meeting-status ' +
                    (m.cancelled ? 'cancelled' : m.my_response)
                  }
                >
                  {m.cancelled
                    ? 'Cancelled'
                    : m.my_response === 'pending'
                      ? 'Invited'
                      : m.my_response}
                </span>
              </button>
            ))
          )}
        </div>
        <aside className="meeting-detail" aria-label="Meeting details">
          {selected ? (
            <>
              <div className="meeting-detail-header">
                <button type="button" className="meeting-back text-link" onClick={() => setSelectedId('')}>
                  <ArrowLeft size={16} />
                  {calendar ? 'Back to calendar' : 'Back to meetings'}
                </button>
                <span className="meeting-detail-kind">
                  {selected.cancelled ? 'Cancelled meeting' : organizer ? 'Your meeting' : 'Meeting invitation'}
                </span>
                <h2>{selected.title}</h2>
              </div>
              <p className="meeting-detail-time">
                <Clock size={16} />
                {when(selected.starts_at)} –{' '}
                {new Date(selected.ends_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
              <p className="meeting-hint">
                Displayed in {displayZone(zone())} · Scheduled in {displayZone(selected.time_zone)}
              </p>
              <p className="meeting-hint">
                Organized by {selected.organizer.full_name}{selected.organizer.job_title&&` · ${selected.organizer.job_title}`}
              </p>
              <div className="meeting-detail-actions">
                {!calendar && onOpenCalendar && <button type="button" className="outline-button" onClick={() => onOpenCalendar(selected)}><CalendarDays size={15}/> View in calendar</button>}
                {organizer && !selected.cancelled && <button type="button" className="outline-button" onClick={() => void copyMeetingLink(selected)}><Copy size={15}/> Copy meeting link</button>}
                {organizer && !selected.cancelled && <button type="button" className="outline-button" onClick={() => void openShareDialog()}>Share in chats &amp; groups</button>}
                {callsEnabled && active && !selected.call_ended && (
                  <button
                    className="primary-button"
                    onClick={() => setCallMeeting(selected)}
                  >
                    <Video size={15} />
                    Join meeting
                  </button>
                )}
                {selected.call_ended && (
                  <span className="meeting-hint">This call has ended.</span>
                )}
                <a
                  className="outline-button"
                  href={'/api/meetings/' + selected.id + '/calendar.ics'}
                  download
                >
                  Download calendar file
                </a>
                {organizer && !selected.cancelled && (
                  <>
                    <button
                      className="outline-button"
                      disabled={busy}
                      onClick={() =>
                        setEditor({ meeting: selected, now: false })
                      }
                    >
                      Edit
                    </button>
                  </>
                )}
                {organizer && canDelete && (
                  <button
                    className="meeting-cancel"
                    disabled={busy}
                    onClick={() => void deleteMeeting(selected)}
                  >
                    Delete meeting
                  </button>
                )}
                {organizer && !canDelete && (
                  <button
                    className="meeting-cancel"
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          'Cancel this meeting and notify all attendees?',
                        )
                      )
                        void mutate(
                          () =>
                            meetingsApi.cancel(selected.id, selected.revision),
                          'Meeting cancelled.',
                        );
                    }}
                  >
                    Cancel meeting
                  </button>
                )}
              </div>
              {!organizer && active && (
                <div className="meeting-rsvp" aria-label="Meeting response">
                  {(['accepted', 'tentative', 'declined'] as const).map((r) => (
                    <button
                      className={selected.my_response === r ? 'selected' : ''}
                      disabled={busy}
                      aria-pressed={selected.my_response === r}
                      key={r}
                      onClick={() => {
                        if(r==='declined'){
                          setDeclineReason(selected.attendees.find(a=>a.user.id===userId)?.skip_reason||'');setDeclineError('');setDeclineMeeting(selected);
                          return;
                        }
                        void mutate(
                          () => meetingsApi.rsvp(selected.id, r, ''),
                          'Your response was saved.',
                        );
                      }}
                    >
                      {r === 'accepted'
                        ? 'Accept'
                        : r === 'tentative'
                          ? 'Tentative'
                          : 'Decline'}
                    </button>
                  ))}
                </div>
              )}
              {!organizer && selected.my_response==='declined' && (
                <div className="meeting-own-decline" aria-label="Your meeting response">
                  <strong>Your response: <span>Declined</span></strong>
                  <p><b>Reason:</b> {selected.attendees.find(a=>a.user.id===userId)?.skip_reason||'No reason provided'}</p>
                </div>
              )}
              <h3>Agenda</h3>
              <p className="meeting-prose">
                {selected.agenda || 'No agenda added yet.'}
              </p>
              <h3>
                <Users size={15} />
                Participants ({selected.attendees.length})
              </h3>
              <div className="meeting-attendees">
                {selected.attendees.map((a) => (
                  <div key={a.user.id}>
                    <span>
                      <EmployeeIdentity person={a.user}/>
                      <small>{a.user.email}</small>
                    </span>
                    <b className={'meeting-participant-response '+a.response}>{a.response === 'pending' ? 'Invited' : a.response}</b>
                    {a.response==='declined' && a.user.id!==userId && typeof a.skip_reason==='string' && (
                      <div className="meeting-participant-reason"><strong>Decline reason:</strong> {a.skip_reason||'No reason provided'}</div>
                    )}
                  </div>
                ))}
              </div>
              {selected.attendance && <>
                <h3>Attendance report</h3>
                <div className="meeting-attendance-summary">
                  <strong>{selected.attendance.filter(a => a.joined_at).length} joined</strong>
                  <span>{selected.attendance.filter(a => !a.joined_at).length} did not join</span>
                </div>
                <div className="meeting-attendance-list">
                  {selected.attendance.map(a => <div key={a.user.id}>
                    <span><EmployeeIdentity person={a.user}/><small>{a.user.email}</small></span>
                    <span className={a.joined_at ? 'joined' : 'not-joined'}>{a.joined_at ? 'Joined' : 'Did not join'}{!a.joined_at && <small>{a.skip_reason || 'No reason provided'}</small>}</span>
                  </div>)}
                </div>
              </>}
              <h3>Meeting notes</h3>
              <p className="meeting-prose">
                {selected.notes ||
                  'No notes yet. The organizer can add decisions and notes using Edit.'}
              </p>
              <h3>Action items</h3>
              <div className="meeting-task-list">
                {selected.action_items.map((t) => (
                  <label className="meeting-check" key={t.id}>
                    <input
                      type="checkbox"
                      checked={t.done}
                      disabled={
                        busy || (!organizer && t.assignee_id !== userId)
                      }
                      onChange={(e) =>
                        void mutate(
                          () =>
                            meetingsApi.completeAction(
                              selected.id,
                              t.id,
                              e.target.checked,
                            ),
                          'Action item updated.',
                        )
                      }
                    />
                    <span className={t.done ? 'done' : ''}>
                      {t.title}
                      <small>
                        {selected.attendees.find(
                          (a) => a.user.id === t.assignee_id,
                        )?.user.full_name || 'Unassigned'}
                        {t.due_date ? ' · Due ' + t.due_date : ''}
                      </small>
                    </span>
                  </label>
                ))}
                {!selected.action_items.length && (
                  <p className="meeting-hint">No action items yet.</p>
                )}
              </div>
              {organizer && (
                <form
                  className="meeting-task-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void mutate(
                      () =>
                        meetingsApi.addAction(selected.id, {
                          title: taskTitle,
                          assignee_id: assignee || null,
                          due_date: due || null,
                        }),
                      'Action item added.',
                    ).then((saved) => {
                      if (saved) setTaskTitle('');
                    });
                  }}
                >
                  <input
                    aria-label="Action item title"
                    disabled={busy}
                    required
                    maxLength={300}
                    placeholder="Add an action item"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                  />
                  <select
                    aria-label="Action item assignee"
                    disabled={busy}
                    value={assignee}
                    onChange={(e) => setAssignee(e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {selected.attendees.map((a) => (
                      <option value={a.user.id} key={a.user.id}>
                        {a.user.full_name}{a.user.job_title&&` · ${a.user.job_title}`}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="Action item due date"
                    disabled={busy}
                    type="date"
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                  />
                  <button
                    className="outline-button"
                    disabled={busy || !taskTitle.trim()}
                  >
                    <Plus size={14} />
                    Add
                  </button>
                </form>
              )}
            </>
          ) : (
            <div className="meeting-empty">
              <Video size={38} />
              <h2>
                {selectedId
                  ? 'Opening meeting…'
                  : 'Your next conversation starts here'}
              </h2>
              <p>
                {selectedId
                  ? 'Loading meeting details.'
                  : 'Select a meeting to see the agenda, participants and notes.'}
              </p>
            </div>
          )}
        </aside>
      </div>
      {shareOpen && selected && (
        <div className="meeting-share-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !shareSending) setShareOpen(false); }}>
          <section className="meeting-share-dialog" role="dialog" aria-modal="true" aria-labelledby="meeting-share-title">
            <header>
              <div><span className="eyebrow">MEETING INVITE</span><h2 id="meeting-share-title">Share in chats &amp; groups</h2></div>
              <button type="button" className="meeting-share-close" aria-label="Close" disabled={shareSending} onClick={() => setShareOpen(false)}><X size={18}/></button>
            </header>
            <p className="meeting-share-summary">Choose conversations to send the join link. Members of selected groups will be added as meeting invitees.</p>
            {shareLoading ? <p className="meeting-share-status">Loading conversations…</p> : shareChats.length ? (
              <div className="meeting-share-list">
                {shareChats.map((chat) => (
                  <label className="meeting-share-chat" key={chat.id}>
                    <input type="checkbox" checked={shareSelected.includes(chat.id)} disabled={shareSending} onChange={(event) => setShareSelected((current) => event.target.checked ? [...current, chat.id] : current.filter((id) => id !== chat.id))}/>
                    <span className="meeting-share-chat-copy"><strong>{chat.title}</strong><small>{chat.kind === 'group' ? `Group · ${chat.participants.length} members` : 'Direct chat'}</small></span>
                  </label>
                ))}
              </div>
            ) : !shareError ? <p className="meeting-share-status">No chats or groups are available.</p> : null}
            {shareError && <p className="meeting-share-error" role="alert">{shareError}</p>}
            <footer>
              <button type="button" className="outline-button" disabled={shareSending} onClick={() => setShareOpen(false)}>Cancel</button>
              <button type="button" className="primary-button" disabled={shareSending || shareLoading || !shareSelected.length} onClick={() => void sendMeetingToChats()}>{shareSending ? 'Sending…' : `Send link${shareSelected.length ? ` to ${shareSelected.length}` : ''}`}</button>
            </footer>
          </section>
        </div>
      )}
      {meetingAlert && (
        <WorkspaceToast><div className="meeting-start-popup" role="status" aria-live="polite">
          <div className="notification-action-head"><span className="notification-action-icon"><Video size={21}/></span><div className="notification-action-copy"><strong>{meetingStartsSoon ? 'Meeting starting soon' : 'Meeting started'}</strong><p>{meetingAlert.title}</p></div><span className="file-shared-toast-time">Just now</span><button type="button" className="meeting-start-close" aria-label="Close meeting notification" onClick={() => meetingStartsSoon ? dismissMeetingReminder(meetingAlert.id) : dismissMeetingStart(meetingAlert.id)}><X size={17} /></button></div>
          <span>{meetingStartsSoon ? 'Your meeting begins within 5 minutes.' : meetingAlert.organizer.full_name + ' has started the meeting.'}</span>
          {meetingStartsSoon
            ? <button className="primary-button" onClick={() => { dismissMeetingReminder(meetingAlert.id); setSelectedId(meetingAlert.id); }}>View meeting</button>
            : <button className="primary-button" onClick={() => { dismissMeetingStart(meetingAlert.id); setCallMeeting(meetingAlert); }}>Join meeting</button>}
        </div></WorkspaceToast>
      )}
      {declineMeeting && (
        <WorkspaceDialog title="Skip meeting?" busy={busy} onClose={()=>{if(!busy&&!declineSubmitting.current){setDeclineMeeting(null);setDeclineReason('');setDeclineError('');}}}>
          <form className="org-work-form meeting-decline-form" onSubmit={submitDecline}>
            <div className="meeting-decline-summary">
              <span className="meeting-decline-icon" aria-hidden="true"><CalendarDays size={21}/></span>
              <div><strong>{declineMeeting.title}</strong><small>{when(declineMeeting.starts_at)}</small></div>
            </div>
            <p className="meeting-decline-description">Your response will be marked as declined. You may share a reason with the organizer.</p>
            <label>Reason <span className="meeting-decline-optional">(optional)</span>
              <textarea rows={3} maxLength={500} value={declineReason} disabled={busy} placeholder="Enter your reason, if you wish…" onChange={event=>setDeclineReason(event.target.value)}/>
            </label>
            <small className="meeting-decline-count">{declineReason.length}/500</small>
            {declineError&&<p className="meeting-decline-error" role="alert">{declineError}</p>}
            <div className="org-work-actions meeting-decline-actions">
              <button type="button" className="outline-button" disabled={busy} onClick={()=>{setDeclineMeeting(null);setDeclineReason('');setDeclineError('');}}>Cancel</button>
              <button type="submit" className="primary-button" disabled={busy}>{busy?'Saving…':'Skip meeting'}</button>
            </div>
          </form>
        </WorkspaceDialog>
      )}
      {editor && (
        <MeetingEditor
          meeting={editor.meeting}
          now={editor.now}
          initialStart={editor.startAt}
          teams={teams}
          members={members}
          userId={userId}
          hod={hod}
          onClose={() => setEditor(null)}
          onSave={async (data) => {
            const row = editor.meeting
              ? await meetingsApi.update(editor.meeting.id, data)
              : await meetingsApi.create(data);
            setEditor(null);
            setRows(old => [...old.filter(m => m.id !== row.id), row]);
            setQuery('');
            if (calendar) {
              setDate(dayStart(new Date(row.starts_at)));
              if (calendarMode === 'Work week' && [0, 6].includes(new Date(row.starts_at).getDay())) setCalendarMode('Month');
            }
            onMeetingSaved?.(row);
            setSelectedId(row.id);
            setSelected(row);
            setVersion((v) => v + 1);
            setNotice(
              editor.meeting
                ? 'Meeting updated. The same meeting link is still active.'
                : 'Meeting created. Copy or share the generated meeting link.' + (calendar || onOpenCalendar ? ' The meeting is available in Calendar.' : ''),
            );
            onChanged();
          }}
        />
      )}
      {callsEnabled && callMeeting && (
        <CallRoom
          meeting={callMeeting}
          userId={userId}
          onLeave={() => {
            setCallMeeting(null);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}

export function ChannelMeetingCards({
  channelId,
  onOpen,
}: {
  channelId: string;
  onOpen: (id: string) => void;
}) {
  const [rows, setRows] = useState<MeetingRecord[]>([]);
  useEffect(() => {
    let valid = true;
    setRows([]);
    const load = () => {
      const now = new Date();
      void meetingsApi
        .list(now.toISOString(), plusDays(now, 365).toISOString(), channelId)
        .then((data) => {
          if (valid) setRows(data.results.slice(0, 3));
        })
        .catch(() => {
          if (valid) setRows([]);
        });
    };
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, 20000);
    return () => {
      valid = false;
      clearInterval(timer);
    };
  }, [channelId]);
  if (!rows.length) return null;
  return (
    <div
      className="channel-meeting-cards"
      aria-label="Upcoming channel meetings"
    >
      {rows.map((row) => (
        <button key={row.id} onClick={() => onOpen(row.id)}>
          <Video size={16} />
          <span>
            <strong>{row.title}</strong>
            <small>{when(row.starts_at)}</small>
          </span>
          <ChevronRight size={16} />
        </button>
      ))}
    </div>
  );
}
