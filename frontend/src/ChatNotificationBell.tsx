import EmployeeIdentity from './EmployeeIdentity';
import {desktopAlertBatches,showDesktopAlert} from './desktopAlerts';
import {WorkspaceToast} from './WorkspaceToastStack';
import {useWorkspaceLiveRefresh} from './useWorkspaceLiveRefresh';
import {connectConversationSocket} from './conversationSocket';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {createPortal} from 'react-dom';
import './FileSharedNotifications.css';
import {androidAlertsSupported,queueAndroidAlert,countNewAndroidMessages,collectNewWorkspaceAlerts} from './androidAlerts';
import { AtSign, Bell, CheckSquare, Hash, Mail, MessageCircle, Video, FileText, X } from 'lucide-react';
import { api, meetingsApi, type MeetingNotice, type ChannelNotice, type ChatThread, type MentionNotification, type NotificationPreferences, type EmployeeTask, type WorkspaceFileNotice } from './api';

interface Props {
  workspaceId: string|null;
  enabledModules?: string[];
  tasksEnabled?: boolean;
  userId: string;
  emailVerified: boolean;
  onOpenMeeting?: (meetingId:string)=>void;
  onOpenChat: (chatId:string)=>void;
  onOpenChannel: (teamId:string, channelId:string)=>void;
  onOpenTasks?: ()=>void;
  onOpenFiles?: ()=>void;
  onOpenAllNotifications?: ()=>void;
  refreshVersion?: number;
  onRealtimeNotification?: ()=>void;
}

type TaskNotice={task:EmployeeTask;kind:'assigned'|'viewed'};
type ChatPopup={id:string;title:string;kind:ChatThread['kind'];count:number};
type ReactionPopup={key:string;chatId:string;chatKind:'direct'|'group';actorName:string;sourceName:string;emoji:string};

function chatTitle(thread:ChatThread,userId:string) {
  if (thread.kind === 'group') return thread.title;
  return thread.participants.find(p=>p.user.id!==userId)?.user.full_name || 'Direct chat';
}

