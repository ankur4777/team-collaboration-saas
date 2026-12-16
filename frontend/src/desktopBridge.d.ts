export {};
declare global {
  interface Window {
    teamWorkspaceDesktop?: {
      isDesktop: true;
      incomingCall: (id:string, caller:string)=>void;
      clearCall: (id:string)=>void;
      workspaceReady: (ready:boolean)=>void;
    };
  }
}
