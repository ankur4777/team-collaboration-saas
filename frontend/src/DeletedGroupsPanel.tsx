import {subscribeWorkspaceRefresh} from './useWorkspaceLiveRefresh';
import { useAutoDismissMessage } from './useAutoDismissMessage';
import {useEffect,useState} from 'react';
import {ArrowLeft,Clock3,Download,MessageCircle,Search,ShieldAlert,Trash2,Users,X} from 'lucide-react';
import {api,type DeletedGroupRecord} from './api';

type Filter='all'|'direct'|'group';

export default function DeletedGroupsPanel({platform=false,onBack,initialId}:{platform?:boolean;onBack?:()=>void;initialId?:string}){
  const [items,setItems]=useState<DeletedGroupRecord[]>([]);
  const [selected,setSelected]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState<Filter>('all');
  const [actionError,setActionError]=useState('');
  const [actionSuccess,setActionSuccess]=useState('');
  useAutoDismissMessage(actionSuccess, setActionSuccess);
  const [working,setWorking]=useState(false);

  useEffect(()=>{
    let active=true,initial=true;setLoading(true);setError('');
    const refresh=async()=>{const first=initial;initial=false;try{
      const result=await (platform?api.platformDeletedGroups():api.deletedGroups());if(!active)return;
      setItems(result.items);setSelected(old=>result.items.some(row=>row.id===old)?old:result.items.some(row=>row.id===initialId)?initialId||null:result.items[0]?.id||null);setError('');
    }catch(reason){if(active&&first)setError(reason instanceof Error?reason.message:'Could not load deleted history');}
    finally{if(active&&first)setLoading(false);}};
    void refresh();const stop=subscribeWorkspaceRefresh(refresh,20000);return()=>{active=false;stop();};
  },[platform,initialId]);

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
    void (async()=>{
      try{
        await document.fonts?.ready;
        const scale=2,pageWidth=816,pageHeight=1056,margin=54;
        const canvas=document.createElement('canvas');
        canvas.width=pageWidth*scale;
        canvas.height=pageHeight*scale;
        const ctx=canvas.getContext('2d');
        if(!ctx)throw new Error('PDF export is not supported in this browser');
        ctx.scale(scale,scale);
        const pages:Uint8Array[]=[];
        let y=margin;
        const startPage=(first:boolean)=>{
          ctx.fillStyle='#ffffff';ctx.fillRect(0,0,pageWidth,pageHeight);
          if(!first){
            ctx.fillStyle='#718096';ctx.font='600 11px "Inter Variable", Inter, sans-serif';
            ctx.fillText(record.group_title||'Conversation transcript',margin,38);
            ctx.strokeStyle='#e5eaf0';ctx.beginPath();ctx.moveTo(margin,52);ctx.lineTo(pageWidth-margin,52);ctx.stroke();
            y=76;
          }else y=margin;
        };
        const savePage=()=>{
          const encoded=canvas.toDataURL('image/jpeg',0.94).split(',')[1];
          const binary=atob(encoded);
          const bytes=new Uint8Array(binary.length);
          for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
          pages.push(bytes);
        };
        const addText=(value:string,size=12,color='#34465d',weight=400,gap=7)=>{
          const font=`${weight} ${size}px "Inter Variable", Inter, sans-serif`;
          ctx.font=font;ctx.fillStyle=color;
          const maxWidth=pageWidth-margin*2;
          const paragraphs=value.split('\n');
          for(const paragraph of paragraphs){
            const words=paragraph.split(/\s+/).filter(Boolean);
            let line='';
            const lines:string[]=[];
            if(!words.length)lines.push('');
            for(const word of words){
              const candidate=line?line+' '+word:word;
              if(line&&ctx.measureText(candidate).width>maxWidth){lines.push(line);line=word;}
              else line=candidate;
            }
            if(line)lines.push(line);
            for(const textLine of lines){
              const lineHeight=Math.max(16,size*1.55);
              if(y+lineHeight>pageHeight-margin){savePage();startPage(false);ctx.font=font;ctx.fillStyle=color;}
              if(textLine)ctx.fillText(textLine,margin,y);
              y+=lineHeight;
            }
          }
          y+=gap;
        };
        startPage(true);
        addText(record.group_title||'Untitled conversation',22,'#172a42',700,4);
        addText(record.kind==='direct'?'Direct chat':'Group conversation',11,'#e85a24',700,12);
        addText(`Workspace: ${record.workspace}`,11,'#64748b',400,3);
        addText(`Deleted: ${dateLabel(record.deleted_at)}`,11,'#64748b',400,3);
        addText(`Deleted by: ${record.deleted_by} · ${roleLabel(record.deleted_by_role)} · ${record.deleted_by_email}`,11,'#64748b',400,15);
        addText(`Participants (${record.participants.length})`,14,'#20364f',700,8);
        for(const person of record.participants)addText(`${person.name} <${person.email}>`,11,'#42546a',400,2);
        y+=8;
        addText(`Messages (${record.messages.length})`,14,'#20364f',700,8);
        if(!record.messages.length)addText('This conversation had no messages.',11,'#718096',400,8);
        for(const message of record.messages){
          addText(`[${dateLabel(message.created_at)}] ${message.sender} <${message.sender_email}>`,11,'#263c55',700,3);
          addText(message.deleted_at?'[Message deleted]':(message.body||'[Attachment]'),12,'#34465d',400,4);
          if(message.attachment)addText(`Attachment: ${message.attachment.name} · ${message.attachment.content_type} · ${message.attachment.size} bytes`,10,'#718096',400,6);
          y+=5;
        }
        savePage();

        const encoder=new TextEncoder();
        const chunks:Uint8Array[]=[];
        let byteOffset=0;
        const offsets=[0];
        const append=(bytes:Uint8Array)=>{chunks.push(bytes);byteOffset+=bytes.length;};
        const appendText=(value:string)=>append(encoder.encode(value));
        appendText('%PDF-1.4\n');
        const objectCount=2+pages.length*3;
        const addObject=(id:number,parts:(string|Uint8Array)[])=>{
          offsets[id]=byteOffset;appendText(`${id} 0 obj\n`);
          for(const part of parts)typeof part==='string'?appendText(part):append(part);
          appendText('\nendobj\n');
        };
        addObject(1,['<< /Type /Catalog /Pages 2 0 R >>']);
        const pageIds=pages.map((_,index)=>3+index*3);
        addObject(2,[`<< /Type /Pages /Count ${pages.length} /Kids [ ${pageIds.map(id=>`${id} 0 R`).join(' ')} ] >>`]);
        pages.forEach((image,index)=>{
          const pageId=pageIds[index],imageId=pageId+1,contentId=pageId+2;
          const stream=encoder.encode('q\n612 0 0 792 0 0 cm\n/Im0 Do\nQ');
          addObject(pageId,[`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`]);
          addObject(imageId,[`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`,image,'\nendstream']);
          addObject(contentId,[`<< /Length ${stream.length} >>\nstream\n`,stream,'\nendstream']);
        });
        const xrefOffset=byteOffset;
        appendText(`xref\n0 ${objectCount+1}\n0000000000 65535 f \n`);
        for(let id=1;id<=objectCount;id++)appendText(`${String(offsets[id]).padStart(10,'0')} 00000 n \n`);
        appendText(`trailer\n<< /Size ${objectCount+1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);
        const pdf=new Blob(chunks,{type:'application/pdf'});
        const url=URL.createObjectURL(pdf);
        const link=document.createElement('a');
        const safeName=(record.group_title||'conversation').replace(/[^a-z0-9_-]+/gi,'-').replace(/^-|-$/g,'').slice(0,70)||'conversation';
        link.href=url;link.download=`${safeName}-transcript.pdf`;
        document.body.appendChild(link);link.click();link.remove();
        window.setTimeout(()=>URL.revokeObjectURL(url),30000);
      }catch(reason){
        setActionError(reason instanceof Error?reason.message:'Could not create the PDF transcript');
      }
    })();
  };
  const deleteHistory=async()=>{
    if(!record||working)return;
    const message=platform
      ? 'Permanently delete this saved conversation history? This cannot be undone.'
      : 'Remove this record from workspace history? The Super Admin will retain it in platform history.';
    if(!window.confirm(message))return;
    setWorking(true);
    setActionError('');
    setActionSuccess('');
    try{
      if(platform)await api.deletePlatformDeletedGroup(record.id);
      else await api.deleteDeletedGroup(record.id);
      const nextItems=items.filter(item=>item.id!==record.id);
      setItems(nextItems);
      setSelected(nextItems[0]?.id||null);
      setActionSuccess(platform?'Conversation history permanently deleted successfully.':'Conversation removed from workspace history successfully.');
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

    {actionSuccess&&<div role="status" aria-live="polite" className="pa-success-toast"><span>{actionSuccess}</span><button type="button" aria-label="Dismiss confirmation" onClick={()=>setActionSuccess('')}><X size={16}/></button></div>}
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
                      <button type="button" className="dg-icon-action" onClick={downloadTranscript} title="Download chat as PDF" aria-label="Download chat as PDF"><Download size={16}/></button>
                      <button type="button" className="dg-icon-action danger" disabled={working} onClick={deleteHistory} title={platform?'Permanently delete history':'Remove from workspace history'} aria-label={platform?'Permanently delete history':'Remove from workspace history'}><Trash2 size={16}/></button>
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
