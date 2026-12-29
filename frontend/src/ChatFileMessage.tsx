import {isAndroidClient,nativeFileAction} from './androidFiles';
import {isAndroidWorkspaceApp} from './androidAlerts';
import {useEffect,useLayoutEffect,useRef,useState,type FormEvent} from 'react';
import {Check,Download,FileText,Image as ImageIcon,Maximize2,Paperclip,Plus,Send,Smile,X} from 'lucide-react';
import {api,type Person,type PrivateAttachment} from './api';
import MentionInput from './MentionInput';
import WorkspaceDialog from './WorkspaceDialog';
import VoiceNoteRecorder from './VoiceNoteRecorder';
import {inlineNativeRecorderSupported} from './androidVoice';
import {Trash2} from 'lucide-react';
import './ChatFileMessage.css';

function sizeLabel(bytes:number){return bytes<1024*1024?`${Math.ceil(bytes/1024)} KB`:`${(bytes/(1024*1024)).toFixed(1)} MB`;}
const imageTypes=['image/png','image/jpeg','image/webp'];

export function ChatFileMessage({file}:{file:PrivateAttachment}){
  const [expanded,setExpanded]=useState(false),[error,setError]=useState(''),[downloading,setDownloading]=useState(false),[failedImage,setFailedImage]=useState(false);
  const image=imageTypes.includes(file.content_type),source=api.privateAttachmentPreviewUrl(file);
  async function download(){if(downloading)return;setDownloading(true);setError('');try{await api.downloadPrivateAttachment(file);}catch(reason){setError(reason instanceof Error?reason.message:'File could not be downloaded.');}finally{setDownloading(false);}}
  async function previewPdf(){setError('');try{const response=await fetch(source,{credentials:'same-origin',cache:'no-store'});if(!response.ok)throw new Error('File unavailable or access denied');const blob=await response.blob();const url=URL.createObjectURL(new Blob([blob],{type:'application/pdf'}));if(nativeFileAction(url,file.name,'application/pdf','preview'))window.setTimeout(()=>URL.revokeObjectURL(url),60000);else URL.revokeObjectURL(url);}catch(reason){setError(reason instanceof Error?reason.message:'Could not preview PDF');}}
  return <div className={`chat-file-message${image?' is-image':''}`}>
    {image&&!failedImage&&<button type="button" className="chat-file-image" aria-label={`Preview ${file.name}`} onClick={()=>setExpanded(true)}><img loading="lazy" src={source} alt={file.name} onError={()=>setFailedImage(true)}/><span><Maximize2 size={18}/></span></button>}
    {file.content_type.startsWith('audio/')&&<audio controls preload="none" src={source} aria-label={`Play ${file.name}`}/>}
    <div className="chat-file-document"><span className="chat-file-type">{image?<ImageIcon size={21}/>:<FileText size={23}/>}</span><div><strong title={file.name}>{file.name}</strong><small>{sizeLabel(file.size)} · {file.name.split('.').pop()?.toUpperCase()}</small></div>{isAndroidClient()&&file.content_type==='application/pdf'&&<button type="button" className="icon-button" aria-label={`Preview ${file.name}`} title="Preview PDF" onClick={()=>void previewPdf()}><Maximize2 size={18}/></button>}<button type="button" className="icon-button" disabled={downloading} aria-label={`Download ${file.name}`} title="Download" onClick={()=>void download()}><Download size={18}/></button></div>
    {failedImage&&<small className="chat-file-error">Image preview unavailable. You can still download the file.</small>}
    {error&&<p className="chat-file-error" role="alert">{error}</p>}
    {expanded&&<WorkspaceDialog title={file.name} onClose={()=>setExpanded(false)}><div className="chat-file-large-preview"><img src={source} alt={file.name}/><button type="button" className="outline-button" disabled={downloading} onClick={()=>void download()}><Download size={16}/>Download</button>{error&&<p role="alert">{error}</p>}</div></WorkspaceDialog>}
  </div>;
}

