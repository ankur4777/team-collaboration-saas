import type {HodInfo,HodModule} from './api';

export type HodTab=HodModule|'access';
export const hodTabs:readonly {id:HodTab;label:string}[]=[
  {id:'employees',label:'Department employees'},
  {id:'access',label:'Module access'},
  {id:'invitations',label:'Invite employee'},
  {id:'tasks',label:'Department tasks'},
  {id:'chats',label:'Department groups'},
  {id:'meetings',label:'Department meetings'},
  {id:'calendar',label:'Department calendar'},
  {id:'files',label:'Department files'},
  {id:'reports',label:'Department reports'},
];
export function availableHodTabs(info?:HodInfo|null){
  return hodTabs.filter(tab=>info?.modules.includes(tab.id==='access'?'employees':tab.id));
}
export function hodTabForView(info:HodInfo|null|undefined,view:string):HodTab|null{
  return availableHodTabs(info).find(tab=>'hod-'+tab.id===view)?.id??null;
}
export function firstHodView(info?:HodInfo|null):string|null{
  const tab=availableHodTabs(info)[0];return tab?'hod-'+tab.id:null;
}
export function contextualHodView(info:HodInfo|null|undefined,view:string):string|null{
  const tab:Partial<Record<string,HodTab>>={members:'employees',departments:'employees',chats:'chats',meetings:'meetings',calendar:'calendar',files:'files',tasks:'tasks'};
  const candidate=tab[view];
  return candidate&&hodTabForView(info,'hod-'+candidate)?'hod-'+candidate:null;
}
