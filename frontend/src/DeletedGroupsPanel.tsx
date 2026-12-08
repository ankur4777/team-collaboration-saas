import {useEffect,useState} from 'react';
import {ArrowLeft,Clock3,Download,MessageCircle,Search,ShieldAlert,Trash2,Users} from 'lucide-react';
import {api,type DeletedGroupRecord} from './api';

type Filter='all'|'direct'|'group';

export default function DeletedGroupsPanel({platform=false,onBack}:{platform?:boolean;onBack?:()=>void}){
  const [items,setItems]=useState<DeletedGroupRecord[]>([]);
  const [selected,setSelected]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState<Filter>('all');
  const [actionError,setActionError]=useState('');
  const [working,setWorking]=useState(false);

  useEffect(()=>{
    let active=true;
    setLoading(true);
    setError('');
    (platform?api.platformDeletedGroups():api.deletedGroups())
      .then(result=>{if(active){setItems(result.items);setSelected(result.items[0]?.id||null);}})
      .catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'Could not load deleted history');})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[platform]);

  const directCount=items.filter(row=>row.kind==='direct').length;
  const groupCount=items.length-directCount;
  const normalizedQuery=query.trim().toLowerCase();
  const visibleItems=items.filter(row=>{
    const matchesType=filter==='all'||row.kind===filter;
    const matchesQuery=!normalizedQuery||[
      row.group_title,row.deleted_by,row.deleted_by_email,row.workspace,row.kind,
    ].filter(Boolean).join(' ').toLowerCase().includes(normalizedQuery);
    return matchesType&&matchesQuery;
  });
  const record=visibleItems.find(row=>row.id===selected)||visibleItems[0]||null;
  const roleLabel=(role:string)=>role==='admin'?'Workspace admin':'Employee';

  const dateLabel=(value:string)=>new Date(value).toLocaleString();
  const downloadTranscript=()=>{
    if(!record)return;
    const lines=[
      record.group_title||'Untitled conversation',
      record.kind==='direct'?'Direct chat':'Group',
      `Workspace: ${record.workspace}`,
      `Deleted: ${dateLabel(record.deleted_at)}`,
      `Deleted by: ${record.deleted_by} (${roleLabel(record.deleted_by_role)}) <${record.deleted_by_email}>`,
      '',
      `Participants (${record.participants.length})`,
      ...record.participants.map(person=>`- ${person.name} <${person.email}>`),
      '',
      `Messages (${record.messages.length})`,
      ...record.messages.flatMap(message=>[
        `[${dateLabel(message.created_at)}] ${message.sender} <${message.sender_email}>`,
        message.deleted_at?'[Message deleted]':(message.body||'[Attachment]'),
        ...(message.attachment?[`Attachment: ${message.attachment.name} (${message.attachment.content_type}, ${message.attachment.size} bytes)`]:[]),
        '',
      ]),
    ];
    const blob=new Blob([lines.join('\\n')],{type:'text/plain;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    const safeName=(record.group_title||'conversation').replace(/[^a-z0-9_-]+/gi,'-').replace(/^-|-$/g,'').slice(0,70)||'conversation';
    link.href=url;
    link.download=`${safeName}-transcript.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  const deleteHistory=async()=>{
    if(!record||working)return;
    const message=platform
      ? 'Permanently delete this saved conversation history? This cannot be undone.'
      : 'Remove this record from workspace history? The Super Admin will retain it in platform history.';
    if(!window.confirm(message))return;
    setWorking(true);
    setActionError('');
    try{
      if(platform)await api.deletePlatformDeletedGroup(record.id);
      else await api.deleteDeletedGroup(record.id);
      const nextItems=items.filter(item=>item.id!==record.id);
      setItems(nextItems);
      setSelected(nextItems[0]?.id||null);
    }catch(reason){
      setActionError(reason instanceof Error?reason.message:'Could not delete this history record');
    }finally{
      setWorking(false);
    }
  };


  return <section className={platform?'pa-deleted-groups':'deleted-groups-page'}>
    <div className="dg-heading">
      <div>
        {onBack&&<button type="button" className="outline-button dg-back-button" onClick={onBack}><ArrowLeft size={15}/> Settings</button>}
        <div className="dg-eyebrow">{platform?'PLATFORM AUDIT':'ADMIN ONLY'}</div>
        <h1>Deleted chats &amp; groups</h1>
        <p>{platform?'Review deleted conversations across all workspaces.':'Review employee-deleted chats and groups in this workspace.'}</p>
      </div>
      <span className="dg-count"><Trash2 size={14}/>{items.length} records</span>
    </div>

    {error&&<p className="dg-error" role="alert">{error}</p>}
    {loading
      ? <div className="dg-empty"><span className="dg-loading-dot"/><strong>Loading deleted history…</strong></div>
      : !items.length
        ? <div className="dg-empty"><ShieldAlert size={24}/><strong>No deleted conversations yet</strong><span>Deleted chats and groups that you’re allowed to review will appear here.</span></div>
        : <>
          <div className="dg-summary" aria-label="Deleted history summary">
            <div className="dg-metric"><span className="dg-metric-icon"><Trash2 size={18}/></span><span><small>Total records</small><strong>{items.length}</strong></span></div>
            <div className="dg-metric"><span className="dg-metric-icon"><MessageCircle size={18}/></span><span><small>Direct chats</small><strong>{directCount}</strong></span></div>
            <div className="dg-metric"><span className="dg-metric-icon"><Users size={18}/></span><span><small>Groups</small><strong>{groupCount}</strong></span></div>
          </div>

          <div className="dg-toolbar">
            <label className="dg-search">
              <Search size={17}/>
              <input type="search" aria-label="Search deleted history" placeholder="Search chats, groups, or people" value={query} onChange={event=>setQuery(event.target.value)}/>
            </label>
            <div className="dg-filters" role="group" aria-label="Filter deleted history">
              {([['all','All'],['direct','Chats'],['group','Groups']] as const).map(([value,label])=>
                <button type="button" key={value} className={filter===value?'active':''} aria-pressed={filter===value} onClick={()=>setFilter(value)}>{label}<span>{value==='all'?items.length:value==='direct'?directCount:groupCount}</span></button>
              )}
            </div>
          </div>

          <div className="dg-layout">
            <aside className="dg-list" aria-label="Deleted conversations">
              <div className="dg-list-header"><strong>Deleted conversations</strong><span>{visibleItems.length}</span></div>
              {visibleItems.length
                ? visibleItems.map(row=><button type="button" key={row.id} className={'dg-list-row '+(record?.id===row.id?'selected':'')} onClick={()=>setSelected(row.id)}>
                    <span className="dg-record-icon">{row.kind==='direct'?<MessageCircle size={17}/>:<Users size={17}/>}</span>
                    <span className="dg-record-copy">
                      <span className="dg-record-title"><strong>{row.group_title||'Untitled conversation'}</strong><small className="dg-record-kind">{row.kind==='direct'?'Direct chat':'Group'}</small></span>
                      {platform&&<span className="dg-record-workspace">{row.workspace}</span>}
                      <span className="dg-record-meta"><span>Deleted by {row.deleted_by}</span><time>{dateLabel(row.deleted_at)}</time></span>
                    </span>
                  </button>)
                : <div className="dg-list-empty"><Search size={19}/><strong>No matches</strong><span>Try another name or filter.</span></div>
              }
            </aside>

            {record
              ? <article className="dg-detail">
                  <header>
                    <div className="dg-detail-heading">
                      <span className="dg-detail-type">{record.kind==='direct'?<MessageCircle size={15}/>:<Users size={15}/>} {record.kind==='direct'?'Direct chat':'Group'}</span>
                      <h2>{record.group_title||'Untitled conversation'}</h2>
                      <p><Clock3 size={14}/> Deleted {dateLabel(record.deleted_at)}</p>
                      <p className="dg-deleted-by">By <strong>{record.deleted_by}</strong> · {roleLabel(record.deleted_by_role)} · {record.deleted_by_email}</p>
                      {platform&&<p className="dg-workspace-name">Workspace: <strong>{record.workspace}</strong></p>}
                    </div>
                    <div className="dg-detail-actions">
                      <span className="dg-readonly">Read only</span>
                      <button type="button" className="dg-download-button" onClick={downloadTranscript}><Download size={15}/> Download chat</button>
                      <button type="button" className="dg-delete-button" disabled={working} onClick={deleteHistory}><Trash2 size={15}/>{working?'Deleting…':platform?'Delete permanently':'Remove history'}</button>
                    </div>
                  </header>

                  {actionError&&<p className="dg-error" role="alert">{actionError}</p>}

                  <section>
                    <h3><Users size={16}/> Participants <span>{record.participants.length}</span></h3>
                    <div className="dg-members">{record.participants.map((person,index)=><span key={person.email+index}><strong>{person.name}</strong><small>{person.email}</small></span>)}</div>
                  </section>

                  <section>
                    <h3><MessageCircle size={16}/> Messages <span>{record.messages.length}</span></h3>
                    {record.messages.length
                      ? <div className="dg-messages">{record.messages.map((message,index)=><div className="dg-message" key={message.id||index}>
                          <div className="dg-message-heading"><strong>{message.sender}</strong><time>{dateLabel(message.created_at)}</time></div>
                          <p>{message.deleted_at?'This message was deleted.':message.body||'Attachment'}</p>
                          {message.attachment&&<span className="dg-attachment">{message.attachment.name}</span>}
                        </div>)}</div>
                      : <p className="dg-empty-inline">This conversation had no messages.</p>
                    }
                  </section>
                </article>
              : <div className="dg-detail-empty"><Search size={24}/><strong>No matching conversations</strong><span>Change your search or filter to see other records.</span></div>
            }
          </div>
        </>
    }
  </section>;
}
