// Store only navigation, not form contents or private records, in the current tab.
export function lastPageKey(userId:string,workspaceId:string|null,platform=false){
  return 'teamworkspace:last-page:'+JSON.stringify([userId,platform?'platform':'workspace',workspaceId]);
}
export function readLastPage(key:string,allowed:(page:string)=>boolean,fallback='overview'):string{
  try{
    const page=sessionStorage.getItem(key);
    return page&&allowed(page)?page:fallback;
  }catch{return fallback;}
}
export function saveLastPage(key:string,page:string){
  try{sessionStorage.setItem(key,page);}catch{/* Navigation still works if storage is blocked. */}
}
export function workspaceStartPage(key:string,allowed:(page:string)=>boolean,meetingLink:boolean):string{
  if(meetingLink){
    if(allowed('meetings'))return 'meetings';
    if(allowed('calendar'))return 'calendar';
  }
  return readLastPage(key,allowed);
}
