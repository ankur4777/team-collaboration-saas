import {useEffect,useState} from 'react';
import {api,type ChatSearchPerson} from './api';

export default function useChatPeopleSearch(value:string,workspaceId?:string|null) {
  const query=value.trim();
  const [state,setState]=useState<{query:string;workspaceId?:string|null;people:ChatSearchPerson[];error:string}|null>(null);
  useEffect(()=>{
    setState(null);
    if(!query||query.length>100)return;
    let active=true;
    const timer=window.setTimeout(()=>{
      void api.searchChatPeople(query).then(result=>{
        if(active)setState({query,workspaceId,people:result.people,error:''});
      }).catch(()=>{
        if(active)setState({query,workspaceId,people:[],error:'Could not search company employees. Try again.'});
      });
    },150);
    return()=>{active=false;window.clearTimeout(timer);};
  },[query,workspaceId]);
  const current=state?.query===query&&state.workspaceId===workspaceId?state:null;
  return {people:current?.people||[],loading:Boolean(query&&query.length<=100&&!current),error:current?.error||''};
}
