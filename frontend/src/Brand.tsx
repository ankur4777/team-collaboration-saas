import { LayoutGrid } from 'lucide-react';

export default function Brand({ compact = false, name = 'TeamWorkspace', logoUrl }: { compact?: boolean; name?: string; logoUrl?: string | null }) {
  return <div className="brand" aria-label={name}>
    <span className={'brand-mark' + (logoUrl ? ' has-logo' : '')} aria-hidden="true">
      {logoUrl ? <img src={logoUrl} alt="" /> : <LayoutGrid size={19} strokeWidth={2.6}/>}
    </span>
    {!compact && <span className="brand-name">{name==='TeamWorkspace'?<>team<span className="brand-accent">workspace</span></>:name}</span>}
  </div>;
}