export function ChatComposer({draft,onDraft,onBlur,people,busy,editing,onCancelEdit,onSendText,onSendFile,onCreate,focusActive=false}:{draft:string;onDraft:(value:string)=>void;onBlur:()=>void;people:Person[];busy:boolean;editing:boolean;onCancelEdit:()=>void;onSendText:(event:FormEvent)=>Promise<void>;onSendFile:(file:File)=>Promise<void>;onCreate?:()=>void;focusActive?:boolean}){
  const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState(''),[error,setError]=useState('');
  const input=useRef<HTMLInputElement>(null),sending=useRef(false),live=useRef(true),form=useRef<HTMLFormElement>(null),textarea=useRef<HTMLTextAreaElement>(null),emojiRoot=useRef<HTMLDivElement>(null);
  const [emojiOpen,setEmojiOpen]=useState(false),[recording,setRecording]=useState(false);
  const focusPending=useRef(false),focusActiveRef=useRef(focusActive);
  focusActiveRef.current=focusActive;
  const [focusVersion,setFocusVersion]=useState(0);
  function restoreTypingFocus(){
    if(!live.current||!focusActiveRef.current)return;
    focusPending.current=true;
    setFocusVersion(value=>value+1);
  }
  // Request focus only on opening/reopening the active composer or submitting
  // a message. Incoming messages and ordinary background refreshes do not
  // steal focus. Wait until the disabled fieldset has been re-enabled.
  useLayoutEffect(()=>{focusPending.current=focusActive;},[focusActive]);
  useLayoutEffect(()=>{
    const field=textarea.current;
    if(!focusActive||!focusPending.current||busy||recording||!field||field.matches(':disabled'))return;
    focusPending.current=false;
    if(field.closest('[hidden]')||document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'))return;
    field.focus({preventScroll:true});
    const end=field.value.length;
    field.setSelectionRange(end,end);
  },[focusActive,busy,recording,file,focusVersion]);
  useEffect(()=>{if(!emojiOpen)return;function outside(event:PointerEvent){if(!emojiRoot.current?.contains(event.target as Node))setEmojiOpen(false);}function escape(event:KeyboardEvent){if(event.key==='Escape'){setEmojiOpen(false);textarea.current?.focus();}}document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};},[emojiOpen]);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  useEffect(()=>{if(editing){setFile(null);setError('');textarea.current?.focus();const end=draft.length;textarea.current?.setSelectionRange(end,end);}},[editing]);
  useEffect(()=>{if(!file||!imageTypes.includes(file.type)){setPreview('');return;}const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url);},[file]);
  async function submit(event:FormEvent){
    event.preventDefault();if(busy||sending.current||recording)return;
    if(!file){
      try{await onSendText(event);}
      finally{restoreTypingFocus();}
      return;
    }
    sending.current=true;setError('');
    try{await onSendFile(file);if(live.current)setFile(null);}
    catch(reason){if(live.current)setError(reason instanceof Error?reason.message:'File could not be sent. Try again.');}
    finally{sending.current=false;restoreTypingFocus();}
  }
  const inlineVoice=inlineNativeRecorderSupported();
  const phoneComposer=isAndroidWorkspaceApp()||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const voicePreview=inlineVoice&&file?.type.startsWith('audio/')&&file.name.startsWith('Voice note ');
  if(voicePreview&&file)return <form ref={form} className="private-chat-compose chat-file-compose chat-voice-preview-compose" onSubmit={event=>void submit(event)}>
    <div className="chat-voice-preview-row" role="group" aria-label="Attachment preview"><button type="button" className="icon-button chat-record-discard" disabled={busy} aria-label="Remove attachment" onClick={()=>{setFile(null);setError('');}}><Trash2 size={20}/></button><AudioDraft file={file}/><button className="send-button" aria-label="Send message" title="Send voice note" disabled={busy}><Send size={20}/></button></div>
    {error&&<p className="chat-file-error" role="alert">{error}</p>}{busy&&<small role="status">Sending voice note…</small>}
  </form>;
  return <form ref={form} className={'private-chat-compose chat-file-compose'+(inlineVoice&&recording?' chat-inline-voice-active':'')+(editing?' chat-editing-compose':'')} onSubmit={event=>void submit(event)}>
    {editing&&<div className="chat-compose-editing"><strong>Edit message</strong><button type="button" className="icon-button" aria-label="Cancel editing message" title="Cancel editing" disabled={busy} onClick={onCancelEdit}><X size={17}/></button></div>}
    {file&&<div className="chat-pending-file" role="group" aria-label="Attachment preview">
      <div className="chat-pending-heading"><strong>Ready to send</strong><button type="button" className="icon-button" disabled={busy} aria-label="Remove attachment" onClick={()=>{setFile(null);setError('');}}><X size={18}/></button></div>
      {preview?<img src={preview} alt={`Preview ${file.name}`}/>:file.type.startsWith('audio/')?<AudioDraft file={file}/>:<div className="chat-pending-document"><FileText size={32}/><span>{file.name.split('.').pop()?.toUpperCase()} document</span></div>}
      <div className="chat-pending-name"><strong>{file.name}</strong><small>{sizeLabel(file.size)}</small></div>
    </div>}
    {error&&<p className="chat-file-error" role="alert">{error}</p>}
    <fieldset className={'chat-compose-fields'+(onCreate&&!editing?' chat-has-create':'')} disabled={busy}>
      <input ref={input} className="chat-file-picker" aria-label="Choose attachment" type="file" hidden={editing} accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.webm,.ogg,.m4a,.mp3" onChange={event=>{
        const chosen=event.target.files?.[0];event.target.value='';if(!chosen)return;
        if(!/\.(png|jpe?g|webp|pdf|txt|webm|ogg|m4a|mp3)$/i.test(chosen.name)){setError('Choose a PNG, JPEG, WebP, PDF, TXT or supported audio file.');return;}
        if(!chosen.size||chosen.size>5*1024*1024){setError('Choose a nonempty file up to 5 MB.');return;}
        setFile(chosen);setError('');
      }}/>
      {onCreate&&!editing&&<button type="button" className="chat-create-button icon-button" aria-label="Create or share" title="Create or share" disabled={recording} onClick={onCreate}><Plus size={20}/></button>}
      <button type="button" className="chat-paperclip icon-button" aria-label="Attach a file" title="Attach a file" hidden={editing} disabled={recording} onClick={()=>input.current?.click()}><Paperclip size={21}/></button>
      <div ref={emojiRoot} className="chat-compose-emoji"><button type="button" className="icon-button" aria-label="Choose emoji" aria-expanded={emojiOpen} onClick={()=>setEmojiOpen(value=>!value)}><Smile size={21}/></button>{emojiOpen&&<div className="chat-compose-emoji-picker" role="group" aria-label="Emoji picker">{['😀','😃','😊','🙂','😂','😍','🥰','😎','🤔','😢','😭','😮','👍','👎','👏','🙏','🤝','👌','❤️','💙','💚','🎉','🎊','✨','✅','💯','🔥','💡','👀','🙌','👋','🚀'].map(emoji=><button type="button" key={emoji} aria-label={`Insert ${emoji}`} onClick={()=>{const start=textarea.current?.selectionStart??draft.length,end=textarea.current?.selectionEnd??draft.length;if(draft.length-(end-start)+emoji.length>4000)return;onDraft(draft.slice(0,start)+emoji+draft.slice(end));setEmojiOpen(false);window.setTimeout(()=>{textarea.current?.focus();textarea.current?.setSelectionRange(start+emoji.length,start+emoji.length);},0);}}>{emoji}</button>)}</div>}</div>
      <MentionInput multiline textareaRef={textarea} enterCreatesNewline={phoneComposer} onEnterSend={phoneComposer?undefined:()=>form.current?.requestSubmit()} disabled={recording||busy} ariaLabel={editing?"Edit message":"Write a message"} value={draft} placeholder={editing?'Edit message…':file?'Add a caption…':'Write a message…'} people={people} onChange={onDraft} onBlur={onBlur}/>
      {!file&&!editing&&<VoiceNoteRecorder disabled={busy||Boolean(draft.trim())} onRecordingChange={active=>{setRecording(active);if(active)setEmojiOpen(false);}} onReady={note=>{setFile(note);setError('');}}/>}
      <button className="send-button" aria-label={editing?'Save edited message':'Send message'} title={editing?'Save edited message':file?'Send attachment':'Send message'} disabled={busy||recording||(!file&&!draft.trim())}>{editing?<Check size={19}/>:<Send size={18}/>}</button>
    </fieldset>
    {busy&&file&&<small className="chat-file-sending" role="status">Sending attachment…</small>}
  </form>;
}

function AudioDraft({file}:{file:File}){
  const [source,setSource]=useState('');
  useEffect(()=>{const url=URL.createObjectURL(file);setSource(url);return()=>URL.revokeObjectURL(url);},[file]);
  return <audio controls src={source} aria-label="Preview voice note"/>;
}
