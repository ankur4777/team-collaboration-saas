import EmployeeIdentity from './EmployeeIdentity';
import {useWorkspaceLiveRefresh} from './useWorkspaceLiveRefresh';
import { useAutoDismissMessage } from './useAutoDismissMessage';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Download, Eye, File as FileIcon, FileText, FolderOpen, Image, Search, Share2, Trash2, Upload, X } from 'lucide-react';
import { api, type FileSharingInput, type WorkspaceFile } from './api';
import { FileSharingDialog, workspaceSharing } from './FileSharingPicker';
import SharedFilePreview from './SharedFilePreview';
import SharedFileDeleteDialog from './SharedFileDeleteDialog';
import './SharedFilesPanel.css';

type Category = 'all' | 'images' | 'documents';
const LIMIT = 5 * 1024 * 1024;

function sizeLabel(bytes:number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.ceil(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
function dateLabel(value:string) {
  return new Intl.DateTimeFormat(undefined, {day:'numeric', month:'short', year:'numeric'}).format(new Date(value));
}
function FileGlyph({type}:{type:string}) {
  return type.startsWith('image/') ? <Image size={21}/> : type === 'application/pdf' ? <FileText size={21}/> : <FileIcon size={21}/>;
}

export default function SharedFilesPanel({workspaceId,departmentName,requestedFile,onRequestHandled}:{workspaceId:string|null;departmentName?:string;requestedFile?:{id:string;nonce:number}|null;onRequestHandled?:()=>void}) {
  const [files,setFiles] = useState<WorkspaceFile[]>([]);
  const [query,setQuery] = useState('');
  const [category,setCategory] = useState<Category>('all');
  const [page,setPage] = useState(1);
  const [total,setTotal] = useState(0);
  const pageSize = 10;
  const [loading,setLoading] = useState(true);
  const [uploading,setUploading] = useState(false);
  const [error,setError] = useState('');
  const [success,setSuccess] = useState('');
  const [sharing,setSharing] = useState<FileSharingInput>(workspaceSharing);
  const [shareTarget,setShareTarget] = useState<WorkspaceFile|null>(null);
  const [shareError,setShareError] = useState('');
  const [savingShare,setSavingShare] = useState(false);
  useAutoDismissMessage(success, setSuccess);
  const [preview,setPreview] = useState<{file:WorkspaceFile|File;workspaceId:string|null}|null>(null);
  const [uploadError,setUploadError] = useState('');
  const [deleteTarget,setDeleteTarget] = useState<{file:WorkspaceFile;workspaceId:string|null}|null>(null);
  const [deleting,setDeleting] = useState(false);
  const [deleteError,setDeleteError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const activeWorkspace = useRef(workspaceId);
  const loadSequence=useRef(0);
  const appliedQuery=useRef('');
  activeWorkspace.current = workspaceId;

  useEffect(() => { setPreview(null); setDeleteTarget(null); setDeleteError(''); setShareTarget(null); setShareError(''); setSharing(workspaceSharing()); }, [workspaceId]);

  useEffect(()=>{if(!workspaceId||!requestedFile)return;let active=true;api.workspaceFileDetail(requestedFile.id).then(file=>{if(active){setPreview({file,workspaceId});onRequestHandled?.();}}).catch(reason=>{if(active){setError(reason instanceof Error?reason.message:'File unavailable.');onRequestHandled?.();}});return()=>{active=false;};},[workspaceId,requestedFile?.nonce]);

  async function load(nextQuery=query, nextCategory=category, nextPage=page, silent=false) {
    const sequence=++loadSequence.current;
    if (!workspaceId) { setFiles([]); setLoading(false); return; }
    if(!silent){setLoading(true); setError('');}
    try {
      const response = await api.workspaceFiles(nextQuery, nextCategory, nextPage);
      if(sequence!==loadSequence.current||activeWorkspace.current!==workspaceId)return;
      setFiles(response.results);
      setTotal(response.total ?? response.results.length);
    } catch (reason) {
      if(sequence===loadSequence.current&&!silent)setError(reason instanceof Error ? reason.message : 'Could not load shared files');
    } finally {
      if(sequence===loadSequence.current)setLoading(false);
    }
  }
  useEffect(() => { void load(appliedQuery.current, category, page); return()=>{loadSequence.current++;}; }, [workspaceId, category, page]);
  useWorkspaceLiveRefresh(()=>load(appliedQuery.current,category,page,true),Boolean(workspaceId));

  function selectFile(file:File|undefined) {
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    if (file.size <= 0 || file.size > LIMIT) {
      setError('Choose a file up to 5 MB.');
      return;
    }
    if (!/\.(png|jpe?g|webp|pdf|txt)$/i.test(file.name)) {
      setError('Choose a PNG, JPEG, WebP, PDF, or TXT file.');
      return;
    }
    setError(''); setUploadError('');
    setSharing(workspaceSharing());
    setPreview({file,workspaceId});
  }

  async function upload(file:File) {
    if (uploading) return;
    const uploadWorkspace = workspaceId;
    setUploading(true); setUploadError('');
    try {
      const row = sharing.scope==='workspace' ? await api.uploadWorkspaceFile(file) : await api.uploadWorkspaceFile(file,sharing);
      if (activeWorkspace.current === uploadWorkspace) {
        setPage(1);
        setTotal(current => current + 1);
        setFiles(current => [row, ...current.filter(item => item.id !== row.id)].slice(0, pageSize));
        setPreview(null);
        setSuccess('File uploaded successfully.');
      }
    } catch (reason) {
      if (activeWorkspace.current === uploadWorkspace) setUploadError(reason instanceof Error ? reason.message : 'Could not upload file');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }
  function submitSearch(event:FormEvent) {
    event.preventDefault();
    appliedQuery.current=query;
    setPage(1);
    void load(query, category, 1);
  }

  async function download(file:WorkspaceFile) {
    try { await api.downloadWorkspaceFile(file); setSuccess(`Download started for ${file.name}.`); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not download file'); }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting || deleteTarget.workspaceId !== activeWorkspace.current) return;
    const target = deleteTarget;
    setDeleting(true); setDeleteError('');
    try {
      await api.deleteWorkspaceFile(target.file.id);
      if (activeWorkspace.current === target.workspaceId) {
        setFiles(current => current.filter(file => file.id !== target.file.id));
        setTotal(current => Math.max(0, current - 1));
        if (files.length === 1 && page > 1) setPage(value => value - 1);
        setDeleteTarget(null);
        setSuccess(`${target.file.name} deleted successfully.`);
      }
    } catch (reason) {
      if (activeWorkspace.current === target.workspaceId) setDeleteError(reason instanceof Error ? reason.message : 'Could not delete file');
    } finally { setDeleting(false); }
  }

  async function saveSharing(value:FileSharingInput) {
    if (!shareTarget || savingShare) return;
    const target=shareTarget;
    const workspace=workspaceId;
    setSavingShare(true); setShareError('');
    try {
      const row=await api.updateWorkspaceFileSharing(target.id,value);
      if (activeWorkspace.current===workspace) {
        setFiles(current=>current.map(file=>file.id===row.id?row:file));
        setShareTarget(null); setSuccess('File sharing updated successfully.');
      }
    } catch (reason) {
      if (activeWorkspace.current===workspace) setShareError(reason instanceof Error?reason.message:'Could not update sharing.');
    } finally { setSavingShare(false); }
  }

  return <section className="shared-files-page" aria-label="Shared files">
    {success && <div className="shared-files-success" role="status" aria-live="polite"><CheckCircle2 size={18}/><span>{success}</span><button type="button" aria-label="Dismiss message" onClick={()=>setSuccess('')}><X size={16}/></button></div>}
    <header className="shared-files-heading">
      <div>
        <div className="eyebrow">WORKSPACE LIBRARY</div>
        <h1>Shared files</h1>
        <p>{departmentName?'Share files with your department or selected employees in it.':'Share files with your workspace, selected employees, or departments.'}</p>
      </div>
      <label className={"shared-files-upload" + (uploading ? ' busy' : '')}>
        <Upload size={16}/>{uploading ? 'Uploading…' : 'Upload file'}
        <input ref={inputRef} type="file" aria-label="Upload a shared file" disabled={uploading}
          accept=".png,.jpg,.jpeg,.webp,.pdf,.txt" onChange={event => selectFile(event.target.files?.[0])}/>
      </label>
    </header>

    <div className="shared-files-toolbar">
      <form className="shared-files-search" onSubmit={submitSearch}>
        <Search size={17}/><input value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Search files" aria-label="Search shared files"/>
        <button className="outline-button" type="submit">Search</button>
      </form>
      <div className="shared-files-filter" role="group" aria-label="File type filter">
        {([['all','All files'],['images','Images'],['documents','Documents']] as const).map(([value,label]) =>
          <button key={value} type="button" className={category===value ? 'active' : ''}
            onClick={() => { setPage(1); setCategory(value); }}>{label}</button>)}
      </div>
    </div>

    {error && <div className="shared-files-error" role="alert">{error}</div>}
    <div className="shared-files-summary">{loading ? 'Loading files…' : `${files.length} file${files.length===1?'':'s'} in this workspace`}</div>
    {loading ? <div className="shared-files-empty"><FolderOpen size={30}/><p>Loading your workspace files…</p></div>
      : files.length === 0 ? <div className="shared-files-empty"><FolderOpen size={34}/><h2>No shared files yet</h2><p>Upload a PDF, image, or text file to make it available to your workspace.</p></div>
      : <div className="shared-files-list">{files.map(file =>
        <article key={file.id} className="shared-file-row">
          <span className="shared-file-icon"><FileGlyph type={file.content_type}/></span>
          <div className="shared-file-main"><button type="button" className="shared-file-name" onClick={() => setPreview({file,workspaceId})}
            aria-label={`Preview ${file.name}`} title={file.name}>{file.name}</button><small>{sizeLabel(file.size)} · Uploaded by <EmployeeIdentity person={file.uploaded_by}/> · {dateLabel(file.created_at)}{file.share_scope==='selected'&&' · Selected recipients'}</small></div>
          <div className="shared-file-actions">
            {file.can_share&&<button type="button" className="shared-file-preview-button" title="Manage sharing"
              aria-label={`Share ${file.name}`} onClick={()=>{setShareError('');setShareTarget(file);}}><Share2 size={16}/>Share</button>}
            <button type="button" className="shared-file-delete-icon" disabled={deleting || !file.can_delete}
              title={file.can_delete ? 'Delete file' : 'You do not have permission to delete this file'}
              onClick={() => {setDeleteError('');setDeleteTarget({file,workspaceId});}}
              aria-label={`Delete ${file.name}`}><Trash2 size={16}/></button>
            <button type="button" className="shared-file-icon-action" title="Preview" onClick={() => setPreview({file,workspaceId})}
              aria-label={`Open preview of ${file.name}`}><Eye size={16}/></button>
            <button type="button" className="shared-file-icon-action" title="Download" onClick={() => void download(file)}
              aria-label={`Download ${file.name}`}><Download size={16}/></button>
          </div>
        </article>)}</div>}
    {!loading && total > pageSize && <nav className="shared-files-pagination" aria-label="Shared files pagination">
      <button type="button" className="outline-button" disabled={page===1} onClick={() => setPage(value => value - 1)}>Previous</button>
      <span>Page {page} of {Math.ceil(total / pageSize)}</span>
      <button type="button" className="outline-button" disabled={page * pageSize >= total} onClick={() => setPage(value => value + 1)}>Next</button>
    </nav>}
    <p className="shared-files-note">Allowed: PNG, JPEG, WebP, PDF, and TXT files up to 5 MB. Files are visible only inside this workspace.</p>
    {preview && preview.workspaceId === workspaceId && <SharedFilePreview key={preview.file instanceof File ? 'selected-file' : preview.file.id}
      file={preview.file} uploading={uploading} uploadError={uploadError} onUpload={file => void upload(file)}
      sharing={sharing} onSharingChange={setSharing} departmentName={departmentName}
      onClose={() => { if (!uploading) setPreview(null); }}/>}
    {shareTarget&&<FileSharingDialog key={shareTarget.id} file={shareTarget} saving={savingShare} error={shareError}
      onClose={()=>setShareTarget(null)} onSave={value=>void saveSharing(value)}/>}
    {deleteTarget && deleteTarget.workspaceId === workspaceId && <SharedFileDeleteDialog name={deleteTarget.file.name}
      deleting={deleting} error={deleteError} onCancel={() => {if(!deleting)setDeleteTarget(null);}} onConfirm={() => void confirmDelete()}/>}
  </section>;
}


