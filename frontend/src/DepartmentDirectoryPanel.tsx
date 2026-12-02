import {useCallback,useEffect,useState} from 'react';
import {Building2,RefreshCw,Users} from 'lucide-react';
import {api,type ChatDirectoryData, type Person} from './api';
import ChatDirectory from './ChatDirectory';
import './DepartmentDirectoryPanel.css';

export default function DepartmentDirectoryPanel({workspaceId,currentUser,onOpenChat}:{workspaceId:string|null;currentUser:Person;onOpenChat:(chatId:string)=>void}) {
  const [data,setData]=useState<ChatDirectoryData|null>(null);
  const [loading,setLoading]=useState(true);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const load=useCallback(async()=>{
    if(!workspaceId){setData(null);setLoading(false);return;}
    setLoading(true);setError('');
    try{setData(await api.chatDirectory());}
    catch(e){setError(e instanceof Error?e.message:'Could not load departments.');}
    finally{setLoading(false);}
  },[workspaceId]);
  useEffect(()=>{void load();},[load]);
  async function startChat(email:string){
    setWorking(true);setError('');
    try{const thread=await api.startDirectChat(email);onOpenChat(thread.id);}
    catch(e){setError(e instanceof Error?e.message:'Could not open this conversation.');}
    finally{setWorking(false);}
  }
  return <section className="department-directory-page">
    <header className="department-page-heading">
      <div className="department-page-mark"><Building2 size={22}/></div>
      <div><div className="eyebrow">YOUR WORKSPACE / PEOPLE</div><h1>Departments</h1><p>Browse departments, teams, and colleagues in one place.</p></div>
      <button type="button" className="outline-button department-refresh" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/>Refresh</button>
    </header>
    {error&&<div className="department-page-error" role="alert">{error}</div>}
    <div className="department-directory-card">
      <div className="department-card-heading"><div><h2><Users size={17}/> Organization directory</h2><p>Expand a department, then a team, to find and message a colleague.</p></div>{data&&<span>{data.departments.length} departments · {data.teams.length} teams</span>}</div>
      <ChatDirectory data={data} loading={loading} currentUserId={currentUser.id} workspaceId={workspaceId} busy={working} onReload={()=>void load()} onStartChat={email=>void startChat(email)}/>
    </div>
  </section>;
}
