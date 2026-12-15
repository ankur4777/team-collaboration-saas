import {useEffect,useState} from 'react';
import {Video,PhoneMissed} from 'lucide-react';
import {chatCallsApi,type ChatVideoCall} from './api';
import {useChatCalls} from './ChatCallProvider';

export default function ChatCallHistory({chatId,userId}:{chatId:string;userId:string}){
  const [rows,setRows]=useState<ChatVideoCall[]>([]),[error,setError]=useState(false);
  const version=useChatCalls()?.version;
  useEffect(()=>{
    let active=true,busy=false;
    setRows([]);setError(false);
    async function refresh(){if(!active||busy)return;busy=true;try{const data=await chatCallsApi.history(chatId);if(active){setRows(data.results);setError(false);}}catch{if(active){setRows([]);setError(true);}}finally{busy=false;}}
    void refresh();const timer=window.setInterval(()=>void refresh(),5000);
    return()=>{active=false;window.clearInterval(timer);};
  },[chatId,version]);
  if(!rows.length&&!error)return null;
  return <details className="chat-call-history" open><summary>Video call history ({rows.length})</summary><div className="chat-call-history-list">
    {error&&<small role="alert">Call history unavailable. Retrying…</small>}
    {rows.map(call=>{
      const state=call.caller_id!==userId&&call.response==='declined'?'declined':call.caller_id!==userId&&call.response==='pending'&&call.state==='completed'?'missed':call.state;
      const status=({ringing:'Ringing',connected:'In progress',completed:'Ended',declined:'Declined',missed:'Missed / unanswered'})[state];
      return <div key={call.id} className={'chat-call-history-item '+state}>{state==='missed'||state==='declined'?<PhoneMissed size={18}/>:<Video size={18}/>}<div><strong>{call.caller_id===userId?'Outgoing video call':'Incoming video call'}</strong><small>{call.caller_id===userId?'You':call.caller} · {status}</small></div><time dateTime={call.started_at}>{new Date(call.started_at).toLocaleString()}</time></div>;
    })}
  </div></details>;
}