export default function ChatNotificationBell({workspaceId,enabledModules,tasksEnabled:taskAccess,userId,emailVerified,onOpenMeeting,onOpenChat,onOpenChannel,onOpenTasks,onOpenFiles,onOpenAllNotifications,onRealtimeNotification,refreshVersion=0}:Props) {
  const chatsEnabled=!enabledModules||enabledModules.includes('chats');
  const teamsEnabled=!enabledModules||enabledModules.includes('teams');
  const tasksEnabled=taskAccess??chatsEnabled;
  const schedulingEnabled=!enabledModules||enabledModules.includes('meetings')||enabledModules.includes('calendar');
  const [meetings,setMeetings] = useState<MeetingNotice[]>([]);
  const [meetingPopups,setMeetingPopups] = useState<MeetingNotice[]>([]);
  const meetingPopup=meetingPopups[0];
  const popupSeen=useRef(new Set<string>());
  useEffect(()=>{
    if(!meetingPopup)return;
    let timer:number|undefined;
    const schedule=()=>{
      if(timer!==undefined)window.clearTimeout(timer);
      if(!document.hidden)timer=window.setTimeout(()=>setMeetingPopups(rows=>rows.slice(1)),3000);
    };
    schedule();
    document.addEventListener('visibilitychange',schedule);
    return()=>{if(timer!==undefined)window.clearTimeout(timer);document.removeEventListener('visibilitychange',schedule);};
  },[meetingPopup]);
  const [chatPopups,setChatPopups] = useState<ChatPopup[]>([]);
  const chatPopup=chatPopups[0];
  const [reactionPopups,setReactionPopups]=useState<ReactionPopup[]>([]);
  const reactionPopup=reactionPopups[0];
  useEffect(()=>{
    if(!chatPopup)return;
    let timer:number|undefined;
    const schedule=()=>{
      if(timer!==undefined)window.clearTimeout(timer);
      if(!document.hidden)timer=window.setTimeout(()=>setChatPopups(rows=>rows.slice(1)),3000);
    };
    schedule();
    document.addEventListener('visibilitychange',schedule);
    return()=>{if(timer!==undefined)window.clearTimeout(timer);document.removeEventListener('visibilitychange',schedule);};
  },[chatPopup]);
  useEffect(()=>{
    if(!reactionPopup)return;
    const timer=window.setTimeout(()=>setReactionPopups(rows=>rows.slice(1)),3000);
    return()=>window.clearTimeout(timer);
  },[reactionPopup]);
  const [threads,setThreads] = useState<ChatThread[]>([]);
  const [channels,setChannels] = useState<ChannelNotice[]>([]);
  const [mentions,setMentions] = useState<MentionNotification[]>([]);
  const [tasks,setTasks] = useState<EmployeeTask[]>([]);
  const [preferences,setPreferences] = useState<NotificationPreferences>({direct_chats:true,group_chats:true,team_channels:true,task_notifications:true,meeting_notifications:true,sound_enabled:false,desktop_notifications:false});
  const preferencesRef=useRef(preferences);preferencesRef.current=preferences;
  const [open,setOpen] = useState(false);
  const [historyOpen,setHistoryOpen]=useState(false);
  const [historyMeetings,setHistoryMeetings]=useState<MeetingNotice[]>([]);
  const [historyFiles,setHistoryFiles]=useState<WorkspaceFileNotice[]>([]);
  const [historyLoading,setHistoryLoading]=useState(false);
  const [historyError,setHistoryError]=useState(false);
  const filesEnabled=!enabledModules||enabledModules.includes('files');
  const bellButton=useRef<HTMLButtonElement>(null);
  const notificationPanel=useRef<HTMLDivElement>(null);
  const [panelStyle,setPanelStyle]=useState<CSSProperties>({visibility:'hidden'});
  useLayoutEffect(()=>{
    if(!open)return;
    const position=()=>{
      const button=bellButton.current;
      if(!button)return;
      const rect=button.getBoundingClientRect(),gap=12,pad=8;
      const width=Math.min(345,window.innerWidth-pad*2);
      const left=Math.max(pad,Math.min(rect.right-width,window.innerWidth-width-pad));
      const below=window.innerHeight-rect.bottom-gap-pad;
      const above=rect.top-gap-pad;
      const placeAbove=below<180&&above>below;
      const theme=getComputedStyle(button);
      const colors:Record<string,string>={};
      for(const key of ['--workspace-accent','--workspace-accent-soft','--workspace-accent-border','--tw-red']){
        const value=theme.getPropertyValue(key).trim();
        if(value)colors[key]=value;
      }
      setPanelStyle({...colors,position:'fixed',left,right:'auto',
        top:placeAbove?'auto':rect.bottom+gap,bottom:placeAbove?window.innerHeight-rect.top+gap:'auto',
        width,maxHeight:Math.max(80,placeAbove?above:below),zIndex:8000,
        display:'flex',flexDirection:'column',overflow:'hidden',visibility:'visible'});
    };
    position();
    const outside=(event:PointerEvent)=>{
      const target=event.target as Node;
      if(!bellButton.current?.contains(target)&&!notificationPanel.current?.contains(target))setOpen(false);
    };
    const escape=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){setOpen(false);bellButton.current?.focus();}
    };
    window.addEventListener('resize',position);
    window.addEventListener('scroll',position,true);
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('keydown',escape);
    return()=>{
      window.removeEventListener('resize',position);
      window.removeEventListener('scroll',position,true);
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('keydown',escape);
    };
  },[open]);
  const [sendingVerification,setSendingVerification] = useState(false);
  const [verificationNotice,setVerificationNotice] = useState('');
  const [verificationError,setVerificationError] = useState('');

  async function resendVerification() {
    setSendingVerification(true);
    setVerificationNotice('');
    setVerificationError('');
    try {
      const result=await api.resendVerification();
      setVerificationNotice(result.detail);
    } catch(e) {
      setVerificationError(e instanceof Error?e.message:'Could not resend verification. Please try again.');
    } finally { setSendingVerification(false); }
  }
  const [live,setLive] = useState(false);
  const onRealtimeRef = useRef(onRealtimeNotification);
  onRealtimeRef.current=onRealtimeNotification;
  const [error,setError] = useState('');
  const latestId = useRef(workspaceId);
  latestId.current = workspaceId;
  const knownAlerts=useRef<Set<string>|null>(null);
  const scopeKey=JSON.stringify([workspaceId,userId,chatsEnabled,teamsEnabled,schedulingEnabled,tasksEnabled]);
  const currentScope=useRef(scopeKey);currentScope.current=scopeKey;
  const feed=useRef<{key:string;chatRows:ChatThread[];channelRows:ChannelNotice[];mentions:MentionNotification[];meetings:MeetingNotice[];tasks:EmployeeTask[];settings:NotificationPreferences;pending:Promise<void>|null;queued:boolean;chatReady:boolean;chatWatermarks:Map<string,{id:string;created_at:string}>;lastChatCheck:number}|null>(null);

  useEffect(()=>{
    if(!open||!historyOpen||!workspaceId)return;
    let active=true;
    setHistoryMeetings([]);setHistoryFiles([]);setHistoryLoading(true);setHistoryError(false);
    const jobs:Promise<unknown>[]=[];
    if(schedulingEnabled&&preferences.meeting_notifications)jobs.push(meetingsApi.notificationHistory().then(r=>{if(active)setHistoryMeetings(r.results);}));
    if(filesEnabled)jobs.push(api.workspaceFileNotificationHistory().then(r=>{if(active)setHistoryFiles(r.results);}));
    void Promise.allSettled(jobs).then(results=>{
      if(active){setHistoryLoading(false);setHistoryError(results.some(r=>r.status==='rejected'));}
    });
    return()=>{active=false;};
  },[open,historyOpen,scopeKey,workspaceId,schedulingEnabled,filesEnabled,preferences.meeting_notifications,refreshVersion]);

  function alertForNewItems(items:string[], settings:NotificationPreferences, newChatCount:number){
    const current=new Set(items);
    const previous=knownAlerts.current;
    knownAlerts.current=current;
    if(androidAlertsSupported()){
      // Use the same arrival detection as the in-app popup.
      const channelKeys=(keys:Set<string>)=>new Set([...keys].filter(k=>k.startsWith('channel:')));
      const channelCount=previous?countNewAndroidMessages(channelKeys(previous),channelKeys(current)):0;
      const count=newChatCount+channelCount;
      if(count>0)queueAndroidAlert({kind:'message',count,sound:settings.sound_enabled});
      const other=collectNewWorkspaceAlerts(previous,current);
      if(other.meeting)queueAndroidAlert({kind:'meeting',count:other.meeting,sound:settings.sound_enabled});
      if(other.task)queueAndroidAlert({kind:'task',count:other.task,sound:settings.sound_enabled});
      // A mention in a message already notified should not ring twice.
      if(other.mention&&!count)queueAndroidAlert({kind:'mention',count:other.mention,sound:settings.sound_enabled});
      return; // Native channels handle sound and phone notifications, not desktop APIs.
    }
    if(!previous)return;
    // Chat arrivals are tracked by message IDs, not unread-count changes.
    const fresh=[...current].filter(key=>!key.startsWith('chat:')&&!previous.has(key));
    if(!fresh.length&&!newChatCount)return;
    if(settings.sound_enabled){
      try{const AudioContextClass=window.AudioContext||(window as typeof window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;if(AudioContextClass){const context=new AudioContextClass();const oscillator=context.createOscillator();const gain=context.createGain();oscillator.type='sine';oscillator.frequency.value=880;gain.gain.setValueAtTime(0.0001,context.currentTime);gain.gain.exponentialRampToValueAtTime(0.07,context.currentTime+0.02);gain.gain.exponentialRampToValueAtTime(0.0001,context.currentTime+0.18);oscillator.connect(gain);gain.connect(context.destination);oscillator.start();oscillator.stop(context.currentTime+0.2);oscillator.onended=()=>void context.close();}}catch{/* Browser autoplay settings may block sound. */}
    }
    if(settings.desktop_notifications){
      for(const alert of desktopAlertBatches(fresh,newChatCount)){
        void showDesktopAlert(alert.body,()=>currentScope.current===scopeKey&&feed.current?.key===scopeKey,alert.kind);
      }
    }
  }

  const refresh = useCallback(async()=>{
    if(!workspaceId)return;
    if(feed.current?.key!==scopeKey)feed.current={key:scopeKey,chatRows:[],channelRows:[],mentions:[],meetings:[],tasks:[],settings:{direct_chats:true,group_chats:true,team_channels:true,task_notifications:true,meeting_notifications:true,sound_enabled:false,desktop_notifications:false},pending:null,queued:false,chatReady:false,chatWatermarks:new Map(),lastChatCheck:0};
    const snapshot=feed.current;
    if(snapshot.pending){snapshot.queued=true;return snapshot.pending;}
    const read=async<T,>(fn:()=>Promise<T>,previous:T,empty:T):Promise<T>=>{
      try{return await fn();}catch(e){
        const status=(e as {status?:number})?.status;
        return status===401||status===403?empty:previous;
      }
    };
    const work=(async()=>{
      const checkStarted=Date.now();
      let chatSuccess=false;
      const [chatRows,channelRows,settings,mentionRows,meetingRows,taskRows]=await Promise.all([
        chatsEnabled?read(async()=>{const rows=await api.chats();chatSuccess=true;return rows;},snapshot.chatRows,[]):Promise.resolve([]),
        teamsEnabled?read(()=>api.channelNotifications(),snapshot.channelRows,[]):Promise.resolve([]),
        read(()=>api.notificationPreferences(),snapshot.settings,{...snapshot.settings,direct_chats:false,group_chats:false,team_channels:false,task_notifications:false,meeting_notifications:false}),
        chatsEnabled||teamsEnabled?read(async()=> (await api.mentionNotifications()).results,snapshot.mentions,[]):Promise.resolve([]),
        schedulingEnabled?read(async()=> (await meetingsApi.notifications()).results,snapshot.meetings,[]):Promise.resolve([]),
        tasksEnabled?read(async()=> (await api.employeeTasks('','all')).results,snapshot.tasks,[]):Promise.resolve([]),
      ]);
      if(currentScope.current!==scopeKey||feed.current!==snapshot)return;
      // Detect incoming messages even when already marked read.
      let newChatCount=0;
      if(chatSuccess){
        const oldCounts=new Map(snapshot.chatRows.map(t=>[t.id,t.unread_count]));
        const oldIds=new Set(snapshot.chatRows.map(t=>t.id));
        const fresh:ChatPopup[]=[];
        for(const t of chatRows){
          const previous=snapshot.chatWatermarks.get(t.id),incoming=t.latest_incoming;
          const delta=Math.max(0,t.unread_count-(oldCounts.get(t.id)||0));
          let count=0;
          if(snapshot.chatReady){
            if(incoming){
              const stamp=Date.parse(incoming.created_at),prior=previous?Date.parse(previous.created_at):0;
              if(Number.isFinite(stamp)&&incoming.id!==previous?.id&&
                 (previous?stamp>prior:oldIds.has(t.id)||delta>0||stamp>=snapshot.lastChatCheck-120000)){
                count=Math.max(1,delta);
              }
            }else if(t.latest_incoming===undefined)count=delta;
          }
          if(incoming&&(!previous||Date.parse(incoming.created_at)>Date.parse(previous.created_at)))snapshot.chatWatermarks.set(t.id,incoming);
          if(count>0&&!t.is_muted&&(t.kind==='direct'?settings.direct_chats:settings.group_chats)){
            fresh.push({id:t.id,title:chatTitle(t,userId),kind:t.kind,count});newChatCount+=count;
          }
        }
        if(snapshot.chatWatermarks.size>1000){
          const active=new Set(chatRows.map(t=>t.id));
          for(const id of snapshot.chatWatermarks.keys()){if(!active.has(id))snapshot.chatWatermarks.delete(id);if(snapshot.chatWatermarks.size<=1000)break;}
        }
        snapshot.chatReady=true;snapshot.lastChatCheck=checkStarted;
        if(fresh.length)setChatPopups(rows=>[...rows,...fresh.reverse()].slice(-32));
      }
      Object.assign(snapshot,{chatRows,channelRows,settings,mentions:mentionRows,meetings:meetingRows,tasks:taskRows});
      setThreads(chatRows);setChannels(channelRows);setMentions(mentionRows);setMeetings(meetingRows);setTasks(taskRows);setPreferences(settings);
      const alertKeys=[
        ...chatRows.filter(t=>t.unread_count>0&&!t.is_muted&&(t.kind==='direct'?settings.direct_chats:settings.group_chats)).map(t=>`chat:${t.id}:${t.unread_count}`),
        ...channelRows.filter(c=>c.unread_count>0&&!c.is_muted&&settings.team_channels).map(c=>`channel:${c.channel_id}:${c.unread_count}`),
        ...mentionRows.filter(m=>!m.read_at&&(m.kind==='channel'?settings.team_channels:m.chat_kind==='group'?settings.group_chats:settings.direct_chats)).map(m=>`mention:${m.id}`),
        ...(settings.meeting_notifications?meetingRows.map(m=>`meeting:${m.id}:${m.kind}:${m.starts_at}`):[]),
        ...(settings.task_notifications?taskRows.flatMap(task=>[
          ...(task.assignee.id===userId&&task.assigned_by.id!==userId&&!task.seen_at&&!task.assignment_dismissed_at?[`task:assigned:${task.id}`]:[]),
          ...(task.assigned_by.id===userId&&task.assignee.id!==userId&&task.seen_at&&!task.seen_notification_dismissed_at?[`task:viewed:${task.id}`]:[]),
        ]):[]),
      ];
      if(settings.meeting_notifications){
        const key=(m:MeetingNotice)=>`meeting:${m.id}:${m.kind}:${m.starts_at}`;
        const fresh=meetingRows.filter(m=>!popupSeen.current.has(key(m)));
        for(const m of fresh)popupSeen.current.add(key(m));
        if(knownAlerts.current!==null&&fresh.length)setMeetingPopups(rows=>[...rows,...fresh.reverse()]);
      }else setMeetingPopups([]);
      alertForNewItems(alertKeys,settings,newChatCount);
      setError('');
    })();
    snapshot.pending=work;
    try{await work;}finally{snapshot.pending=null;if(snapshot.queued&&feed.current===snapshot&&currentScope.current===scopeKey){snapshot.queued=false;void refresh();}}
  },[scopeKey,workspaceId,chatsEnabled,teamsEnabled,schedulingEnabled,tasksEnabled,userId]);

  useEffect(()=>{
    setMeetings([]);
    setThreads([]);
    setChannels([]);
    setMentions([]);
    setTasks([]);
    setPreferences({direct_chats:true,group_chats:true,team_channels:true,task_notifications:true,meeting_notifications:true,sound_enabled:false,desktop_notifications:false});
    knownAlerts.current=null;
    popupSeen.current.clear();
    setMeetingPopups([]);
    setChatPopups([]);
    setReactionPopups([]);
    queueAndroidAlert({kind:'clear-messages'});
    setOpen(false);
    setHistoryOpen(false);setHistoryMeetings([]);setHistoryFiles([]);
    void refresh();
    return ()=>{feed.current=null;queueAndroidAlert({kind:'clear-messages'});};
  },[refresh]);

  useWorkspaceLiveRefresh(refresh,Boolean(workspaceId),10000);
  useEffect(()=>{if(refreshVersion>0)void refresh();},[refreshVersion,refresh]);
  useEffect(()=>{
    const refreshReadState=()=>{void refresh();};
    window.addEventListener('workspace-read-state-changed',refreshReadState);
    return()=>window.removeEventListener('workspace-read-state-changed',refreshReadState);
  },[refresh]);

  useEffect(()=>{
    if(!workspaceId){setLive(false);return;}
    let active=true,debounce:ReturnType<typeof setTimeout>|undefined;
    const signal=()=>{
      if(!active||debounce!==undefined)return;
      debounce=setTimeout(()=>{
        debounce=undefined;
        if(active){void refresh();onRealtimeRef.current?.();}
      },150);
    };
    const stop=connectConversationSocket('/ws/notifications/',{
      onAttempt:()=>{void refresh();},
      onOpen:()=>{if(active){setLive(true);signal();}},
      onMessage:event=>{try{
        const payload=JSON.parse(event.data) as {type?:string;chat_id?:string;chat_kind?:string;source_name?:string;actor_name?:string;emoji?:string};
        if(payload.type==='refresh'){signal();return;}
        if(payload.type!=='reaction'||!payload.chat_id||!payload.actor_name||!payload.emoji)return;
        const settings=preferencesRef.current;
        const chatKind:ReactionPopup['chatKind']=payload.chat_kind==='group'?'group':'direct';
        if(chatKind==='group'?!settings.group_chats:!settings.direct_chats)return;
        const sourceName=payload.source_name||'Chat';
        const key=payload.chat_id+':'+Date.now()+':'+Math.random().toString(36).slice(2);
        setReactionPopups(rows=>[...rows,{key,chatId:payload.chat_id!,chatKind,actorName:payload.actor_name!,sourceName,emoji:payload.emoji!}].slice(-5));
        if(settings.desktop_notifications)void showDesktopAlert(payload.actor_name+' reacted '+payload.emoji+' to your message in '+sourceName,()=>active&&latestId.current===workspaceId,'message');
        if(androidAlertsSupported())queueAndroidAlert({kind:'message',count:1,sound:settings.sound_enabled});
      }catch{/* Ignore invalid events. */}},
      onDisconnected:()=>{if(active)setLive(false);},
      onDenied:()=>{if(active)setLive(false);},
    });
    return()=>{active=false;clearTimeout(debounce);stop();setLive(false);};
  },[workspaceId,refresh]);

  const unreadChats=threads.filter(t=>t.unread_count>0 && !t.is_muted && (t.kind==='direct'?preferences.direct_chats:preferences.group_chats));
  const unreadChannels=channels.filter(c=>c.unread_count>0&&!c.is_muted&&preferences.team_channels);
  const unreadMentions=mentions.filter(m=>!m.read_at && (
    m.kind==='channel'?preferences.team_channels:
    m.chat_kind==='group'?preferences.group_chats:preferences.direct_chats
  ));
  const taskNotifications:TaskNotice[]=[];
  for(const task of tasks){
    if(!preferences.task_notifications)continue;
    if(task.assignee.id===userId&&task.assigned_by.id!==userId&&!task.assignment_dismissed_at)taskNotifications.push({task,kind:'assigned'});
    if(task.assigned_by.id===userId&&task.assignee.id!==userId&&task.seen_at&&!task.seen_notification_dismissed_at)taskNotifications.push({task,kind:'viewed'});
  }
  const visibleMeetings=preferences.meeting_notifications?meetings:[];
  const unreadCount=unreadChats.reduce((sum,t)=>sum+t.unread_count,0)
    +unreadChannels.reduce((sum,c)=>sum+c.unread_count,0) + unreadMentions.length + visibleMeetings.length + taskNotifications.length + (emailVerified?0:1);
  const unreadItemsCount=unreadChats.length+unreadChannels.length+unreadMentions.length+visibleMeetings.length+taskNotifications.length+(emailVerified?0:1);
  let previewSlots=3;
  const showEmailReminder=!emailVerified&&previewSlots>0;
  if(showEmailReminder)previewSlots--;
  const previewTasks=taskNotifications.slice(0,previewSlots);
  previewSlots-=previewTasks.length;
  const previewMeetings=visibleMeetings.slice(0,previewSlots);
  previewSlots-=previewMeetings.length;
  const previewMentions=unreadMentions.slice(0,previewSlots);
  previewSlots-=previewMentions.length;
  const previewChats=unreadChats.slice(0,previewSlots);
  previewSlots-=previewChats.length;
  const previewChannels=unreadChannels.slice(0,previewSlots);
  // This is recent history reconstructed from still-accessible server records,
  // not a permanent archive of every delivered notification.
  const historyRows:{key:string;title:string;detail:string;date:string;read:boolean;icon:typeof Bell;action:()=>void}[]=[];
  if(historyOpen){
    for(const t of threads){
      if(!t.latest_incoming||t.is_muted||!(t.kind==='direct'?preferences.direct_chats:preferences.group_chats))continue;
      historyRows.push({key:'chat:'+t.id,title:chatTitle(t,userId),detail:t.kind==='group'?'Group message':'Direct message',date:t.latest_incoming.created_at,read:!t.unread_count,icon:MessageCircle,action:()=>{setOpen(false);onOpenChat(t.id);}});
    }
    for(const m of mentions){
      if(!(m.kind==='channel'?preferences.team_channels:m.chat_kind==='group'?preferences.group_chats:preferences.direct_chats))continue;
      historyRows.push({key:'mention:'+m.id,title:m.sender_name+' mentioned you',detail:m.source_name||'Mention',date:m.created_at,read:Boolean(m.read_at),icon:AtSign,action:()=>void openMention(m)});
    }
    for(const t of tasks){
      if(!preferences.task_notifications)continue;
      if(t.assignee.id===userId&&t.assigned_by.id!==userId)historyRows.push({key:'task:assigned:'+t.id,title:'New task: '+t.title,detail:'Assigned by '+t.assigned_by.full_name,date:t.created_at,read:Boolean(t.assignment_dismissed_at),icon:CheckSquare,action:()=>void openTaskNotification({task:t,kind:'assigned'})});
      if(t.assigned_by.id===userId&&t.assignee.id!==userId&&t.seen_at)historyRows.push({key:'task:viewed:'+t.id,title:'Task viewed: '+t.title,detail:t.assignee.full_name,date:t.seen_at,read:Boolean(t.seen_notification_dismissed_at),icon:CheckSquare,action:()=>void openTaskNotification({task:t,kind:'viewed'})});
    }
    for(const m of historyMeetings){
      historyRows.push({key:'meeting:'+m.id,title:m.title,detail:m.kind==='reminder'?'Meeting reminder':m.kind==='cancelled'?'Meeting cancelled':m.kind==='response'?'Participant response':m.kind==='updated'?'Meeting updated':'Meeting invitation',date:m.created_at||m.starts_at,read:Boolean(m.read),icon:Video,action:()=>{setOpen(false);onOpenMeeting?.(m.id);if(!m.read)void meetingsApi.read(m.id).then(()=>void refresh()).catch(()=>{});}});
    }
    for(const f of historyFiles){
      historyRows.push({key:'file:'+f.id,title:f.name,detail:'Shared by '+f.uploaded_by.full_name,date:f.created_at,read:f.read,icon:FileText,action:()=>{setOpen(false);onOpenFiles?.();if(!f.read)void api.markWorkspaceFileRead(f.id).then(()=>window.dispatchEvent(new Event('workspace-read-state-changed'))).catch(()=>{});}});
    }
    historyRows.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
  }
  async function openTaskNotification(notice:TaskNotice) {
    setOpen(false);
    try{await api.dismissEmployeeTaskNotification(notice.task.id,notice.kind);}catch{/* The task page and popup can still be opened if acknowledgement fails. */}
    void refresh();
    onOpenTasks?.();
  }

  async function openMention(mention:MentionNotification) {
    setOpen(false);
    if(mention.kind==='channel' && mention.team_id)onOpenChannel(mention.team_id,mention.source_id);
    else if(mention.kind==='chat')onOpenChat(mention.source_id);
    try {
      const result=await api.markMentionRead(mention.id);
      setMentions(current=>current.map(row=>row.id===mention.id?{...row,read_at:result.read_at}:row));
    }catch{void refresh();}
  }

  return <div className="notification-bell">
    {chatPopup&&<WorkspaceToast><aside className="file-shared-toast chat-message-toast" role="status" aria-live="polite" aria-label="Chat message notification">
      <span className="file-shared-toast-icon" aria-hidden="true"><MessageCircle size={21}/></span>
      <button type="button" className="file-shared-toast-body" onClick={()=>{
        const id=chatPopup.id;
        setChatPopups(rows=>rows.slice(1));
        setOpen(false);
        onOpenChat(id);
      }}><strong>{chatPopup.title}</strong><span>{chatPopup.count===1?'New message':chatPopup.count+' new messages'}{chatPopup.kind==='group'?' · Group chat':''}</span></button>
      <span className="file-shared-toast-time">Just now</span>
      <button type="button" className="file-shared-toast-close" aria-label="Dismiss chat notification" onClick={()=>setChatPopups(rows=>rows.slice(1))}><X size={17}/></button>
    </aside></WorkspaceToast>}
    {reactionPopup&&<WorkspaceToast><aside className="file-shared-toast chat-message-toast reaction-notification-toast" role="status" aria-live="polite" aria-label="Message reaction notification">
      <span className="file-shared-toast-icon" aria-hidden="true"><MessageCircle size={21}/></span>
      <button type="button" className="file-shared-toast-body" onClick={()=>{
        const id=reactionPopup.chatId;
        setReactionPopups(rows=>rows.slice(1));
        setOpen(false);
        onOpenChat(id);
      }}><strong>{reactionPopup.actorName} reacted {reactionPopup.emoji}</strong><span>{reactionPopup.sourceName}</span></button>
      <span className="file-shared-toast-time">Just now</span>
      <button type="button" className="file-shared-toast-close" aria-label="Dismiss reaction notification" onClick={()=>setReactionPopups(rows=>rows.slice(1))}><X size={17}/></button>
    </aside></WorkspaceToast>}
    {meetingPopup&&<WorkspaceToast><aside className="file-shared-toast meeting-invitation-toast" role="status" aria-live="polite" aria-label="Meeting notification">
      <span className="file-shared-toast-icon" aria-hidden="true"><Video size={21}/></span>
      <button type="button" className="file-shared-toast-body" onClick={()=>{
        const id=meetingPopup.id;
        setMeetingPopups(rows=>rows.slice(1));
        setOpen(false);
        onOpenMeeting?.(id);
        void meetingsApi.read(id).then(()=>void refresh()).catch(()=>{});
      }}><strong>{meetingPopup.kind==='reminder'?'Meeting reminder':meetingPopup.kind==='cancelled'?'Meeting cancelled':meetingPopup.kind==='updated'?'Meeting updated':meetingPopup.kind==='response'?'Meeting response':'New meeting invitation'}</strong><span>{meetingPopup.title} · {new Date(meetingPopup.starts_at).toLocaleString()}</span></button>
      <span className="file-shared-toast-time">Just now</span>
      <button type="button" className="file-shared-toast-close" aria-label="Dismiss meeting notification" onClick={()=>setMeetingPopups(rows=>rows.slice(1))}><X size={17}/></button>
    </aside></WorkspaceToast>}
    <button ref={bellButton} type="button" className="icon-button bell-trigger" title="Workspace notifications"
      aria-label={`Notifications, ${unreadCount} unread notifications`} aria-expanded={open}
      onClick={()=>{setOpen(value=>!value);void refresh();}}>
      <Bell size={19}/>{unreadCount>0&&<span className="bell-badge">{unreadCount>99?'99+':unreadCount}</span>}
    </button>
    {open&&createPortal(<div ref={notificationPanel} className="notification-popover" style={panelStyle} role="dialog" aria-label="Workspace notifications">
      <div className="notification-head"><div><strong>Notifications</strong><small>Tasks, meetings, account reminders and conversations</small></div><button className="icon-button" type="button" aria-label="Close notifications" onClick={()=>setOpen(false)}><X size={17}/></button></div>
      <div className="notification-history-tabs" role="group" aria-label="Notification view">
        <button type="button" aria-pressed={!historyOpen} onClick={()=>setHistoryOpen(false)}>Unread{unreadCount>0?' ('+unreadCount+')':''}</button>
        <button type="button" aria-pressed={historyOpen} onClick={()=>setHistoryOpen(true)}>History</button>
      </div>
      {error&&<div className="notification-error">{error}</div>}
      {historyOpen?<div className="notification-items notification-history-list" aria-label="Notification history">
        {historyLoading&&<div className="notification-empty" role="status">Loading notification history…</div>}
        {historyError&&<div className="notification-error">Some history could not be loaded. Reopen notifications to retry.</div>}
        {!historyLoading&&!historyRows.length&&<div className="notification-empty">No recent notification history.</div>}
        {historyRows.slice(0,100).map(row=><button key={row.key} type="button" className="notification-item" onClick={row.action}><row.icon size={18}/><span><strong>{row.title}</strong><small>{row.detail} · {new Date(row.date).toLocaleString()}</small></span><b className={row.read?'notification-history-read':''}>{row.read?'Read':'New'}</b></button>)}
        {historyRows.length>0&&<div className="notification-history-note">Recent available records · Latest message per conversation</div>}
      </div>:(!emailVerified||visibleMeetings.length>0||taskNotifications.length>0||unreadMentions.length>0||unreadChats.length>0||unreadChannels.length>0) ? <div className="notification-items">
        {showEmailReminder&&<section className="verification-notification" aria-label="Email verification reminder">
          <Mail size={18} aria-hidden="true"/>
          <div><strong>Please verify your email address</strong>
            <p>Open the confirmation link sent to your inbox to verify your account.</p>
            <button type="button" className="outline-button" disabled={sendingVerification} onClick={()=>void resendVerification()}>{sendingVerification?'Sending…':'Resend verification'}</button>
            {verificationNotice&&<p role="status">{verificationNotice}</p>}
            {verificationError&&<p className="verification-error" role="alert">{verificationError}</p>}
          </div>
        </section>}
        {previewTasks.map(notice=><button key={'task-'+notice.kind+'-'+notice.task.id} type="button" className="notification-item task-notification-item" onClick={()=>void openTaskNotification(notice)}>
          <CheckSquare size={18}/><span><strong>{notice.kind==='assigned'?'New task: '+notice.task.title:'Task viewed: '+notice.task.title}</strong><small>{notice.kind==='assigned'?'Assigned by ': 'Viewed by '}<EmployeeIdentity person={notice.kind==='assigned'?notice.task.assigned_by:notice.task.assignee}/></small></span><b>New</b>
        </button>)}
        {previewMeetings.map(m=><button key={'meeting-'+m.id} type="button" className="notification-item" onClick={()=>{setOpen(false);onOpenMeeting?.(m.id);void meetingsApi.read(m.id).then(()=>void refresh()).catch(()=>{});}}><Video size={18}/><span><strong>{m.title}</strong><small>{m.kind==='reminder'?'Starts within 15 minutes':m.kind==='cancelled'?'Meeting cancelled':m.kind==='response'?'Participant response':m.kind==='updated'?'Meeting updated':'Meeting invitation'} · {new Date(m.starts_at).toLocaleString()}</small></span></button>)}
        {previewMentions.map(m=><button key={m.id} type="button" className="notification-item mention-item" onClick={()=>void openMention(m)}>
          <AtSign size={18}/><span><strong>{m.sender_name} mentioned you</strong><small>{m.kind==='channel'?`#${m.source_name}`:m.source_name||'Direct chat'} · Mention</small></span><b>New</b>
        </button>)}
        {previewChats.map(t=><button key={t.id} type="button" className="notification-item" onClick={()=>{onOpenChat(t.id);setOpen(false);}}>
          <MessageCircle size={18}/><span>{t.kind==='direct'&&t.participants.find(p=>p.user.id!==userId)?<EmployeeIdentity person={t.participants.find(p=>p.user.id!==userId)!.user}/>:<strong>{chatTitle(t,userId)}</strong>}<small>{t.kind==='group'?'Group chat':'Direct message'}</small></span><b>{t.unread_count}</b>
        </button>)}
        {previewChannels.map(c=><button key={c.channel_id} type="button" className="notification-item" onClick={()=>{onOpenChannel(c.team_id,c.channel_id);setOpen(false);}}>
          <Hash size={18}/><span><strong>#{c.channel_name}</strong><small>{c.team_name} · Team channel</small></span><b>{c.unread_count}</b>
        </button>)}
      </div> : <div className="notification-empty">No new task, mention, meeting or conversation notifications.</div>}
      {!historyOpen&&unreadItemsCount>3&&<button type="button" className="notification-see-all" onClick={()=>{setOpen(false);onOpenAllNotifications?.();}}>See all notifications <span aria-hidden="true">→</span></button>}
      <div className="notification-foot">{live?'Live notifications connected':'Checking for updates automatically'} · Manage alerts in Settings.</div>
    </div>,document.body)}
  </div>;
}


