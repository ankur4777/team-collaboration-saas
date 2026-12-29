import {useCallback,useEffect,useState} from 'react';
import {AtSign,Bell,CheckSquare,FileText,Hash,MessageCircle,RefreshCw,Video,Megaphone,ArrowLeft} from 'lucide-react';
import type {LucideIcon} from 'lucide-react';
import {api,meetingsApi,type EmployeeTask,type MeetingNotice,type MentionNotification,type WorkspaceFileNotice,type WorkspaceAnnouncement} from './api';
import type {ChatThread,ChannelNotice} from './api';
import './WorkspaceNotifications.css';

type Kind='chat'|'channel'|'mention'|'task'|'meeting'|'file'|'announcement';
type NotificationRow={key:string;kind:Kind;title:string;detail:string;date:string;read:boolean;icon:LucideIcon;targetId:string;teamId?:string;taskKind?:'assigned'|'viewed'};

export default function WorkspaceNotificationsPage({workspaceId,userId,emailVerified,onOpenChat,onOpenChannel,onOpenTasks,onOpenMeeting,onOpenFiles,isAdmin=false,onOpenAnnouncements,onBack}:{workspaceId:string|null;userId:string;emailVerified:boolean;onOpenChat:(id:string)=>void;onOpenChannel:(teamId:string,channelId:string)=>void;onOpenTasks:()=>void;onOpenMeeting:(id:string)=>void;onOpenFiles:()=>void;isAdmin?:boolean;onOpenAnnouncements?:()=>void;onBack?:()=>void}){
  const [rows,setRows]=useState<NotificationRow[]>([]);
  const [filter,setFilter]=useState<'all'|'unread'>('all');
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [version,setVersion]=useState(0);
  const load=useCallback(async()=>{
    if(!workspaceId){setRows([]);setLoading(false);return;}
    setLoading(true);setError('');
    const jobs=await Promise.allSettled([
      api.chats(),
      api.channelNotifications(),
      api.mentionNotifications(),
      api.employeeTasks('','all'),
      meetingsApi.notificationHistory(),
      api.workspaceFileNotificationHistory(),
    ]);
    const next:NotificationRow[]=[];
    const chats=jobs[0].status==='fulfilled'?jobs[0].value as ChatThread[]:[];
    const channels=jobs[1].status==='fulfilled'?jobs[1].value as ChannelNotice[]:[];
    const mentions=jobs[2].status==='fulfilled'?(jobs[2].value as {results:MentionNotification[]}).results:[];
    const tasks=jobs[3].status==='fulfilled'?(jobs[3].value as {results:EmployeeTask[]}).results:[];
    const meetings=jobs[4].status==='fulfilled'?(jobs[4].value as {results:MeetingNotice[]}).results:[];
    const files=jobs[5].status==='fulfilled'?(jobs[5].value as {results:WorkspaceFileNotice[]}).results:[];
    let announcements:WorkspaceAnnouncement[]=[];
    if(isAdmin){
      try{
        const first=await api.workspaceAnnouncementHistory(workspaceId,1);
        announcements=first.items;
        const pageCount=Math.ceil(first.total/first.page_size);
        if(pageCount>1){
          const rest=await Promise.all(Array.from({length:pageCount-1},(_,index)=>api.workspaceAnnouncementHistory(workspaceId,index+2)));
          announcements=[...announcements,...rest.flatMap(result=>result.items)];
        }
      }catch{/* Keep the other notification sources visible if announcement history is unavailable. */}
    }
    for(const chat of chats){
      if(!chat.latest_incoming)continue;
      const person=chat.participants.find(row=>row.user.id!==userId)?.user.full_name;
      next.push({key:'chat:'+chat.id,kind:'chat',title:chat.kind==='group'?chat.title:(person||'Direct conversation'),detail:chat.kind==='group'?'Group message':'Direct message',date:chat.latest_incoming.created_at,read:chat.unread_count===0,icon:MessageCircle,targetId:chat.id});
    }
    for(const channel of channels){
      if(!channel.unread_count)continue;
      next.push({key:'channel:'+channel.channel_id,kind:'channel',title:'#'+channel.channel_name,detail:channel.team_name+' · Team channel',date:channel.last_read_at||channel.joined_at,read:false,icon:Hash,targetId:channel.channel_id,teamId:channel.team_id});
    }
    for(const mention of mentions){
      next.push({key:'mention:'+mention.id,kind:'mention',title:mention.sender_name+' mentioned you',detail:mention.source_name||'Mention',date:mention.created_at,read:Boolean(mention.read_at),icon:AtSign,targetId:mention.source_id,teamId:mention.team_id||undefined});
    }
    for(const task of tasks){
      if(task.assignee.id===userId&&task.assigned_by.id!==userId){
        next.push({key:'task:assigned:'+task.id,kind:'task',title:'New task: '+task.title,detail:'Assigned by '+task.assigned_by.full_name,date:task.created_at,read:Boolean(task.assignment_dismissed_at),icon:CheckSquare,targetId:task.id,taskKind:'assigned'});
      }
      if(task.assigned_by.id===userId&&task.assignee.id!==userId&&task.seen_at){
        next.push({key:'task:viewed:'+task.id,kind:'task',title:'Task viewed: '+task.title,detail:'Viewed by '+task.assignee.full_name,date:task.seen_at,read:Boolean(task.seen_notification_dismissed_at),icon:CheckSquare,targetId:task.id,taskKind:'viewed'});
      }
    }
    for(const meeting of meetings){
      next.push({key:'meeting:'+meeting.id+':'+meeting.kind+':'+meeting.created_at,title:meeting.title,kind:'meeting',detail:meeting.kind==='reminder'?'Meeting reminder':meeting.kind==='cancelled'?'Meeting cancelled':meeting.kind==='response'?'Participant response':meeting.kind==='updated'?'Meeting updated':'Meeting invitation',date:meeting.created_at||meeting.starts_at,read:Boolean(meeting.read),icon:Video,targetId:meeting.id});
    }
    for(const announcement of announcements){
      next.push({key:'announcement:'+announcement.id,kind:'announcement',title:announcement.title,detail:announcement.severity==='important'?'Important announcement':'Announcement',date:announcement.created_at,read:true,icon:Megaphone,targetId:announcement.id});
    }
    for(const file of files){
      next.push({key:'file:'+file.id,kind:'file',title:file.name,detail:'Shared by '+file.uploaded_by.full_name,date:file.created_at,read:file.read,icon:FileText,targetId:file.id});
    }
    if(!emailVerified)next.push({key:'account:verify',kind:'mention',title:'Please verify your email address',detail:'Account reminder',date:new Date().toISOString(),read:false,icon:Bell,targetId:''});
    next.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
    setRows(next);
    if(jobs.every(result=>result.status==='rejected'))setError('Could not load notifications. Refresh to try again.');
    else if(jobs.some(result=>result.status==='rejected'))setError('Some notification sources could not be loaded.');
    setLoading(false);
  },[workspaceId,userId,emailVerified,isAdmin]);
  useEffect(()=>{void load();},[load,version]);
  const visible=filter==='unread'?rows.filter(row=>!row.read):rows;
  const openRow=(row:NotificationRow)=>{
    if(row.kind==='chat'){onOpenChat(row.targetId);return;}
    if(row.kind==='channel'&&row.teamId){onOpenChannel(row.teamId,row.targetId);return;}
    if(row.kind==='mention'){
      if(row.targetId)void api.markMentionRead(row.key.replace('mention:','')).catch(()=>{});
      if(row.teamId&&row.targetId)onOpenChannel(row.teamId,row.targetId);else if(row.targetId)onOpenChat(row.targetId);
      return;
    }
    if(row.kind==='task'){if(row.taskKind)void api.dismissEmployeeTaskNotification(row.targetId,row.taskKind).catch(()=>{});onOpenTasks();return;}
    if(row.kind==='meeting'){void meetingsApi.read(row.targetId).catch(()=>{});onOpenMeeting(row.targetId);return;}
    if(row.kind==='file'){if(!row.read)void api.markWorkspaceFileRead(row.targetId).catch(()=>{});onOpenFiles();}
    if(row.kind==='announcement')onOpenAnnouncements?.();
  };
  return <section className="workspace-notifications-page">
    <header className="wn-page-heading"><div><h1>Notifications</h1><p>Review your workspace activity and reminders.</p></div><div className="wn-heading-actions">{onBack&&<button type="button" className="outline-button" onClick={onBack}><ArrowLeft size={16}/>Back</button>}<button type="button" className="outline-button" onClick={()=>setVersion(value=>value+1)} disabled={loading}><RefreshCw size={16}/>Refresh</button></div></header>
    <div className="wn-card">
      <div className="wn-tabs" role="group" aria-label="Notification filter"><button type="button" aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>All notifications <span>{rows.length}</span></button><button type="button" aria-pressed={filter==='unread'} onClick={()=>setFilter('unread')}>Unread <span>{rows.filter(row=>!row.read).length}</span></button></div>
      {error&&<p className="wn-error" role="status">{error}</p>}
      {loading&&<p className="wn-empty" role="status">Loading notifications…</p>}
      {!loading&&!visible.length&&<div className="wn-empty"><Bell size={25}/><strong>{filter==='unread'?'You are all caught up':'No notifications yet'}</strong><span>New workspace activity will appear here.</span></div>}
      <div className="wn-list">{visible.map(row=><button key={row.key} className={'wn-row'+(row.read?' read':'')} type="button" onClick={()=>openRow(row)}>
        <span className="wn-icon"><row.icon size={18}/></span><span className="wn-copy"><strong>{row.title}</strong><small>{row.detail} · {new Date(row.date).toLocaleString()}</small></span><span className={'wn-status'+(row.read?' read':'')}>{row.read?'Read':'New'}</span>
      </button>)}</div>
    </div>
  </section>;
}
