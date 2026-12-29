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
  const refreshedLogo = useRef(false);
  const refreshLogoRef = useRef(onLogoRefresh);
  refreshLogoRef.current = onLogoRefresh;

  useEffect(() => {
    setDisplayLogoUrl(logoUrl || null);
    refreshedLogo.current = false;
    if (!logoUrl && refreshLogoRef.current) {
      refreshedLogo.current = true;
      void refreshLogoRef.current().then((freshUrl) => {
        if (freshUrl) setDisplayLogoUrl(freshUrl);
      }).catch(() => {});
    }
  }, [logoUrl]);

  async function refreshLogo() {
    if (refreshedLogo.current) {
      setDisplayLogoUrl(null);
      return;
    }
    refreshedLogo.current = true;
    try {
      const refreshedUrl = await refreshLogoRef.current?.();
      if (refreshedUrl && refreshedUrl !== displayLogoUrl) {
        setDisplayLogoUrl(refreshedUrl);
      } else {
        setDisplayLogoUrl(null);
      }
    } catch {
      setDisplayLogoUrl(null);
    }
  }

  const content = <>
    <span className={'brand-mark' + (displayLogoUrl ? ' has-logo' : '')} aria-hidden="true">
      {displayLogoUrl ? <img src={displayLogoUrl} alt="" onError={() => void refreshLogo()} /> : <LayoutGrid size={19} strokeWidth={2.6}/>}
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
