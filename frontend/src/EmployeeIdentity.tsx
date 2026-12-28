import {useState} from 'react';
import './EmployeeIdentity.css';
export type IdentityPerson={full_name:string;avatar_url?:string|null;job_title?:string;workspace_role?:string;hod_department?:string;is_platform_admin?:boolean};
export function employeeRole(person?:IdentityPerson|null,role?:string){
  if(person?.hod_department)return 'HOD ('+person.hod_department+')';
  const value=role||person?.workspace_role;
  return value==='admin'?'Workspace Admin':value==='senior'?'Senior Employee':value==='member'?'Employee':person?.is_platform_admin?'Super Admin':'';
}
export function EmployeePhoto({person,className='employee-identity-avatar'}:{person?:IdentityPerson|null;className?:string}){
  const [failed,setFailed]=useState<string|null>(null);
  const url=person?.avatar_url;
  const initials=person?.full_name.trim().split(/\s+/).slice(0,2).map(part=>part[0]?.toUpperCase()).join('')||'?';
  return <span className={className+' employee-photo'} aria-hidden="true">{url&&url!==failed?<img src={url} alt="" onError={()=>setFailed(url)}/>:initials}</span>;
}
export function EmployeeMeta({person,role}:{person?:IdentityPerson|null;role?:string}){
  const designation=person?.job_title?.trim();
  const label=employeeRole(person,role);
  if(!designation&&!label)return null;
  return <small className="employee-identity-meta">{[designation,label].filter(Boolean).join(' · ')}</small>;
}
export default function EmployeeIdentity({person,role,showPhoto=true,showMeta=true}:{person:IdentityPerson;role?:string;showPhoto?:boolean;showMeta?:boolean}){
  return <span className="employee-identity">{showPhoto&&<EmployeePhoto person={person}/>}<span className="employee-identity-copy"><strong>{person.full_name}</strong>{showMeta&&<EmployeeMeta person={person} role={role}/>}</span></span>;
}
