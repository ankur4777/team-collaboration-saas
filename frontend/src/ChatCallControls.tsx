import {Video} from 'lucide-react';
import type {ChatThread} from './api';
import {useChatCalls} from './ChatCallProvider';

export default function ChatCallControls({chat}:{chat:ChatThread;userId:string;onActivity?:()=>void}){
  const calls=useChatCalls();
  return <div className="chat-call-controls"><button type="button" className="conversation-icon-button" aria-label="Start video call" title="Video call" disabled={!calls||calls.busy} onClick={()=>void calls?.start(chat.id)}><Video size={18}/></button></div>;
}
