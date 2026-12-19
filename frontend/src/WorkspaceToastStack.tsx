import {createContext,useContext,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import './FileSharedNotifications.css';

const ToastHost=createContext<HTMLDivElement|null>(null);
export function WorkspaceToastProvider({children}:{children:ReactNode}){
  const [host,setHost]=useState<HTMLDivElement|null>(null);
  return <ToastHost.Provider value={host}>{children}<div ref={setHost} className="workspace-toast-stack" aria-label="Workspace alerts"/></ToastHost.Provider>;
}
export function WorkspaceToast({children}:{children:ReactNode}){
  const host=useContext(ToastHost);
  return host?createPortal(children,host):<>{children}</>;
}
