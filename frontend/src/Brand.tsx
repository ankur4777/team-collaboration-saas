import { useEffect, useRef, useState } from 'react';
import { Camera, LayoutGrid } from 'lucide-react';

type Props = {
  compact?: boolean;
  name?: string;
  logoUrl?: string | null;
  nameColor?: string;
  onLogoChange?: (file: File) => void | Promise<void>;
  onLogoRefresh?: () => Promise<string | null>;
};

export default function Brand({ compact = false, name = 'TeamWorkspace', logoUrl, nameColor, onLogoChange, onLogoRefresh }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [displayLogoUrl, setDisplayLogoUrl] = useState(logoUrl || null);
  const refreshLogoRef = useRef(onLogoRefresh);
  refreshLogoRef.current = onLogoRefresh;
  const currentSource = useRef<string | null>(logoUrl || null);
  const retryUsed = useRef(false);
  const requestVersion = useRef(0);
  const alive = useRef(false);

  function showLogo(url: string | null) {
    currentSource.current = url;
    setDisplayLogoUrl(url);
  }

  // Session metadata and the branding endpoint both point to the same
  // company-owned logo. Retry a transient image error once, even when the
  // canonical URL has not changed. Ignore responses from an obsolete render.
  function retryUrl(url: string) {
    if (url.startsWith('data:image/')) return url;
    const next = new URL(url, window.location.origin);
    next.searchParams.set('logo_retry', String(Date.now()));
    return next.toString();
  }

  useEffect(() => {
    alive.current = true;
    retryUsed.current = false;
    showLogo(logoUrl || null);
    const refresh = async () => {
      const loader = refreshLogoRef.current;
      if (!loader || !alive.current || currentSource.current) return;
      const version = ++requestVersion.current;
      try {
        const fresh = await loader();
        if (!alive.current || version !== requestVersion.current) return;
        retryUsed.current = false;
        showLogo(fresh ? retryUrl(fresh) : null);
      } catch { /* Keep the fallback until the next foreground/online event. */ }
    };
    // Recover an already-failed logo on returning to this workspace.
    const foreground = () => { if (!document.hidden) void refresh(); };
    if (!logoUrl) void refresh();
    window.addEventListener('focus', foreground);
    window.addEventListener('online', foreground);
    document.addEventListener('visibilitychange', foreground);
    return () => {
      alive.current = false;
      ++requestVersion.current;
      window.removeEventListener('focus', foreground);
      window.removeEventListener('online', foreground);
      document.removeEventListener('visibilitychange', foreground);
    };
  }, [logoUrl]);

  async function refreshLogo(failedUrl: string) {
    if (!alive.current || currentSource.current !== failedUrl) return;
    const loader = refreshLogoRef.current;
    if (!loader || retryUsed.current) {
      ++requestVersion.current;
      showLogo(null);
      return;
    }
    retryUsed.current = true;
    const version = ++requestVersion.current;
    try {
      const fresh = await loader();
      if (!alive.current || version !== requestVersion.current) return;
      const next = fresh ? retryUrl(fresh) : null;
      showLogo(next === failedUrl ? null : next);
    } catch {
      if (alive.current && version === requestVersion.current) showLogo(null);
    }
  }

  const content = <>
    <span className={'brand-mark' + (displayLogoUrl ? ' has-logo' : '')} aria-hidden="true">
      {displayLogoUrl ? <img src={displayLogoUrl} alt="" onError={() => void refreshLogo(displayLogoUrl)} /> : <LayoutGrid size={19} strokeWidth={2.6}/>}
      {onLogoChange && <span className="brand-edit-indicator"><Camera size={11}/></span>}
    </span>
    {!compact && <span className="brand-name" style={nameColor?{color:nameColor}:undefined}>{name==='TeamWorkspace'&&!nameColor?<>team<span className="brand-accent">workspace</span></>:name}</span>}
  </>;

  if (onLogoChange) return <>
    <button
      type="button"
      className="brand brand-logo-editor"
      aria-label={'Change ' + name + ' logo'}
      title="Change company logo"
      onClick={() => input.current?.click()}
    >{content}</button>
    <input
      ref={input}
      className="brand-logo-input"
      type="file"
      accept="image/png,image/jpeg,image/webp"
      aria-label="Upload company logo"
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void onLogoChange(file);
      }}
    />
  </>;

  return <div className="brand" aria-label={name}>{content}</div>;
}
