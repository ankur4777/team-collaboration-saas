import { useState } from 'react';
import type { IdentityPerson } from './EmployeeIdentity';

export default function ChatAvatar({ person }: { person?: IdentityPerson }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const url = person?.avatar_url;
  if (url && url !== failedUrl) {
    return <img className="chat-profile-photo" src={url} alt="" onError={() => setFailedUrl(url)} />;
  }
  return <>{person?.full_name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join('') || '?'}</>;
}
