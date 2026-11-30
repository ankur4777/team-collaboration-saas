import { LayoutGrid } from 'lucide-react';

export default function Brand({ compact = false, name = 'TeamWorkspace' }: { compact?: boolean;name?:string }) {
  return <div className="brand" aria-label={name}><span className="brand-mark" aria-hidden="true"><LayoutGrid size={19} strokeWidth={2.6}/></span>{!compact && <span>{name==='TeamWorkspace'?<>team<span className="brand-accent">workspace</span></>:name}</span>}</div>;
}
