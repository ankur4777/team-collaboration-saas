import {useEffect,useState} from 'react';
import {Video,PhoneMissed} from 'lucide-react';
import {chatCallsApi,type ChatVideoCall,type ChatMessage} from './api';
import {useChatCalls} from './ChatCallProvider';

export function useChatCallHistory(chatId:string|null){
  const [history,setHistory]=useState<{chatId:string|null;rows:ChatVideoCall[];error:boolean}>({chatId:null,rows:[],error:false});
  const version=useChatCalls()?.version;
  useEffect(()=>{
    if(!chatId)return;
    let active=true,busy=false;
    async function refresh(){
      if(!active||busy)return;
      busy=true;
      try{
        const data=await chatCallsApi.history(chatId!);
        if(active)setHistory({chatId,rows:data.results,error:false});
      }catch{
        if(active)setHistory(previous=>({chatId,rows:previous.chatId===chatId?previous.rows:[],error:true}));
      }finally{busy=false;}
    }
    void refresh();
    const timer=window.setInterval(()=>void refresh(),5000);
    return()=>{active=false;window.clearInterval(timer);};
  },[chatId,version]);
  return history.chatId===chatId?history:{chatId,rows:[],error:false};
}

export type ChatTimelineItem =
  | {kind:'message';message:ChatMessage;at:string}
  | {kind:'call';call:ChatVideoCall;at:string};

export function chatTimeline(messages:ChatMessage[],calls:ChatVideoCall[]):ChatTimelineItem[]{
  const items:ChatTimelineItem[]=[
    ...messages.map(message=>({kind:'message' as const,message,at:message.created_at})),
    ...calls.map(call=>({kind:'call' as const,call,at:call.started_at})),
  ];
  // Stable sorting keeps message order for equal timestamps.
  return items.sort((a,b)=>new Date(a.at).getTime()-new Date(b.at).getTime());
}

export function formatCallDuration(seconds:number):string {
  const total=Math.max(0,Math.floor(seconds));
  const hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60),remaining=total%60;
  return hours ? `${hours}h ${minutes}m ${remaining}s` : minutes ? `${minutes}m ${remaining}s` : `${remaining}s`;
}

export function ChatCallEntry({call,userId}:{call:ChatVideoCall;userId:string}){
  const mine=call.caller_id===userId;
  const state=!mine&&call.response==='declined'?'declined':!mine&&call.response==='pending'&&call.state==='completed'?'missed':call.state;
  const status=({ringing:'Ringing',connected:'In progress',completed:'Ended',declined:'Declined',missed:'Missed / unanswered'})[state];
  const duration=(state==='completed'||state==='connected')&&typeof call.duration_seconds==='number'&&Number.isFinite(call.duration_seconds)?formatCallDuration(call.duration_seconds):null;
  const time=new Date(call.started_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  return <div className={`chat-call-entry ${mine?'mine':''}`}>
    <div className={`chat-call-entry-card ${state}`}>
      {state==='missed'||state==='declined'?<PhoneMissed size={19}/>:<Video size={19}/>}
      <div><strong>{mine?'Outgoing video call':'Incoming video call'}</strong><small>{status}{duration!==null&&<> · <span className="chat-call-duration" title="Call duration from answer to end (group calls show room duration)">{duration}</span></>}</small></div>
      <time dateTime={call.started_at}>{time}</time>
    </div>
  </div>;
}
