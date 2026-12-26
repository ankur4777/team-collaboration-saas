export {};
declare global {
  interface Window {
    teamWorkspaceDesktop?: {
      isDesktop: true;
      showWorkspaceAlert?: (body:string)=>Promise<boolean>;
      incomingCall: (id:string, caller:string)=>void;
      clearCall: (id:string)=>void;
      onCallAction: (listener:(payload:{callId:string;action:'accept'|'decline'})=>void)=>()=>void;
      workspaceReady: (ready:boolean)=>void;
    };
  }
}
