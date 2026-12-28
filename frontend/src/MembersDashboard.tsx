import {EmployeePhoto,EmployeeMeta} from './EmployeeIdentity';
import {useWorkspaceLiveRefresh} from './useWorkspaceLiveRefresh';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {Building2,Eye,KeyRound,Mail,Pause,Play,Plus,RefreshCw,Search,ShieldCheck,Trash2,Users,Pencil,X} from 'lucide-react';
import {api,type ChatDirectoryData,type Member} from './api';
import './MembersDashboard.css';
import HodTitle from './HodTitle';

interface UpdateInput {job_title?:string;department_id?:string|null;suspended_until?:string|null;suspension_reason?:string}
interface Props {
  workspaceId:string|null;
  members:Member[];
  currentUserId:string;
  canManage:boolean;
  busyMemberId:string|null;
  onInvite:()=>void;
  onChangeRole:(member:Member,role:'admin'|'member')=>Promise<void>;
  onUpdate:(member:Member,data:UpdateInput)=>Promise<void>;
  onResetPassword:(member:Member)=>Promise<void>;
  onRemove:(member:Member)=>Promise<void>;
}
type EmployeeModal={kind:'edit'|'details'|'suspend';member:Member}|null;
type AccessFilter='all'|'admin'|'member'|'hod';

