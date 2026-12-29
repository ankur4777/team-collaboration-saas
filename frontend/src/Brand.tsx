import { useRef } from 'react';
import { Camera, LayoutGrid } from 'lucide-react';

type Props = {
  compact?: boolean;
  name?: string;
  logoUrl?: string | null;
  nameColor?: string;
  onLogoChange?: (file: File) => void | Promise<void>;
};

export default function Brand({ compact = false, name = 'TeamWorkspace', logoUrl, nameColor, onLogoChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const content = <>
    <span className={'brand-mark' + (logoUrl ? ' has-logo' : '')} aria-hidden="true">
      {logoUrl ? <img src={logoUrl} alt="" /> : <LayoutGrid size={19} strokeWidth={2.6}/>}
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
