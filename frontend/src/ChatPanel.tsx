import EmployeeIdentity,{employeeRole} from './EmployeeIdentity';
import DeleteMessageConfirmation from './DeleteMessageConfirmation';
import {useAndroidBack} from './useAndroidBack';
import {useWorkspaceLiveRefresh,subscribeWorkspaceRefresh} from './useWorkspaceLiveRefresh';
import { useAutoDismissMessage } from './useAutoDismissMessage';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowRight,
  Bell,
  BellOff,
  Building2,
  Check,
  CheckCheck,
  CheckSquare,
  FileText,
  Info,
  LogOut,
  MessageCircle,
  Maximize2,
  Minus,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  api,
  hodApi,
  type ChatMessage,
  type ChannelMessageCursor,
  type ChatThread,
  type Member,
  type Person,
  type PresenceMap,
  type ChatDirectoryData,
} from "./api";
import TasksPanel from "./TasksPanel";
import ChatReactionBar from "./ChatReactionBar";
import useChatPeopleSearch from "./useChatPeopleSearch";
import {
  connectConversationSocket,
  mergeFreshHistory,
} from "./conversationSocket";
import { ApiError } from "./api";
import { ChatComposer, ChatFileMessage } from "./ChatFileMessage";
import ChatCreateDialog from "./ChatCreateDialog";
import ChatCardContent from "./ChatCardContent";
import "./ChatCollaboration.css";
import { useConversationDraft } from "./conversationDrafts";
import ReplyPreview from "./ReplyPreview";
import MessageActions from "./MessageActions";
import MessageContext from "./MessageContext";
import { PresenceStatus, presenceLabel } from "./WorkspacePresence";
import PinnedMessages from "./PinnedMessages";
import ForwardMessageDialog from "./ForwardMessageDialog";
import ChatOptionsMenu from "./ChatOptionsMenu";
import ChatDetails from "./ChatDetails";
import ChatAvatar from "./ChatAvatar";
import ChatCallControls from "./ChatCallControls";
import { ChatCallEntry, chatTimeline, useChatCallHistory } from "./ChatCallHistory";
import HodTitle from "./HodTitle";
import "./ChatPanel.css";
import "./WhatsAppChat.css";

function contactFor(chat: ChatThread, userId: string) {
  return (
    chat.participants.find((p) => p.user.id !== userId)?.user ||
    chat.participants.find((p) => p.user.id === userId)?.user
  );
}
function titleFor(chat: ChatThread, userId: string) {
  if (chat.kind === "group") return chat.title;
  const contact = contactFor(chat, userId);
  return contact
    ? contact.id === userId
      ? `${contact.full_name} (You)`
      : contact.full_name
    : "Direct conversation";
}
function timeFor(value: string) {
  return new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}
function messageOrder(a: ChatMessage, b: ChatMessage) {
  return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}

interface Props {
  workspaceId: string | null;
  currentUser: Person;
  members: Member[];
  presence?: PresenceMap;
  requestedChat?: { id: string; nonce: number; messageId?: string } | null;
  onRead?: () => void;
  onSearchMessages?: (query:string)=>void;
  notificationVersion?: number;
  callsEnabled?: boolean;
  tasksEnabled?: boolean;
  filesEnabled?: boolean;
  onOpenActivityModule?: (module:'tasks'|'meetings'|'files',recordId?:string)=>void;
  section: 'chats'|'tasks';
  onSectionChange: (section:'chats'|'tasks')=>void;
  floating?: boolean;
  surfaceVisible?: boolean;
  onMinimize?: ()=>void;
  onExpand?: ()=>void;
  onUnreadChange?: (count:number)=>void;
}

export default function ChatPanel({
  workspaceId,
  currentUser,
  members,
  presence = {},
  requestedChat,
  onRead,
  onSearchMessages,
  notificationVersion = 0,
  callsEnabled = false,
  tasksEnabled = false,
  filesEnabled = false,
  onOpenActivityModule,
  section,
  onSectionChange: setSection,
  floating = false,
  surfaceVisible = true,
  onMinimize,
  onExpand,
  onUnreadChange,
}: Props) {
  const [details, setDetails] = useState<"info" | "search" | "media" | "pins" | null>(
      null,
    ),
    [searchJump, setSearchJump] = useState<{
      id: string;
      nonce: number;
    } | null>(null),
    [notice, setNotice] = useState("");
  useEffect(() => {
    setDetails(null);
    setSearchJump(null);
  }, [workspaceId]);
  useAutoDismissMessage(notice, setNotice);

  const [directory, setDirectory] = useState<ChatDirectoryData | null>(null),
    [directoryLoading, setDirectoryLoading] = useState(true);
  const [threadKind, setThreadKind] = useState<
    "all" | "direct" | "group" | "department"
  >("all");
  const [departmentGroupTitle, setDepartmentGroupTitle] = useState("");
  const [departmentGroupMembers, setDepartmentGroupMembers] = useState<
    string[]
  >([]);
  const [departmentDropActive, setDepartmentDropActive] = useState(false);
  const [departmentTargetGroupId, setDepartmentTargetGroupId] = useState<
    string | null
  >(null);
  const directoryRun = useRef(0);
  const loadDirectory = useCallback(async (silent=false) => {
    const run = ++directoryRun.current;
    if (!workspaceId) return false;
    if(!silent)setDirectoryLoading(true);
    try {
      const rows = await api.chatDirectory();
      if (run !== directoryRun.current) return false;
      setDirectory(rows);
      return true;
    } catch {
      /* Directory displays an unavailable state; existing chats remain accessible. */
      return false;
    } finally {
      if (run === directoryRun.current) setDirectoryLoading(false);
    }
  }, [workspaceId]);
  useEffect(() => {
    setDirectory(null);
    void loadDirectory();
    return () => {
      directoryRun.current++;
    };
  }, [loadDirectory]);
  useEffect(() => {
    setDepartmentTargetGroupId(null);
    setDepartmentGroupMembers([]);
    setDepartmentGroupTitle("");
  }, [workspaceId]);
  const [jumpClosed, setJumpClosed] = useState<number | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(true);
  useEffect(()=>{onUnreadChange?.(threads.reduce((sum,thread)=>sum+thread.unread_count,0));},[threads,onUnreadChange]);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    setDetails(null);
    setSearchJump(null);
  }, [selected]);
  const [pinVersion, setPinVersion] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const callHistory = useChatCallHistory(section === "chats" ? selected : null);
  const timeline = useMemo(()=>chatTimeline(messages, callHistory.rows),[messages,callHistory.rows]);
  const [historyCursor, setHistoryCursor] =
    useState<ChannelMessageCursor | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);
  const shouldStickToBottomRef = useRef(true);
  const lastAutoScrollChatRef = useRef<string | null>(null);
  const historyRequestRef = useRef(0);
  const scrollRestoreRef = useRef<{ height: number; top: number } | null>(null);
  const scopeRef = useRef({ selected, workspaceId });
  scopeRef.current = { selected, workspaceId };
  const { draft, setDraft, writeDraft } = useConversationDraft(
    currentUser.id,
    workspaceId,
    "chat",
    selected,
  );
  const [forwardId, setForwardId] = useState<string | null>(null);
  const forwardTarget = messages.find((row) => row.id === forwardId);
  const [replyTo, setReplyTo] = useState<{
    chatId: string;
    messageId: string;
  } | null>(null);
  const replyTarget =
    replyTo?.chatId === selected
      ? messages.find((row) => row.id === replyTo.messageId && !row.deleted_at)
      : undefined;
  const [mode, setMode] = useState<"direct" | "group" | null>(null);
  const [directEmail, setDirectEmail] = useState("");
  const [groupTitle, setGroupTitle] = useState("");
  const [groupEmails, setGroupEmails] = useState<string[]>([]);
  const [groupSearch, setGroupSearch] = useState("");
  const [groupNameTouched, setGroupNameTouched] = useState(false);
  const [createError, setCreateError] = useState("");
  const createDialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mode) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    setGroupSearch("");
    setGroupNameTouched(false);
    setCreateError("");
    createDialogRef.current
      ?.querySelector<HTMLElement>("input, select")
      ?.focus();
    return () => previousFocus?.focus();
  }, [mode]);
  const [working, setWorking] = useState(false);
  const [deleteTarget,setDeleteTarget]=useState<{chatId:string;workspaceId:string|null;messageId:string}|null>(null);
  useEffect(()=>{setDeleteTarget(null);},[selected,workspaceId,section]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [readReceiptMessageId, setReadReceiptMessageId] = useState<string | null>(null);
  useEffect(() => { setReadReceiptMessageId(null); }, [selected, workspaceId]);
  const [managingGroup, setManagingGroup] = useState(false);
  const [addEmail, setAddEmail] = useState("");
  const [groupAddError, setGroupAddError] = useState("");
  useEffect(() => { setManagingGroup(false); setAddEmail(""); setGroupAddError(""); }, [selected, workspaceId]);
  const [error, setError] = useState("");
  const [, setConnected] = useState(false);
  const [filter, setFilter] = useState("");
  const [searchOpen,setSearchOpen]=useState(false);
  const peopleSearch = useChatPeopleSearch(searchOpen && !showArchived ? filter : "", workspaceId);
  const searchInputRef=useRef<HTMLInputElement>(null);
  useEffect(()=>{if(searchOpen)searchInputRef.current?.focus();},[searchOpen]);
  function closeConversationSearch(){setSearchOpen(false);setFilter("");}
  const bottomRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const lastTypingAtRef = useRef(0);
  const stopTypingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [loadedChatId, setLoadedChatId] = useState<string | null>(null);
  const [initialHistoryError,setInitialHistoryError]=useState(false);
  const lastMarkedRef = useRef<string | null>(null);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  const requestedChatRef = useRef(requestedChat);
  requestedChatRef.current = requestedChat;

  const listRequest = useRef(0);
  const listFlight = useRef<{org:string;run:number;queued:boolean;promise:Promise<boolean>}|null>(null);
  const loadThreads = useCallback((silent=false):Promise<boolean> => {
    const org = scopeRef.current.workspaceId;
    if (!org) {
      setThreadsLoading(false);
      return Promise.resolve(false);
    }
    const current=listFlight.current;
    if(current&&current.org===org&&current.run===listRequest.current){
      current.queued=true;
      return current.promise;
    }
    const run = ++listRequest.current;
    const flight={org,run,queued:false,promise:Promise.resolve(false)};
    listFlight.current=flight;
    if(!silent)setThreadsLoading(true);
    const valid=()=>run===listRequest.current&&scopeRef.current.workspaceId===org;
    flight.promise=(async()=>{
      let successful=false;
      do{
        flight.queued=false;
        try{
          const rows=await api.chats();
          if(!valid())return false;
          setThreads(rows);
          setSelected(current=>current&&rows.some(row=>row.id===current)?current:null);
          setThreadsLoading(false);
          successful=true;
        }catch(e){
          successful=false;
          if(valid())setError(e instanceof Error?e.message:"Could not load chats");
        }
      }while(valid()&&flight.queued);
      return valid()&&successful;
    })().finally(()=>{
      if(listFlight.current===flight)listFlight.current=null;
      if(valid())setThreadsLoading(false);
    });
    return flight.promise;
  }, []);

  useEffect(() => {
    setSelected(requestedChatRef.current?.id || null);
    setMessages([]);
    setLoadedChatId(null);
    lastMarkedRef.current = null;
    setEditingId(null);
    setManagingGroup(false);
    setThreads([]);
    setThreadsLoading(Boolean(workspaceId));
    if (workspaceId) void loadThreads();
    return () => {
      listRequest.current++;
    };
  }, [workspaceId, loadThreads]);

  const [manualRefreshing,setManualRefreshing]=useState(false);
  const [refreshFeedback,setRefreshFeedback]=useState("");
  const manualRefreshRun=useRef(0);
  const manualRefreshLock=useRef(false);
  useAutoDismissMessage(refreshFeedback,setRefreshFeedback);
  useEffect(()=>{
    setManualRefreshing(false);
    setRefreshFeedback("");
    manualRefreshLock.current=false;
    return ()=>{manualRefreshRun.current++;};
  },[workspaceId]);
  async function refreshConversations(){
    if(!workspaceId||manualRefreshLock.current)return;
    const run=++manualRefreshRun.current;
    const org=workspaceId;
    const current=()=>run===manualRefreshRun.current&&scopeRef.current.workspaceId===org;
    manualRefreshLock.current=true;
    setManualRefreshing(true);
    setRefreshFeedback("");
    // Keep the existing list and selection visible while revalidating.
    const minimum=new Promise<void>(resolve=>window.setTimeout(resolve,400));
    try{
      const [chatsOk,directoryOk]=await Promise.all([
        loadThreads(true),
        threadKind==="department"?loadDirectory(true):Promise.resolve(true),
        minimum,
      ]);
      if(current())setRefreshFeedback(chatsOk&&directoryOk?"Refreshed":"Refresh failed. Try again.");
    }catch{
      await minimum;
      if(current())setRefreshFeedback("Refresh failed. Try again.");
    }finally{
      if(current()){
        manualRefreshLock.current=false;
        setManualRefreshing(false);
      }
    }
  }

  useWorkspaceLiveRefresh(()=>loadThreads(true),Boolean(workspaceId),15000);
  // Employee/team directory is not message history; avoid reloading it for every message.
  useEffect(()=>{
    if(!workspaceId)return;
    const update=()=>{if(navigator.onLine&&!document.hidden)void loadDirectory(true);};
    const timer=window.setInterval(update,60000);
    window.addEventListener('focus',update);
    return()=>{window.clearInterval(timer);window.removeEventListener('focus',update);};
  },[workspaceId,loadDirectory]);
  useEffect(() => {
    if (notificationVersion > 0 && workspaceId) void loadThreads(true);
  }, [notificationVersion, workspaceId, loadThreads]);

  useEffect(() => {
    if (requestedChat?.id) {
      setSelected(requestedChat.id);
      setSection("chats");
      if (!threads.some(row => row.id === requestedChat.id)) {
        const request = requestedChat;
        const org = workspaceId;
        void loadThreads(true).then(ok => {
          if (ok && scopeRef.current.workspaceId === org && requestedChatRef.current?.nonce === request.nonce && requestedChatRef.current?.id === request.id) setSelected(request.id);
        });
      }
    }
  }, [requestedChat?.nonce, requestedChat?.id]);

  const markViewed = useCallback(
    async (chatId: string, messageId: string) => {
      try {
        const read = await api.markChatRead(chatId, messageId);
        setThreads((current) =>
          current.map((t) =>
            t.id === chatId
              ? {
                  ...t,
                  participants: t.participants.map((p) =>
                    p.user.id === currentUser.id
                      ? { ...p, last_read_at: read.last_read_at }
                      : p,
                  ),
                }
              : t,
          ),
        );
        void loadThreads();
        onReadRef.current?.();
      } catch (e) {
        lastMarkedRef.current = null;
        setError(e instanceof Error ? e.message : "Could not mark chat read");
      }
    },
    [currentUser.id, loadThreads],
  );

  useEffect(() => {
    setReplyTo(null);
    setForwardId(null);
    setInitialHistoryError(false);
    historyRequestRef.current++;
    setHistoryCursor(null);
    setLoadingOlder(false);
    scrollRestoreRef.current = null;
    if (!selected) {
      setMessages([]);
      setLoadedChatId(null);
      setConnected(false);
      return;
    }
    let valid = true;
    setMessages([]);
    setLoadedChatId(null);
    setTypingUsers({});
    setEditingId(null);
    setConnected(false);
    let revision = 0,
      syncing = false,
      historyLoaded = false,
      refreshAfterConnect = false,
      initialTimer:ReturnType<typeof setTimeout>|undefined,
      stopSocket = () => {};
    const live = new Map<string, ChatMessage>();
    let reconciliation:Map<string,ChatMessage>|null=null;
    function denied() {
      if (!valid) return;
      valid = false;
      clearTimeout(initialTimer);
      revision++;
      historyRequestRef.current++;
      stopSocket();
      socketRef.current = null;
      setConnected(false);
      setHistoryCursor(null);
      setLoadingOlder(false);
      setLoadedChatId(null);
      setMessages([]);
      setReplyTo(null);
      setForwardId(null);
      writeDraft(selected, "");
      setThreads((old) => old.filter((t) => t.id !== selected));
      setSelected(null);
      void loadThreads();
    }
    async function refresh() {
      if(!valid)return;
      if(syncing){refreshAfterConnect=true;return;}
      const run = ++revision;
      syncing = true;
      live.clear();
      const initial=!historyLoaded;
      if(initial){
        historyRequestRef.current++;
        setLoadingOlder(false);
        setHistoryCursor(null);
        scrollRestoreRef.current = null;
      }
      try {
        const page = await api.chatMessagePage(selected!);
        if (!valid || run !== revision) return;
        if(initial)setHistoryCursor(page.next_cursor);
        setInitialHistoryError(false);
        setLoadedChatId(selected);
        const incoming=mergeFreshHistory(page.items,live);
        setMessages(old=>initial?incoming:mergeFreshHistory(old,new Map(incoming.map(row=>[row.id,row]))));
        historyLoaded=true;
        setPinVersion((v) => v + 1);
      } catch (e) {
        if (!valid || run !== revision) return;
        if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
          denied();
          return;
        }
        if(initial)setInitialHistoryError(true);
        setError(e instanceof Error ? e.message : "Could not load messages");
      } finally {
        if (valid && run === revision) {
          syncing = false;
          live.clear();
          if(refreshAfterConnect){refreshAfterConnect=false;void refresh();}
        }
      }
    }
    stopSocket = connectConversationSocket(`/ws/chats/${selected}/`, {
      onAttempt: () => {
        clearTimeout(initialTimer);
        // Usually the socket connects first. If slow/unavailable, fetch history
        // independently without discarding the first successful response.
        initialTimer=setTimeout(()=>{if(!historyLoaded)void refresh();},150);
      },
      onOpen: (socket) => {
        if (valid) {
          clearTimeout(initialTimer);
          socketRef.current = socket;
          setConnected(true);
          void refresh();
          void loadThreads(true);
        }
      },
      onDisconnected: () => {
        if (valid) {
          socketRef.current = null;
          setConnected(false);
          setTypingUsers({});
        }
      },
      onDenied: denied,
      onMessage: (event) => {
        try {
          const payload = JSON.parse(event.data) as {
            type: string;
            message: ChatMessage;
            user_id?: string;
            full_name?: string;
            active?: boolean;
            last_read_at?: string;
          };
          if (!valid) return;
          if (
            syncing &&
            payload.message &&
            ["message", "message.updated", "message.deleted"].includes(
              payload.type,
            )
          )
            live.set(payload.message.id, payload.message);
          if(reconciliation&&payload.message&&['message','message.updated','message.deleted'].includes(payload.type))reconciliation.set(payload.message.id,payload.message);
          if (
            payload.type === "typing" &&
            payload.user_id &&
            payload.full_name
          ) {
            const id = payload.user_id;
            const oldTimer = typingTimersRef.current.get(id);
            if (oldTimer) clearTimeout(oldTimer);
            if (payload.active) {
              setTypingUsers((old) => ({ ...old, [id]: payload.full_name! }));
              typingTimersRef.current.set(
                id,
                setTimeout(() => {
                  setTypingUsers((old) => {
                    const next = { ...old };
                    delete next[id];
                    return next;
                  });
                  typingTimersRef.current.delete(id);
                }, 3000),
              );
            } else {
              setTypingUsers((old) => {
                const next = { ...old };
                delete next[id];
                return next;
              });
              typingTimersRef.current.delete(id);
            }
          } else if (
            payload.type === "read_receipt" &&
            payload.user_id &&
            payload.last_read_at
          ) {
            const id = payload.user_id,
              readAt = payload.last_read_at;
            setThreads((old) =>
              old.map((t) =>
                t.id === selected
                  ? {
                      ...t,
                      participants: t.participants.map((p) =>
                        p.user.id === id ? { ...p, last_read_at: readAt } : p,
                      ),
                    }
                  : t,
              ),
            );
          } else if (payload.type === "message" && payload.message) {
            setMessages((current) =>
              current.some((row) => row.id === payload.message.id)
                ? current
                : [...current, payload.message].sort(messageOrder),
            );
            void loadThreads();
          } else if (
            (payload.type === "message.updated" ||
              payload.type === "message.deleted") &&
            payload.message
          ) {
            setMessages((current) =>
              current.map((row) =>
                row.id === payload.message.id ? payload.message : row,
              ),
            );
            setPinVersion((value) => value + 1);
          } else if (payload.type === "participants_changed") {
            void loadThreads();
          }
        } catch {
          /* Ignore unexpected socket events. */
        }
      },
    });
    const stopReconciliation=subscribeWorkspaceRefresh(async()=>{
      if(!valid||syncing)return;
      if(!historyLoaded){void refresh();return;}
      const run=revision,events=new Map<string,ChatMessage>();
      reconciliation=events;
      try{
        const page=await api.chatMessagePage(selected!);
        if(!valid||revision!==run)return;
        setMessages(old=>mergeFreshHistory(mergeFreshHistory(old,new Map(page.items.map(row=>[row.id,row]))),events));
        setLoadedChatId(selected);
      }catch(e){if(valid&&revision===run&&e instanceof ApiError&&[401,403,404].includes(e.status))denied();}
      finally{if(reconciliation===events)reconciliation=null;}
    },10000);
    if (!navigator.onLine) void refresh();
    return () => {
      clearTimeout(initialTimer);
      stopReconciliation();
      valid = false;
      revision++;
      historyRequestRef.current++;
      socketRef.current = null;
      if (stopTypingRef.current) clearTimeout(stopTypingRef.current);
      typingTimersRef.current.forEach((timer) => clearTimeout(timer));
      typingTimersRef.current.clear();
      stopSocket();
    };
  }, [selected, workspaceId, loadThreads, writeDraft]);

  const latest = messages[messages.length - 1];
  const latestId = latest?.id;
  // Position the selected history synchronously, before its first visible paint.
  // Never scroll the page or composer, and preserve a user's position when
  // reading older messages.
  const historyReady=Boolean(selected&&loadedChatId===selected);
  const historyKey=JSON.stringify([workspaceId,selected]);
  useLayoutEffect(() => {
    if (!selected || !surfaceVisible || section !== "chats") {
      lastAutoScrollChatRef.current = null;
      shouldStickToBottomRef.current = true;
      return;
    }
    if (!historyReady) {
      lastAutoScrollChatRef.current = null;
      shouldStickToBottomRef.current = true;
      return;
    }
    const history=historyRef.current;
    if(!history)return;
    const chatChanged=lastAutoScrollChatRef.current!==historyKey;
    if(chatChanged){
      lastAutoScrollChatRef.current=historyKey;
      shouldStickToBottomRef.current=true;
    }
    if(!scrollRestoreRef.current&&shouldStickToBottomRef.current){
      history.scrollTop=history.scrollHeight;
    }
  }, [selected,historyReady,historyKey,timeline,section,surfaceVisible]);

  // Keep the last message above the fixed composer when its height changes
  // (multiline drafts, reply previews, keyboard, or delayed media dimensions).
  useLayoutEffect(()=>{
    const history=historyRef.current;
    if(!history||!historyReady||!surfaceVisible||section!=="chats"||typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(()=>{
      if(historyRef.current===history&&shouldStickToBottomRef.current&&!scrollRestoreRef.current){
        history.scrollTop=history.scrollHeight;
      }
    });
    observer.observe(history);
    for(const child of Array.from(history.children))observer.observe(child);
    return()=>observer.disconnect();
  },[historyKey,historyReady,section,surfaceVisible,timeline]);
  useLayoutEffect(() => {
    const old = scrollRestoreRef.current;
    if (old && historyRef.current) {
      historyRef.current.scrollTop =
        old.top + historyRef.current.scrollHeight - old.height;
      scrollRestoreRef.current = null;
    }
  }, [messages, loadingOlder]);
  useEffect(() => {
    if (
      !surfaceVisible ||
      section !== "chats" ||
      !selected ||
      loadedChatId !== selected ||
      !latestId ||
      document.visibilityState !== "visible"
    )
      return;
    const key = `${selected}:${latestId}`;
    if (lastMarkedRef.current === key) return;
    lastMarkedRef.current = key;
    void markViewed(selected, latestId);
  }, [section, selected, loadedChatId, latestId, markViewed, surfaceVisible]);

  useEffect(() => {
    const handleVisibility = () => {
      if (
        surfaceVisible &&
        section === "chats" &&
        document.visibilityState === "visible" &&
        selected &&
        latestId &&
        loadedChatId === selected
      )
        void markViewed(selected, latestId);
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [section, selected, latestId, loadedChatId, markViewed, surfaceVisible]);

  function emitTyping(active: boolean) {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    if (active && now - lastTypingAtRef.current < 1500) return;
    lastTypingAtRef.current = now;
    socket.send(JSON.stringify({ type: "typing", active }));
  }
  function changeDraft(value: string) {
    setDraft(value);
    if (stopTypingRef.current) clearTimeout(stopTypingRef.current);
    if (!value.trim()) {
      emitTyping(false);
      return;
    }
    emitTyping(true);
    stopTypingRef.current = setTimeout(() => emitTyping(false), 2200);
  }

  const active = threads.find((thread) => thread.id === selected);
  const [createFor,setCreateFor]=useState<string|null>(null);
  useEffect(()=>{setCreateFor(null);},[selected,workspaceId,surfaceVisible]);
  function applyCardMessage(updated:ChatMessage){
    setMessages(rows=>rows.some(row=>row.id===updated.id)?rows.map(row=>{
      if(row.id!==updated.id||row.deleted_at)return row;
      const oldRevision=row.card&&'revision' in row.card?row.card.revision:0;
      const newRevision=updated.card&&'revision' in updated.card?updated.card.revision:0;
      return oldRevision>newRevision?row:updated;
    }):[...rows,updated].sort(messageOrder));
  }
  const compactPersonalChat = floating && active?.kind === "direct";
  useAndroidBack(20,()=>{
    if(!surfaceVisible)return false;
    if(managingGroup){if(!working)setManagingGroup(false);return true;}
    if(details){setDetails(null);return true;}
    if(selected){setSelected(null);return true;}
    if(searchOpen){setSearchOpen(false);setFilter('');return true;}
    if(showArchived){setShowArchived(false);return true;}
    return false;
  });
  const departmentTargetGroup = threads.find(
    (thread) =>
      thread.id === departmentTargetGroupId && thread.kind === "group",
  );
  function linkifyMessage(body: string) {
    return body.split(/(https?:\/\/[^\s]+)/gi).map((part, index) => {
      if (!/^https?:\/\//i.test(part)) return part;
      try {
        const url = new URL(part);
        if (!['http:', 'https:'].includes(url.protocol)) return part;
        return <a key={index} href={url.href} target="_blank" rel="noopener noreferrer">{part}</a>;
      } catch {
        return part;
      }
    });
  }
  function dayLabel(value: string) {
    const date = new Date(value),
      today = new Date(),
      yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    return date.toDateString() === today.toDateString()
      ? "Today"
      : date.toDateString() === yesterday.toDateString()
        ? "Yesterday"
        : date.toLocaleDateString([], {
            day: "numeric",
            month: "long",
            year: "numeric",
          });
  }
  const peerId = (
    active?.participants.find((p) => p.user.id !== currentUser.id) ||
    active?.participants.find((p) => p.user.id === currentUser.id)
  )?.user.id;
  const onlineCount =
    active?.participants.filter((p) => presence[p.user.id]?.online).length || 0;
  const isDepartmentHead = Boolean(directory?.members.some(member =>
    member.user.id === currentUser.id && directory?.departments.some(department => department.head_member_id === member.id)
  ));
  const ownDepartmentId = directory?.departments.find(department =>
    directory?.members.some(member => member.user.id === currentUser.id && member.id === department.head_member_id)
  )?.id;
  const departmentGroupThreads = threads.filter(thread =>
    thread.kind === "group" && !thread.archived_at &&
    (!isDepartmentHead || (!!ownDepartmentId && thread.department_id === ownDepartmentId))
  );
  const colleagues = (directory?.members || members).filter(
    (member) =>
      member.user.id !== currentUser.id &&
      (!member.suspended_until ||
        new Date(member.suspended_until).getTime() <= Date.now()),
  );
  const groupCandidates = colleagues.filter(
    (m) => !active?.participants.some((p) => p.user.id === m.user.id),
  );
  const groupColleagues = isDepartmentHead ? colleagues.filter(member => member.role === 'member') : colleagues;
  const assignedDepartmentMembers = new Set<string>();
  const departmentGroups = (directory?.departments || []).map((department) => {
    const memberIds = new Set(
      (directory?.teams || [])
        .filter((team) => team.department_id === department.id)
        .flatMap((team) => team.members.map((member) => member.user.id)),
    );
    const people = groupColleagues.filter(
      (member) =>
        (member.department_id === department.id ||
          memberIds.has(member.user.id)) &&
        !assignedDepartmentMembers.has(member.user.id),
    );
    people.forEach((member) => assignedDepartmentMembers.add(member.user.id));
    return { id: department.id, name: department.name, people };
  });
  const unassignedColleagues = groupColleagues.filter(
    (member) => !assignedDepartmentMembers.has(member.user.id),
  );
  const matchesGroupSearch = (member: (typeof colleagues)[number]) =>
    [
      member.user.full_name,
      member.user.email,
      member.job_title,
      member.user.job_title,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(groupSearch.trim().toLowerCase());
  const filteredGroupDepartments = departmentGroups
    .map((department) => ({
      ...department,
      people: department.name
        .toLowerCase()
        .includes(groupSearch.trim().toLowerCase())
        ? department.people
        : department.people.filter(matchesGroupSearch),
    }))
    .filter((department) => department.people.length > 0);
  const filteredUnassigned = unassignedColleagues.filter(matchesGroupSearch);
  const visibleGroupPeople = [
    ...filteredGroupDepartments.flatMap((department) => department.people),
    ...filteredUnassigned,
  ];
  const allVisibleGroupSelected =
    visibleGroupPeople.length > 0 &&
    visibleGroupPeople.every((member) =>
      groupEmails.includes(member.user.email),
    );
  const groupNameError =
    groupNameTouched && groupTitle.trim().length < 2
      ? "Enter a group name with at least 2 characters."
      : "";
  const departmentMemberByEmail = new Map(
    departmentGroups.flatMap((department) =>
      department.people.map((member) => [member.user.email, member] as const),
    ),
  );
  const renderGroupMember = (m: (typeof colleagues)[number]) => (
    <label
      key={m.id}
      className={
        "group-person-row" +
        (groupEmails.includes(m.user.email) ? " selected" : "")
      }
    >
      <input
        type="checkbox"
        aria-label={m.user.full_name + " (" + m.user.email + ")"}
        checked={groupEmails.includes(m.user.email)}
        onChange={(e) =>
          setGroupEmails((old) =>
            e.target.checked
              ? [...old, m.user.email]
              : old.filter((email) => email !== m.user.email),
          )
        }
      />
      <span className="group-person-avatar" aria-hidden="true">
        <ChatAvatar person={m.user}/>
      </span>
      <span className="group-person-details">
        <strong>
          {m.user.full_name}<HodTitle person={m.user}/>{!m.user.hod_department&&<span className="employee-role-inline">{employeeRole(m.user)}</span>}
          {(m.job_title || m.user.job_title) && (
            <small className="employee-designation-inline">
              {" "}
              · {m.job_title || m.user.job_title}
            </small>
          )}
        </strong>
        <small>{m.user.email}</small>
      </span>
    </label>
  );
  const visibleThreads = threads
    .filter(
      (thread) =>
        Boolean(thread.archived_at) === showArchived &&
        (threadKind === "all" || thread.kind === threadKind) &&
        (titleFor(thread, currentUser.id).toLowerCase().includes(filter.trim().toLowerCase()) ||
          (thread.kind === "direct" && Boolean(contactFor(thread,currentUser.id)?.email.toLowerCase().includes(filter.trim().toLowerCase())))),
    )
    .sort(
      (a, b) => Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned)),
    );

  const visibleContactIds = new Set(visibleThreads.filter(thread => thread.kind === "direct").map(thread => contactFor(thread, currentUser.id)?.id));
  const matchingEmployees = peopleSearch.people.filter(person => person.id !== currentUser.id && !visibleContactIds.has(person.id));

  function toggleDepartmentGroupMember(email: string) {
    setDepartmentGroupMembers((current) =>
      current.includes(email)
        ? current.filter((value) => value !== email)
        : [...current, email],
    );
  }
  function startNewDepartmentGroup() {
    setDepartmentTargetGroupId(null);
    setDepartmentGroupTitle("");
    setDepartmentDropActive(false);
  }

  async function createScopedGroup(title:string, emails:string[], groupAdminId?:string):Promise<{id:string}> {
    if (!isDepartmentHead) return api.startGroupChat(title, emails, groupAdminId);
    const ids = emails.map(email => directory?.members.find(member =>
      member.user.email.toLowerCase() === email.toLowerCase() && member.role === "member"
    )?.user.id);
    if (ids.some(id => !id)) throw new Error("Choose active employees from your department.");
    return hodApi.createGroup({title, member_ids:ids as string[]});
  }

  async function createDepartmentGroup(emails = departmentGroupMembers) {
    if (emails.length < 1 || working) return;
    const draggedMember = departmentMemberByEmail.get(emails[0]);
    const generatedTitle =
      `${draggedMember?.user.full_name || "Department"} Group`.slice(0, 100);
    const title = departmentGroupTitle.trim() || generatedTitle;
    const currentMembership = members.find(
      (member) => member.user.id === currentUser.id,
    );
    const assignedGroupAdminId =
      currentMembership?.role === "admin" ? draggedMember?.user.id : undefined;
    setWorking(true);
    setError("");
    try {
      const thread = await createScopedGroup(
        title,
        emails,
        assignedGroupAdminId,
      );
      setDepartmentGroupTitle("");
      setDepartmentGroupMembers([]);
      setDepartmentTargetGroupId(thread.id);
      setThreadKind("department");
      setShowArchived(false);
      setFilter("");
      await loadThreads();
      setSelected(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create group chat");
    } finally {
      setWorking(false);
    }
  }
  async function addEmployeesToDepartmentGroup(emails: string[]) {
    const target = departmentTargetGroup;
    if (!target || !target.can_manage_group || !emails.length || working)
      return;
    const alreadyInGroup = new Set(
      target.participants.map((participant) =>
        participant.user.email.toLowerCase(),
      ),
    );
    const additions = emails.filter(
      (email) => !alreadyInGroup.has(email.toLowerCase()),
    );
    if (!additions.length) {
      setNotice("This employee is already in the group.");
      setDepartmentDropActive(false);
      return;
    }
    setWorking(true);
    setError("");
    try {
      for (const email of additions)
        await api.addGroupParticipant(target.id, email);
      setDepartmentGroupMembers([]);
      setDepartmentDropActive(false);
      setNotice(
        `${additions.length} employee${additions.length === 1 ? "" : "s"} added to ${target.title}.`,
      );
      await loadThreads();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not add employee to group",
      );
      await loadThreads();
    } finally {
      setWorking(false);
    }
  }

  async function loadOlder() {
    if (
      !selected ||
      !historyCursor ||
      loadingOlder ||
      loadedChatId !== selected
    )
      return;
    const chatId = selected,
      orgId = workspaceId;
    const token = ++historyRequestRef.current;
    const isCurrent = () =>
      token === historyRequestRef.current &&
      scopeRef.current.selected === chatId &&
      scopeRef.current.workspaceId === orgId;
    setLoadingOlder(true);
    setError("");
    try {
      const page = await api.chatMessagePage(chatId, historyCursor);
      if (!isCurrent()) return;
      if (historyRef.current)
        scrollRestoreRef.current = {
          height: historyRef.current.scrollHeight,
          top: historyRef.current.scrollTop,
        };
      setMessages((current) =>
        [
          ...new Map(
            [...page.items, ...current].map((item) => [item.id, item]),
          ).values(),
        ].sort(messageOrder),
      );
      setHistoryCursor(page.next_cursor);
    } catch (e) {
      if (isCurrent())
        setError(
          e instanceof Error ? e.message : "Could not load older messages",
        );
    } finally {
      if (isCurrent()) setLoadingOlder(false);
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (working) return;
    setGroupNameTouched(true);
    setCreateError("");
    if (
      mode === "group" &&
      (groupTitle.trim().length < 2 || groupEmails.length < 2)
    )
      return;
    setWorking(true);
    try {
      const thread =
        mode === "direct"
          ? await api.startDirectChat(directEmail)
          : await createScopedGroup(groupTitle.trim(), groupEmails);
      setMode(null);
      setDirectEmail("");
      setGroupTitle("");
      setGroupEmails([]);
      await loadThreads();
      setShowArchived(false);
      setThreadKind("all");
      setFilter("");
      setSelected(thread.id);
    } catch (e) {
      setCreateError(
        e instanceof Error ? e.message : "Could not create conversation",
      );
    } finally {
      setWorking(false);
    }
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!selected || !draft.trim() || working) return;
    const originalDraft = draft;
    const body = draft.trim();
    const chatId = selected,
      orgId = workspaceId,
      original = replyTarget?.id;
    setReplyTo(null);
    emitTyping(false);
    if (stopTypingRef.current) clearTimeout(stopTypingRef.current);
    setError("");
    setWorking(true);
    try {
      const sent = await api.sendChatMessage(chatId, body, original);
      writeDraft(chatId, (current) => (current === originalDraft ? "" : current));
      if (
        scopeRef.current.selected !== chatId ||
        scopeRef.current.workspaceId !== orgId
      )
        return;
      setMessages((current) =>
        current.some((row) => row.id === sent.id)
          ? current
          : [...current, sent].sort(messageOrder),
      );
      void loadThreads(true);
    } catch (e) {
      if (scopeRef.current.workspaceId === orgId) {
        writeDraft(chatId, (current) => current || originalDraft);
        if (scopeRef.current.selected === chatId) {
          setError(e instanceof Error ? e.message : "Could not send message");
          if (original)
            setReplyTo((current) => current || { chatId, messageId: original });
        }
      }
    } finally {
      setWorking(false);
    }
  }

  async function sendAttachment(file: File) {
    if (!selected || working)
      throw new Error("Wait for the current action to finish.");
    const chatId = selected,
      orgId = workspaceId,
      originalDraft = draft,
      replyId = replyTarget?.id;
    setWorking(true);
    emitTyping(false);
    try {
      const result = await api.uploadChatAttachment(
        chatId,
        file,
        draft.trim(),
        replyId,
      );
      if (scopeRef.current.workspaceId !== orgId) return;
      writeDraft(chatId, (value) => (value === originalDraft ? "" : value));
      if (scopeRef.current.selected === chatId) {
        setReplyTo(null);
        setMessages((rows) =>
          rows.some((row) => row.id === result.message.id)
            ? rows
            : [...rows, result.message].sort(messageOrder),
        );
      }
      void loadThreads(true);
    } finally {
      setWorking(false);
    }
  }

  async function editMessage(e: FormEvent, messageId: string) {
    e.preventDefault();
    if (!selected || !editDraft.trim() || working) return;
    setWorking(true);
    setError("");
    try {
      const updated = await api.editChatMessage(selected, messageId, editDraft);
      setMessages((current) =>
        current.map((row) => (row.id === updated.id ? updated : row)),
      );
      setPinVersion((value) => value + 1);
      setEditingId(null);
      setEditDraft("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not edit message");
    } finally {
      setWorking(false);
    }
  }

  function requestDeleteMessage(message: ChatMessage) {
    if (!selected || working || message.deleted_at || message.sender.id !== currentUser.id) return;
    setDeleteTarget({chatId:selected,workspaceId,messageId:message.id});
  }

  async function confirmDeleteMessage(target:NonNullable<typeof deleteTarget>) {
    if(working || selected!==target.chatId || workspaceId!==target.workspaceId || section!=='chats')
      throw new Error("This conversation has changed. Close this dialog and try again.");
    const message=messages.find(row=>row.id===target.messageId);
    if(!message || message.sender.id!==currentUser.id)
      throw new Error("This message is no longer available.");
    if(message.deleted_at)return;
    setWorking(true);
    setError("");
    try {
      await api.deleteChatMessage(target.chatId, target.messageId);
      if (
        scopeRef.current.selected === target.chatId &&
        scopeRef.current.workspaceId === target.workspaceId
      ) {
        setMessages((current) =>
          current.map((row) =>
            row.id === target.messageId && !row.deleted_at
              ? {...row,body:"",pinned_at:null,deleted_at:new Date().toISOString(),reactions:[]}
              : row,
          ),
        );
        setPinVersion((value) => value + 1);
        if (editingId === target.messageId) setEditingId(null);
      }
    } finally {
      setWorking(false);
    }
  }

  function openGroupManagement() {
    if (!active || active.kind !== "group" || !active.can_manage_group || working) return;
    setAddEmail("");
    setGroupAddError("");
    setManagingGroup(true);
  }

  async function addParticipant(e: FormEvent) {
    e.preventDefault();
    if (!selected || !active || active.kind !== "group" || !active.can_manage_group || working || !groupCandidates.some(m => m.user.email === addEmail)) return;
    const chatId = selected, org = workspaceId;
    setWorking(true);
    setGroupAddError("");
    try {
      await api.addGroupParticipant(chatId, addEmail);
      if (scopeRef.current.selected === chatId && scopeRef.current.workspaceId === org) {
        setAddEmail("");
        setNotice("Member added to group successfully.");
      }
      if (scopeRef.current.workspaceId === org) await loadThreads();
    } catch (e) {
      if (scopeRef.current.selected === chatId && scopeRef.current.workspaceId === org)
        setGroupAddError(e instanceof Error ? e.message : "Could not add member");
    } finally {
      setWorking(false);
    }
  }

  async function removeParticipant(user: Person) {
    if (
      !selected ||
      working ||
      !window.confirm(`Remove ${user.full_name} from this group chat?`)
    )
      return;
    setWorking(true);
    setError("");
    try {
      await api.removeGroupParticipant(selected, user.id);
      await loadThreads();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove teammate");
    } finally {
      setWorking(false);
    }
  }

  async function pinMessage(message: ChatMessage) {
    if (!selected || working || message.deleted_at) return;
    const chatId = selected,
      orgId = workspaceId;
    setWorking(true);
    setError("");
    try {
      const updated = await api.pinChatMessage(
        chatId,
        message.id,
        !message.pinned_at,
      );
      if (
        scopeRef.current.selected === chatId &&
        scopeRef.current.workspaceId === orgId
      ) {
        setMessages((old) =>
          old.map((row) => (row.id === updated.id ? updated : row)),
        );
        setPinVersion((value) => value + 1);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change pin");
    } finally {
      setWorking(false);
    }
  }

  async function changeChatPreference(key: "is_muted" | "is_pinned") {
    if (!active || working) return;
    setWorking(true);
    setError("");
    try {
      const result = await api.chatPreferences(active.id, {
        [key]: !active[key],
      });
      setThreads((old) =>
        old.map((row) => (row.id === active.id ? { ...row, ...result } : row)),
      );
      onReadRef.current?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update settings");
    } finally {
      setWorking(false);
    }
  }

  async function archiveActiveChat() {
    if (!active || working) return;
    const archived = !active.archived_at;
    setWorking(true);
    setError("");
    try {
      const result = await api.archiveChat(active.id, archived);
      setThreads((old) =>
        old.map((row) =>
          row.id === active.id
            ? { ...row, archived_at: result.archived_at }
            : row,
        ),
      );
      setShowArchived(archived);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not change archive status",
      );
    } finally {
      setWorking(false);
    }
  }

  async function deleteDirectChatForMe() {
    if (
      !active ||
      active.kind !== "direct" ||
      working ||
      !window.confirm(
        "Delete this chat from your list? An authorized administrator may retain a read-only audit copy.",
      )
    )
      return;
    const id = active.id;
    const org = workspaceId;
    setWorking(true);
    setError("");
    try {
      await api.deleteDirectChatForMe(id);
      if (scopeRef.current.workspaceId !== org) return;
      setNotice("Chat deleted successfully.");
      setThreads((rows) => rows.filter((row) => row.id !== id));
      setMessages([]);
      setSelected(null);
      writeDraft(id, "");
      await loadThreads();
      onReadRef.current?.();
    } catch (e) {
      if (scopeRef.current.workspaceId === org)
        setError(e instanceof Error ? e.message : "Could not delete chat");
    } finally {
      setWorking(false);
    }
  }

  async function renameGroup() {
    if (!selected || !active || working) return;
    const title = window.prompt("Group name", active.title)?.trim();
    if (!title || title === active.title) return;
    setWorking(true);
    setError("");
    try {
      await api.renameGroup(selected, title);
      await loadThreads();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not rename group");
    } finally {
      setWorking(false);
    }
  }

  async function transferOwnership(user: Person) {
    if (
      !selected ||
      working ||
      !window.confirm(`Transfer group ownership to ${user.full_name}?`)
    )
      return;
    setWorking(true);
    setError("");
    try {
      await api.transferGroupOwnership(selected, user.id);
      setManagingGroup(false);
      await loadThreads();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not transfer ownership");
    } finally {
      setWorking(false);
    }
  }

  async function leaveGroup() {
    if (
      !selected ||
      working ||
      !window.confirm(
        "Leave this group? You will lose access to its messages and attachments.",
      )
    )
      return;
    setWorking(true);
    setError("");
    try {
      await api.leaveGroup(selected);
      setThreads((old) => old.filter((thread) => thread.id !== selected));
      setMessages([]);
      setSelected(null);
      setManagingGroup(false);
      writeDraft(selected, "");
      await loadThreads();
      onReadRef.current?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not leave group");
    } finally {
      setWorking(false);
    }
  }

  async function openEmployeeChat(email: string) {
    if (working) return;
    setWorking(true);
    setError("");
    const org = workspaceId;
    try {
      const thread = await api.startDirectChat(email);
      if (scopeRef.current.workspaceId !== org) return;
      await loadThreads();
      setShowArchived(false);
      setThreadKind("all");
      setFilter("");
      setSelected(thread.id);
    } catch (e) {
      if (scopeRef.current.workspaceId === org)
        setError(
          e instanceof Error ? e.message : "Could not open employee chat",
        );
    } finally {
      setWorking(false);
    }
  }

  async function deleteGroup() {
    if (
      !active ||
      !active.can_delete ||
      working ||
      !window.confirm(
        `Delete project group "${active.title}" for all participants? Messages and attachments will be permanently removed.`,
      )
    )
      return;
    const id = active.id,
      org = workspaceId;
    setWorking(true);
    setError("");
    try {
      await api.deleteProjectGroup(id);
      if (scopeRef.current.workspaceId !== org) return;
      setNotice("Group deleted successfully.");
      setSelected(null);
      setMessages([]);
      setManagingGroup(false);
      writeDraft(id, "");
      setThreads((rows) => rows.filter((row) => row.id !== id));
      await loadThreads();
      onReadRef.current?.();
    } catch (e) {
      if (scopeRef.current.workspaceId === org)
        setError(e instanceof Error ? e.message : "Could not delete group");
    } finally {
      setWorking(false);
    }
  }

  const floatingConversationActions = floating && active && section === "chats" ? (
    <div className="chat-toolbar-actions">
                                {callsEnabled &&
                                  !(
                                    active.kind === "direct" && peerId === currentUser.id
                                  ) && (
                                    <ChatCallControls
                                      key={"calls:" + selected}
                                      chat={active}
                                      userId={currentUser.id}
                                      onActivity={onRead}
                                    />
                                  )}
                                {!compactPersonalChat && <button
                                  type="button"
                                  className="conversation-icon-button chat-search-button"
                                  aria-label="Search in conversation"
                                  title="Search in conversation"
                                  onClick={() => setDetails("search")}
                                >
                                  <Search size={17} />
                                </button>}
                                {active.kind === "group" && active.can_manage_group && (
                                  <button
                                    type="button"
                                    className="conversation-icon-button chat-manage-button"
                                    aria-label="Manage group"
                                    title="Manage group / Add members"
                                    disabled={working}
                                    onClick={openGroupManagement}
                                  >
                                    <Users size={17} />
                                  </button>
                                )}
                                {!compactPersonalChat && <PinnedMessages
                                  key={"chat-pins:" + selected}
                                  kind="chat"
                                  id={selected!}
                                  compact
                                  version={pinVersion}
                                  onUnpin={(updated) => {
                                    if ("reactions" in updated) {
                                      setMessages((old) =>
                                        old.map((row) =>
                                          row.id === updated.id
                                            ? (updated as ChatMessage)
                                            : row,
                                        ),
                                      );
                                      setPinVersion((value) => value + 1);
                                    }
                                  }}
                                />}
                                <ChatOptionsMenu
                                  key={selected}
                                  busy={working}
                                  items={[
                                    {
                                      label:
                                        active.kind === "group"
                                          ? "Group info"
                                          : "Contact info",
                                      icon: Info,
                                      onSelect: () => setDetails("info"),
                                    },
                                    ...(active.kind === "group" && active.can_manage_group
                                      ? [{ label: "Add members", icon: Users, onSelect: openGroupManagement }]
                                      : []),
                                    {
                                      label: "Search in conversation",
                                      icon: Search,
                                      onSelect: () => setDetails("search"),
                                    },
                                    ...(compactPersonalChat ? [{
                                      label: "Pinned messages",
                                      icon: Pin,
                                      onSelect: () => setDetails("pins"),
                                    }] : []),
                                    {
                                      label: "Shared media and files",
                                      icon: FileText,
                                      onSelect: () => setDetails("media"),
                                    },
                                    {
                                      label: active.is_pinned ? "Unpin chat" : "Pin chat",
                                      icon: active.is_pinned ? PinOff : Pin,
                                      onSelect: () =>
                                        void changeChatPreference("is_pinned"),
                                    },
                                    {
                                      label: active.is_muted ? "Unmute" : "Mute",
                                      icon: active.is_muted ? Bell : BellOff,
                                      onSelect: () => void changeChatPreference("is_muted"),
                                    },
                                    {
                                      label: active.archived_at
                                        ? "Restore chat"
                                        : "Archive chat",
                                      icon: active.archived_at ? ArchiveRestore : Archive,
                                      onSelect: () => void archiveActiveChat(),
                                    },
                                    ...(active.kind === "direct"
                                      ? [
                                          {
                                            label: "Delete chat",
                                            icon: Trash2,
                                            danger: true,
                                            onSelect: () => void deleteDirectChatForMe(),
                                          },
                                        ]
                                      : []),
                                    ...(active.kind === "group" && !active.can_manage_group
                                      ? [
                                          {
                                            label: "Leave group",
                                            icon: LogOut,
                                            onSelect: () => void leaveGroup(),
                                          },
                                        ]
                                      : []),
                                    ...(active.kind === "group" && active.can_delete
                                      ? [
                                          {
                                            label: "Delete group",
                                            icon: Trash2,
                                            danger: true,
                                            onSelect: () => void deleteGroup(),
                                          },
                                        ]
                                      : []),
                                  ]}
                                />
    </div>
  ) : null;

  return (
    <section
      hidden={!surfaceVisible}
      className={`private-chat-page simple-chats${floating ? " is-floating" : ""}${active ? " has-chat" : ""}${compactPersonalChat ? " compact-personal-chat" : ""}${!active && threadKind === "department" && !showArchived && directory?.can_create_groups ? " department-group-mode" : ""}`}
    >
      {floating && <header className="workspace-chat-float-header"><span><MessageCircle size={18}/> Chats &amp; Groups</span><div><button type="button" title="Expand to full chat" aria-label="Expand to full chat" onClick={onExpand}><Maximize2 size={16}/></button><button type="button" title="Minimize chat" aria-label="Minimize chat" onClick={onMinimize}><Minus size={18}/></button></div></header>}
      {notice && (
        <div className="pa-success-toast" role="status" aria-live="polite">
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Dismiss confirmation"
            onClick={() => setNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {deleteTarget && deleteTarget.chatId===selected && deleteTarget.workspaceId===workspaceId && section==='chats' && <DeleteMessageConfirmation key={deleteTarget.chatId+':'+deleteTarget.messageId} onClose={()=>setDeleteTarget(current=>current===deleteTarget?null:current)} onConfirm={()=>confirmDeleteMessage(deleteTarget)}/>}
      {selected && forwardTarget && (
        <ForwardMessageDialog
          key={selected + forwardTarget.id}
          kind="chat"
          sourceId={selected}
          message={forwardTarget}
          onClose={() => setForwardId(null)}
          onSent={(result) => {
            if (
              result.kind === "chat" &&
              result.destination_id === selected &&
              "reactions" in result.message
            ) {
              const sent = result.message;
              setMessages((old) =>
                old.some((row) => row.id === sent.id)
                  ? old
                  : [...old, sent].sort(messageOrder),
              );
            }
            void loadThreads();
          }}
        />
      )}
      <div className="chat-section-toolbar">
      <div
        className="org-chat-section-switch"
        role="group"
        aria-label="Chats and groups sections"
      >
        <button
          className="outline-button"
          type="button"
          aria-pressed={section === "chats"}
          onClick={() => setSection("chats")}
        >
          <MessageCircle size={16} />
          Chats &amp; Groups
        </button>
        <button
          className="outline-button"
          type="button"
          aria-pressed={section === "tasks"}
          onClick={() => setSection("tasks")}
        >
          <CheckSquare size={16} />
          Tasks
        </button>
      </div>
      {section === "chats" && (
          <div className="org-chat-heading-actions">
            {!floating && onMinimize && <button className="outline-button" type="button" title="Minimize chat" aria-label="Minimize chat" onClick={onMinimize}><Minus size={17}/></button>}
            {!compactPersonalChat && directory?.can_create_groups && (
              <button
                className="outline-button"
                type="button"
                aria-label="New group"
                title="New group"
                onClick={() => setMode("group")}
              >
                <Users size={17} aria-hidden="true" />
              </button>
            )}
            {!compactPersonalChat && floatingConversationActions}
          {!compactPersonalChat && <button
              className="primary-button"
              type="button"
              aria-label="New chat"
              title="New chat"
              onClick={() => setMode("direct")}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a9 9 0 0 1-9 9 9.5 9.5 0 0 1-4-.9L3 21l1.5-4.5A9 9 0 1 1 21 11.5Z"/><path d="M12 8v7m-3.5-3.5h7"/></svg>
            </button>}
          </div>
      )}
      </div>
      {error && (
        <div className="chat-alert" role="alert">
          {error}
          <button
            type="button"
            onClick={() => setError("")}
            aria-label="Dismiss error"
          >
            <X size={16} />
          </button>
        </div>
      )}
      {section === "tasks" ? (
        <div className="org-chat-tasks">
          <TasksPanel
            key={workspaceId || "none"}
            workspaceId={workspaceId}
            currentUserId={currentUser.id}
          />
        </div>
      ) : (
        <div className="private-chat-layout">
          <aside className="private-chat-list">
            <div className="chat-messages-pane">
              <div className="chat-list-controls">
                <div className="private-chat-list-heading">
                  <strong>
                    {showArchived ? "Archived conversations" : "Conversations"}
                  </strong>
                  {threadKind !== "department" && (
                    <span
                      className="conversation-result-count"
                      aria-label={`${visibleThreads.length} conversations`}
                    >
                      {visibleThreads.length}
                    </span>
                  )}
                  <button
                    type="button"
                    className="icon-button chat-search-toggle"
                    aria-label={searchOpen ? "Close conversation search" : "Search conversations"}
                    title={searchOpen ? "Close search" : "Search conversations"}
                    aria-expanded={searchOpen}
                    aria-controls="conversation-search-field"
                    onClick={()=>searchOpen?closeConversationSearch():setSearchOpen(true)}
                  >
                    {searchOpen?<X size={16}/>:<Search size={16}/>}
                  </button>
                  <button
                    type="button"
                    className={"icon-button chat-refresh-toggle"+(manualRefreshing?" is-refreshing":"")+(refreshFeedback==="Refreshed"?" is-refreshed":"")}
                    aria-label="Refresh chats"
                    aria-busy={manualRefreshing}
                    title={manualRefreshing?"Refreshing conversations…":refreshFeedback||"Refresh chats"}
                    disabled={manualRefreshing||!workspaceId}
                    onClick={() => void refreshConversations()}
                  >
                    {refreshFeedback==="Refreshed"&&!manualRefreshing?<Check size={16} aria-hidden="true"/>:<RefreshCw size={16} aria-hidden="true"/>}
                  </button>
                </div>
                {(manualRefreshing||refreshFeedback)&&<div className={"chat-refresh-feedback"+(!manualRefreshing&&refreshFeedback!=="Refreshed"?" is-error":"")} role="status" aria-live="polite">{manualRefreshing?"Refreshing…":refreshFeedback}</div>}
                {searchOpen&&<div className="chat-search-field" id="conversation-search-field">
                  <Search size={16} aria-hidden="true" />
                  <input
                    ref={searchInputRef}
                    onKeyDown={e=>{if(e.key==="Escape")closeConversationSearch();}}
                    className="chat-filter"
                    aria-label="Search conversations"
                    placeholder="Search people or group names"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                  {filter && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Clear conversation search"
                      onClick={() => setFilter("")}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>}
                <div
                  className="org-chat-kind-filter"
                  role="group"
                  aria-label="Conversation type"
                >
                  {(
                    [
                      ["all", "All"],
                      ["direct", "Chats"],
                      ["group", "Groups"],
                      ["department", "Departments"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={threadKind === value}
                      onClick={() => {
                        if (value === "department") {
                          if (active?.kind === "group")
                            setDepartmentTargetGroupId(
                              active.can_manage_group ? active.id : null,
                            );
                          setSelected(null);
                        }
                        setThreadKind(value);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {!showArchived && (threadKind === "direct" || (threadKind === "group" && directory?.can_create_groups)) && (
                  <div className="chat-pinned-create">
                    <button
                      type="button"
                      className="chat-pinned-create-button"
                      aria-label={threadKind === "direct" ? "Start new chat" : "Create a new group"}
                      onClick={() => setMode(threadKind === "direct" ? "direct" : "group")}
                      disabled={working}
                    >
                      {threadKind === "direct" ? <MessageCircle size={17} aria-hidden="true" /> : <Users size={17} aria-hidden="true" />}
                      <span>{threadKind === "direct" ? "New chat" : "Create a group"}</span>
                      <Plus size={16} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
              <div className="chat-thread-scroll">
                {searchOpen && filter.trim() && !showArchived && <>
                  {matchingEmployees.length > 0 && <div className="department-browser-heading"><strong>Company employees</strong></div>}
                  {matchingEmployees.map(person => <button type="button" key={"person:"+person.id} className="chat-thread" disabled={working} onClick={()=>void openEmployeeChat(person.email)} aria-label={"Chat with "+person.full_name}>
                    <span className="chat-thread-avatar"><ChatAvatar person={person}/></span>
                    <span className="chat-thread-details"><strong>{person.full_name}<HodTitle person={person}/></strong><small>{[person.job_title,person.department].filter(Boolean).join(" · ") || "Employee"}</small></span>
                    <span className="chat-thread-indicators"><MessageCircle size={16}/></span>
                  </button>)}
                  {peopleSearch.loading && <div className="chat-list-empty" role="status">Searching company employees…</div>}
                  {peopleSearch.error && <div className="chat-list-empty" role="alert">{peopleSearch.error}</div>}
                </>}
                {threadKind === "department" && !showArchived ? (
                  <div className="department-browser">
                    {directoryLoading ? (
                      <div className="chat-list-empty" role="status">
                        Loading departments…
                      </div>
                    ) : departmentGroups.length === 0 ? (
                      <div className="chat-list-empty">
                        <Building2 size={22} />
                        <strong>No departments yet</strong>
                        <p>
                          Create departments and assign employees to see them
                          here.
                        </p>
                      </div>
                    ) : (
                      departmentGroups
                        .filter(
                          (department) =>
                            !filter ||
                            department.name
                              .toLowerCase()
                              .includes(filter.toLowerCase()) ||
                            department.people.some((person) =>
                              person.user.full_name
                                .toLowerCase()
                                .includes(filter.toLowerCase()),
                            ),
                        )
                        .map((department) => (
                          <section
                            className="department-browser-section"
                            key={department.id}
                          >
                            <div className="department-browser-heading">
                              <Building2 size={15} />
                              <strong>{department.name}</strong>
                              <span>{department.people.length}</span>
                            </div>
                            {department.people
                              .filter(
                                (person) =>
                                  !filter ||
                                  department.name
                                    .toLowerCase()
                                    .includes(filter.toLowerCase()) ||
                                  person.user.full_name
                                    .toLowerCase()
                                    .includes(filter.toLowerCase()),
                              )
                              .map((person) => (
                                <div
                                  className="department-browser-person-row"
                                  key={person.user.email}
                                >
                                  <button
                                    type="button"
                                    draggable
                                    aria-pressed={departmentGroupMembers.includes(
                                      person.user.email,
                                    )}
                                    className={
                                      "department-browser-person" +
                                      (departmentGroupMembers.includes(
                                        person.user.email,
                                      )
                                        ? " selected"
                                        : "")
                                    }
                                    onClick={() =>
                                      toggleDepartmentGroupMember(
                                        person.user.email,
                                      )
                                    }
                                    onDragStart={(event) => {
                                      event.dataTransfer.setData(
                                        "text/plain",
                                        person.user.email,
                                      );
                                      event.dataTransfer.effectAllowed = "copy";
                                    }}
                                    title="Drag into the group area or click to select"
                                  >
                                    <span className="department-browser-avatar">
                                      <ChatAvatar person={person.user}/>
                                    </span>
                                    <span className="department-browser-person-copy">
                                      <span className="department-browser-person-name">
                                        {person.user.full_name}<HodTitle person={person.user}/>{!person.user.hod_department&&<span className="employee-role-inline">{employeeRole(person.user)}</span>}
                                      </span>
                                      <small className="department-browser-person-position">
                                        {person.job_title ||
                                          person.user.job_title ||
                                          (person.role === "admin"
                                            ? "Admin"
                                            : "Designation not set")}
                                      </small>
                                    </span>
                                    <span
                                      className="department-browser-grip"
                                      aria-hidden="true"
                                    >
                                      {" "}
                                      ⠿
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    className="department-browser-chat-button"
                                    aria-label={
                                      "Open direct chat with " +
                                      person.user.full_name
                                    }
                                    title={
                                      "Open direct chat with " +
                                      person.user.full_name
                                    }
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void openEmployeeChat(person.user.email);
                                    }}
                                  >
                                    <MessageCircle size={15} />
                                  </button>
                                </div>
                              ))}
                            {department.people.length === 0 && (
                              <p className="group-department-empty">
                                No employees assigned to this department.
                              </p>
                            )}
                          </section>
                        ))
                    )}
                  </div>
                ) : (
                  <>
                    {visibleThreads.map((thread) => (
                      <button
                        type="button"
                        key={thread.id}
                        aria-current={
                          selected === thread.id ? "true" : undefined
                        }
                        className={`chat-thread ${selected === thread.id ? "selected" : ""}${thread.unread_count > 0 ? " has-unread" : ""}`}
                        onClick={() => setSelected(thread.id)}
                      >
                        <span
                          className={`chat-thread-avatar${thread.kind === "group" ? " is-group" : ""}`}
                        >
                          {thread.kind === "group" ? (
                            <Users size={18} />
                          ) : (
                            <ChatAvatar
                              person={contactFor(thread, currentUser.id)}
                            />
                          )}
                          {thread.kind === "direct" &&
                            presence[
                              contactFor(thread, currentUser.id)?.id || ""
                            ]?.online && (
                              <span
                                className="chat-online-dot"
                                aria-label="Online"
                              />
                            )}
                        </span>
                        <span className="chat-thread-details">
                          <strong>
                            {titleFor(thread, currentUser.id)}
                            {thread.kind === "direct" && <><HodTitle person={contactFor(thread, currentUser.id)}/>{!contactFor(thread,currentUser.id)?.hod_department&&<span className="employee-role-inline">{employeeRole(contactFor(thread,currentUser.id))}</span>}</>}
                            {thread.kind === "direct" &&
                              contactFor(thread, currentUser.id)?.job_title && (
                                <small className="employee-designation-inline">
                                  {" "}
                                  ·{" "}
                                  {
                                    contactFor(thread, currentUser.id)
                                      ?.job_title
                                  }
                                </small>
                              )}
                            {thread.kind === "direct" &&
                              !contactFor(thread, currentUser.id)?.hod_department &&
                              contactFor(thread, currentUser.id)?.department && (
                                <small className="employee-designation-inline">
                                  {" "}
                                  · {" "}
                                  {contactFor(thread, currentUser.id)?.department}
                                </small>
                              )}
                          </strong>
                          <small>
                            {thread.kind === "group"
                              ? `${thread.participants.length} members`
                              : presenceLabel(
                                  presence[
                                    contactFor(thread, currentUser.id)?.id || ""
                                  ],
                                )}
                          </small>
                        </span>
                        <span className="chat-thread-indicators">
                          {thread.is_pinned && (
                            <Pin size={13} aria-label="Pinned chat" />
                          )}
                          {thread.is_muted && (
                            <BellOff size={13} aria-label="Muted chat" />
                          )}
                          {thread.unread_count > 0 && (
                            <span
                              className="chat-unread-badge"
                              aria-label={`${thread.unread_count} unread messages`}
                            >
                              {thread.unread_count > 99
                                ? "99+"
                                : thread.unread_count}
                            </span>
                          )}
                        </span>
                      </button>
                    ))}
                    {threadsLoading && threads.length === 0 ? (
                      <div className="chat-list-empty" role="status">
                        Loading conversations…
                      </div>
                    ) : (
                      visibleThreads.length === 0 && matchingEmployees.length === 0 && !peopleSearch.loading && (
                        <div className="chat-list-empty">
                          <MessageCircle size={24} />
                          <strong>
                            {filter
                              ? "No matching conversations"
                              : showArchived
                                ? "No archived conversations"
                                : threadKind === "group"
                                  ? "No groups yet"
                                  : "No conversations yet"}
                          </strong>
                          <p>
                            {filter
                              ? "Try a different name or clear your search."
                              : showArchived
                                ? "Conversations you archive will appear here."
                                : threadKind === "group"
                                  ? "Project groups you join will appear here."
                                  : "Start a new chat or find a colleague in Departments."}
                          </p>
                        </div>
                      )
                    )}
                  </>
                )}
              </div>
              <button
                type="button"
                className="chat-archive-toggle"
                aria-pressed={showArchived}
                onClick={() => setShowArchived((value) => !value)}
              >
                {showArchived ? <ArrowLeft size={16} /> : <Archive size={16} />}
                <span>
                  {showArchived ? "Back to active chats" : "Archived chats"}
                </span>
                <span className="chat-archive-count">
                  {
                    threads.filter((thread) => Boolean(thread.archived_at))
                      .length
                  }
                </span>
              </button>
            </div>
          </aside>
          <div className="private-chat-conversation">
            {active ? (
              <>
                <header className="private-chat-toolbar">
                  <button
                    type="button"
                    className="icon-button chat-back-button"
                    aria-label="Back to conversations"
                    onClick={() => setSelected(null)}
                  >
                    <ArrowLeft size={20} />
                  </button>
                  <button
                    type="button"
                    className="chat-thread-avatar large chat-profile-trigger"
                    aria-label={
                      active.kind === "group"
                        ? "View group info"
                        : "View contact profile"
                    }
                    onClick={() => setDetails("info")}
                  >
                    {active.kind === "group" ? (
                      <Users size={19} />
                    ) : (
                      <ChatAvatar
                        person={
                          active.participants.find((p) => p.user.id === peerId)
                            ?.user
                        }
                      />
                    )}

                  </button>
                  <div className="chat-conversation-title">
                    <button
                      type="button"
                      className="chat-title-button"
                      aria-label={
                        active.kind === "group"
                          ? "Open group info"
                          : "Open contact info"
                      }
                      onClick={() => setDetails("info")}
                    >
                      <h2>
                        {titleFor(active, currentUser.id)}
                        {active.kind === "direct" && <><HodTitle person={contactFor(active, currentUser.id)}/>{!contactFor(active,currentUser.id)?.hod_department&&<span className="employee-role-inline">{employeeRole(contactFor(active,currentUser.id))}</span>}</>}
                        {active.kind === "direct" &&
                          contactFor(active, currentUser.id)?.job_title && (
                            <small className="employee-designation-inline">
                              {" "}
                              · {contactFor(active, currentUser.id)?.job_title}
                            </small>
                          )}
                      </h2>
                    </button>
                    {active.kind === "direct" ? (
                      <PresenceStatus row={presence[peerId || ""]} />
                    ) : (
                      <p>
                        {active.participants.length} participants ·{" "}
                        {onlineCount} online
                      </p>
                    )}
                    {compactPersonalChat && floatingConversationActions}
                  </div>
                  {!floating && (
                    <div className="chat-toolbar-actions">
                                        {callsEnabled &&
                                          !(
                                            active.kind === "direct" && peerId === currentUser.id
                                          ) && (
                                            <ChatCallControls
                                              key={"calls:" + selected}
                                              chat={active}
                                              userId={currentUser.id}
                                              onActivity={onRead}
                                            />
                                          )}
                                        <button
                                          type="button"
                                          className="conversation-icon-button chat-search-button"
                                          aria-label="Search in conversation"
                                          title="Search in conversation"
                                          onClick={() => setDetails("search")}
                                        >
                                          <Search size={17} />
                                        </button>
                                        {active.kind === "group" && active.can_manage_group && (
                                          <button
                                            type="button"
                                            className="conversation-icon-button chat-manage-button"
                                            aria-label="Manage group"
                                            title="Manage group / Add members"
                                            disabled={working}
                                            onClick={openGroupManagement}
                                          >
                                            <Users size={17} />
                                          </button>
                                        )}
                                        <PinnedMessages
                                          key={"chat-pins:" + selected}
                                          kind="chat"
                                          id={selected!}
                                          compact
                                          version={pinVersion}
                                          onUnpin={(updated) => {
                                            if ("reactions" in updated) {
                                              setMessages((old) =>
                                                old.map((row) =>
                                                  row.id === updated.id
                                                    ? (updated as ChatMessage)
                                                    : row,
                                                ),
                                              );
                                              setPinVersion((value) => value + 1);
                                            }
                                          }}
                                        />
                                        <ChatOptionsMenu
                                          key={selected}
                                          busy={working}
                                          items={[
                                            {
                                              label:
                                                active.kind === "group"
                                                  ? "Group info"
                                                  : "Contact info",
                                              icon: Info,
                                              onSelect: () => setDetails("info"),
                                            },
                                            ...(active.kind === "group" && active.can_manage_group
                                              ? [{ label: "Add members", icon: Users, onSelect: openGroupManagement }]
                                              : []),
                                            {
                                              label: "Search in conversation",
                                              icon: Search,
                                              onSelect: () => setDetails("search"),
                                            },
                                            {
                                              label: "Shared media and files",
                                              icon: FileText,
                                              onSelect: () => setDetails("media"),
                                            },
                                            {
                                              label: active.is_pinned ? "Unpin chat" : "Pin chat",
                                              icon: active.is_pinned ? PinOff : Pin,
                                              onSelect: () =>
                                                void changeChatPreference("is_pinned"),
                                            },
                                            {
                                              label: active.is_muted ? "Unmute" : "Mute",
                                              icon: active.is_muted ? Bell : BellOff,
                                              onSelect: () => void changeChatPreference("is_muted"),
                                            },
                                            {
                                              label: active.archived_at
                                                ? "Restore chat"
                                                : "Archive chat",
                                              icon: active.archived_at ? ArchiveRestore : Archive,
                                              onSelect: () => void archiveActiveChat(),
                                            },
                                            ...(active.kind === "direct"
                                              ? [
                                                  {
                                                    label: "Delete chat",
                                                    icon: Trash2,
                                                    danger: true,
                                                    onSelect: () => void deleteDirectChatForMe(),
                                                  },
                                                ]
                                              : []),
                                            ...(active.kind === "group" && !active.can_manage_group
                                              ? [
                                                  {
                                                    label: "Leave group",
                                                    icon: LogOut,
                                                    onSelect: () => void leaveGroup(),
                                                  },
                                                ]
                                              : []),
                                            ...(active.kind === "group" && active.can_delete
                                              ? [
                                                  {
                                                    label: "Delete group",
                                                    icon: Trash2,
                                                    danger: true,
                                                    onSelect: () => void deleteGroup(),
                                                  },
                                                ]
                                              : []),
                                          ]}
                                        />
                                      </div>
                  )}
                </header>
                {requestedChat?.id === selected &&
                  requestedChat.messageId &&
                  jumpClosed !== requestedChat.nonce && (
                    <MessageContext
                      key={"chat-context:" + requestedChat.nonce}
                      kind="chat"
                      id={selected!}
                      messageId={requestedChat.messageId}
                      version={pinVersion}
                      onClose={() => setJumpClosed(requestedChat.nonce)}
                    />
                  )}
                {searchJump && (
                  <MessageContext
                    key={"search-jump:" + selected + ":" + searchJump.nonce}
                    kind="chat"
                    id={selected!}
                    messageId={searchJump.id}
                    version={pinVersion}
                    onClose={() => setSearchJump(null)}
                  />
                )}
                <div
                  key={historyKey}
                  className="private-chat-history"
                  ref={historyRef}
                  aria-busy={!historyReady&&!initialHistoryError}
                  onLoadCapture={()=>{
                    const history=historyRef.current;
                    if(historyReady&&history&&shouldStickToBottomRef.current&&!scrollRestoreRef.current)history.scrollTop=history.scrollHeight;
                  }}
                  onScroll={(event) => {
                    if(!historyReady)return;
                    const history = event.currentTarget;
                    shouldStickToBottomRef.current =
                      history.scrollHeight - history.clientHeight - history.scrollTop <= 100;
                  }}
                >
                  {!historyReady&&<div className="private-chat-welcome chat-history-loading" role="status">
                    <RefreshCw size={22} aria-hidden="true" className={initialHistoryError?"":"chat-history-spinner"}/>
                    <p>{initialHistoryError?"Could not load messages. Reconnecting…":"Loading messages…"}</p>
                  </div>}
                  {historyReady && historyCursor && (
                    <div style={{ textAlign: "center", padding: "8px" }}>
                      <button
                        type="button"
                        className="outline-button"
                        disabled={loadingOlder}
                        onClick={() => void loadOlder()}
                      >
                        {loadingOlder ? "Loading…" : "Load older messages"}
                      </button>
                    </div>
                  )}
                  {historyReady && timeline.length === 0 && (
                    <div className="private-chat-welcome">
                      <MessageCircle size={30} />
                      <h3>Start the conversation</h3>
                      <p>
                        Only participants in this workspace can read these
                        messages.
                      </p>
                    </div>
                  )}
                  {historyReady&&timeline.map((item, index) => {
                    const dayBreak = index === 0 ||
                      new Date(timeline[index - 1].at).toDateString() !== new Date(item.at).toDateString();
                    if (item.kind === "call") return (
                      <div key={"call:" + item.call.id} className="chat-timeline-entry">
                        {dayBreak && <div className="chat-day-label"><span>{dayLabel(item.at)}</span></div>}
                        <ChatCallEntry call={item.call} userId={currentUser.id} />
                      </div>
                    );
                    const { message } = item;
                    const previous = timeline[index - 1];
                    const showSender = active.kind !== "direct" && message.sender.id !== currentUser.id &&
                      (dayBreak || previous?.kind !== "message" || previous.message.sender.id !== message.sender.id);
                    const receiptRecipients = active.participants.filter(
                      (participant) => participant.user.id !== currentUser.id,
                    );
                    const seenMembers = receiptRecipients.filter(
                      (participant) =>
                        participant.last_read_at &&
                        new Date(participant.last_read_at).getTime() >=
                          new Date(message.created_at).getTime(),
                    );
                    const everyoneSeen =
                      receiptRecipients.length > 0 &&
                      seenMembers.length === receiptRecipients.length;
                    const receiptTitle = seenMembers.length
                      ? seenMembers
                          .map(
                            (participant) =>
                              `${participant.user.full_name} · ${new Date(participant.last_read_at!).toLocaleString()}`,
                          )
                          .join("\n")
                      : "No one has read this message yet";
                    return (
                    <div key={message.id} className="chat-timeline-entry">
                      {dayBreak && (
                        <div className="chat-day-label">
                          <span>{dayLabel(item.at)}</span>
                        </div>
                      )}
                      <div
                        className={`private-message ${message.sender.id === currentUser.id ? "mine" : ""}${message.attachment && !message.deleted_at ? " has-file" : ""}`}
                      >
                        {showSender && <div className="private-message-meta">
                          <strong>
                            <EmployeeIdentity person={message.sender} showMeta={false}/><HodTitle person={message.sender}/>{!message.sender.hod_department&&<span className="employee-role-inline">{employeeRole(message.sender)}</span>}
                            {message.sender.job_title && (
                              <small className="employee-designation-inline">
                                {" "}
                                · {message.sender.job_title}
                              </small>
                            )}
                          </strong>
                        </div>}
                        {!message.deleted_at && message.pinned_at && (
                          <div className="forwarded-label">Pinned</div>
                        )}
                        {!message.deleted_at && message.is_forwarded && (
                          <div className="forwarded-label">Forwarded</div>
                        )}
                        {!message.deleted_at && message.reply_to_id && (
                          <ReplyPreview
                            message={messages.find(
                              (row) => row.id === message.reply_to_id,
                            )}
                          />
                        )}
                        <div className="private-message-bubble-wrap">
                        <div
                          className={`private-message-body ${message.deleted_at ? "deleted" : ""}${message.sender.id === currentUser.id ? " has-inline-receipt" : ""}${!message.deleted_at && (message.attachment || message.card) ? " has-rich-content" : ""}`}
                        >
                          <div className="private-message-content">
                          {message.deleted_at ? (
                            "Message deleted"
                          ) : message.attachment ? (
                            <>
                              <ChatFileMessage file={message.attachment} />
                              {message.body !== message.attachment.name && (
                                <div className="chat-file-caption">
                                  {message.body}
                                </div>
                              )}
                            </>
                          ) : message.card ? (
                            <ChatCardContent chatId={active.id} message={message} userId={currentUser.id} onUpdated={applyCardMessage} onOpenModule={onOpenActivityModule}/>
                          ) : (
                            linkifyMessage(message.body)
                          )}
                          {!message.deleted_at && message.edited_at && (
                            <small className="edited-note"> (edited)</small>
                          )}
                          </div>
                          <time className="chat-bubble-time">{timeFor(message.created_at)}</time>
                        {message.sender.id === currentUser.id && (
                          <div className="chat-read-receipt">
                            <button
                              type="button"
                              className={"chat-read-ticks" + (everyoneSeen ? " seen" : "")}
                              aria-label={`Read receipts: ${seenMembers.length} of ${receiptRecipients.length} recipients have read this message. Open details.`}
                              aria-expanded={readReceiptMessageId === message.id}
                              title={receiptTitle}
                              onClick={() =>
                                setReadReceiptMessageId((current) =>
                                  current === message.id ? null : message.id,
                                )
                              }
                            >
                              {everyoneSeen ? <CheckCheck size={16} /> : <Check size={15} />}
                              {active.kind !== "direct" && (
                                <small>{seenMembers.length}/{receiptRecipients.length}</small>
                              )}
                            </button>
                            {readReceiptMessageId === message.id && (
                              <div className="chat-read-details" role="status" aria-label="Message read receipts">
                                <div className="chat-read-details-heading">
                                  <strong>Read receipts</strong>
                                  <button
                                    type="button"
                                    aria-label="Close read receipts"
                                    onClick={() => setReadReceiptMessageId(null)}
                                  >
                                    <X size={14} />
                                  </button>
                                </div>
                                <ul>
                                  {receiptRecipients.map((participant) => {
                                    const readAt = participant.last_read_at;
                                    const hasRead = Boolean(
                                      readAt &&
                                        new Date(readAt).getTime() >=
                                          new Date(message.created_at).getTime(),
                                    );
                                    return (
                                      <li key={participant.user.id}>
                                        <EmployeeIdentity person={participant.user}/>
                                        <small>
                                          {hasRead && readAt
                                            ? `Seen ${new Date(readAt).toLocaleString()}`
                                            : "Not seen"}
                                        </small>
                                      </li>
                                    );
                                  })}
                                  {!receiptRecipients.length && (
                                    <li><span>No other participants</span></li>
                                  )}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
                          {!message.deleted_at && editingId !== message.id && (
                            <MessageActions
                              compact
                              busy={working}
                              pinned={Boolean(message.pinned_at)}
                              onReply={() =>
                                setReplyTo({
                                  chatId: selected!,
                                  messageId: message.id,
                                })
                              }
                              onForward={() => setForwardId(message.id)}
                              onCopy={() => {
                                if (!navigator.clipboard) {
                                  setError(
                                    "Clipboard access is unavailable in this browser.",
                                  );
                                  return;
                                }
                                void navigator.clipboard
                                  .writeText(message.body)
                                  .then(() => setNotice("Message copied"))
                                  .catch(() =>
                                    setError("Could not copy the message."),
                                  );
                              }}
                              onPin={() => void pinMessage(message)}
                              onEdit={
                                message.sender.id === currentUser.id && !message.card
                                  ? () => {
                                      setReplyTo(null);
                                      setEditingId(message.id);
                                      setEditDraft(message.body);
                                    }
                                  : undefined
                              }
                              onDelete={
                                message.sender.id === currentUser.id
                                  ? () => requestDeleteMessage(message)
                                  : undefined
                              }
                            />
                          )}
                        </div>
                        <ChatReactionBar
                          key={"reactions:" + message.id}
                          chatId={selected!}
                          message={message}
                          currentUserId={currentUser.id}
                          participants={active.participants.map((p) => p.user)}
                          onUpdated={(updated) =>
                            setMessages((current) =>
                              current.map((item) =>
                                item.id === updated.id ? updated : item,
                              ),
                            )
                          }
                        />
                        </div>
                      </div>
                    </div>
                  );})}
                  <div ref={bottomRef} />
                </div>
                {Object.keys(typingUsers).length > 0 && (
                  <div className="chat-typing-indicator" aria-live="polite">
                    {Object.values(typingUsers).join(", ")}{" "}
                    {Object.keys(typingUsers).length > 1 ? "are" : "is"} typing…
                  </div>
                )}
                {replyTarget && (
                  <div className="chat-reply-compose">
                    <ReplyPreview
                      message={replyTarget}
                      onCancel={() => setReplyTo(null)}
                    />
                  </div>
                )}
                <ChatComposer
                  key={"composer:" + workspaceId + ":" + selected}
                  draft={editingId ? editDraft : draft}
                  onDraft={editingId ? setEditDraft : changeDraft}
                  onBlur={() => emitTyping(false)}
                  people={active.participants
                    .map((p) => p.user)
                    .filter((user) => user.id !== currentUser.id)}
                  busy={working}
                  focusActive={surfaceVisible && section === "chats"}
                  editing={Boolean(editingId)}
                  onCancelEdit={() => {
                    setEditingId(null);
                    setEditDraft("");
                  }}
                  onSendText={(event) =>
                    editingId
                      ? editMessage(event, editingId)
                      : send(event)
                  }
                  onSendFile={sendAttachment}
                  onCreate={()=>setCreateFor(active.id)}
                />
                {createFor===active.id&&surfaceVisible&&<ChatCreateDialog key={active.id} chat={active} userId={currentUser.id} tasksEnabled={tasksEnabled} meetingsEnabled={callsEnabled} filesEnabled={filesEnabled} onClose={()=>setCreateFor(null)} onCreated={message=>{
                  if(scopeRef.current.selected===active.id&&message)applyCardMessage(message);
                  setCreateFor(null);void loadThreads(true);
                }}/>} 
                {details === "pins" && (
                  <aside className="chat-details-panel" aria-label="Pinned messages" onKeyDown={(event)=>{if(event.key==="Escape")setDetails(null);}}>
                    <header><h3>Pinned messages</h3><button type="button" className="icon-button" aria-label="Close pinned messages" autoFocus onClick={()=>setDetails(null)}><X size={19}/></button></header>
                    <div className="chat-details-content">
                      <PinnedMessages
                        key={"chat-menu-pins:" + selected}
                        kind="chat"
                        id={selected!}
                        version={pinVersion}
                        embedded
                        onUnpin={(updated)=>{
                          if ("reactions" in updated) {
                            setMessages(old=>old.map(row=>row.id===updated.id?updated as ChatMessage:row));
                            setPinVersion(value=>value+1);
                          }
                        }}
                      />
                    </div>
                  </aside>
                )}
                {details && details !== "pins" && (
                  <ChatDetails
                    key={selected + ":" + details}
                    chat={active}
                    mode={details}
                    currentUserId={currentUser.id}
                    presence={presence}
                    onClose={() => setDetails(null)}
                    onRemoveParticipant={(user) => void removeParticipant(user)}
                    onOpenMessage={(id) => {
                      setJumpClosed(requestedChat?.nonce ?? null);
                      setSearchJump({ id, nonce: Date.now() });
                      setDetails(null);
                    }}
                  />
                )}
              </>
            ) : threadKind === "department" &&
              !showArchived &&
              directory?.can_create_groups ? (
              <div className="department-group-workspace">
                <section
                  className={
                    "department-group-dropzone department-group-dropzone-main" +
                    (departmentDropActive ? " is-active" : "")
                  }
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDepartmentDropActive(true);
                    event.dataTransfer.dropEffect = "copy";
                  }}
                  onDragLeave={(event) => {
                    if (
                      !event.currentTarget.contains(
                        event.relatedTarget as Node | null,
                      )
                    )
                      setDepartmentDropActive(false);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const email = event.dataTransfer.getData("text/plain");
                    if (email) {
                      if (departmentTargetGroup)
                        void addEmployeesToDepartmentGroup([email]);
                      else {
                        setDepartmentGroupMembers((current) =>
                          current.some(
                            (value) =>
                              value.toLowerCase() === email.toLowerCase(),
                          )
                            ? current
                            : [...current, email],
                        );
                        setDepartmentDropActive(false);
                      }
                    } else setDepartmentDropActive(false);
                  }}
                >
                  <div className="department-group-drop-heading">
                    <Users size={17} />
                    <strong>
                      {departmentTargetGroup
                        ? `Add employees to ${departmentTargetGroup.title}`
                        : "New group"}
                    </strong>
                    <span>
                      {departmentTargetGroup
                        ? `${departmentTargetGroup.participants.length} members`
                        : `${departmentGroupMembers.length} selected`}
                    </span>
                  </div>
                  <p>
                    {departmentTargetGroup
                      ? "Drag employees from any department here to add them to this group. Each employee is added to the same group."
                      : "Drag one employee from a department here to create your group. Then drag more employees here to add them."}
                  </p>
                  <div className="department-group-selected">
                    {departmentGroupMembers.map((email) => {
                      const person = departmentMemberByEmail.get(email);
                      return person ? (
                        <button
                          type="button"
                          key={email}
                          onClick={() => toggleDepartmentGroupMember(email)}
                          aria-label={`Remove ${person.user.full_name}`}
                        >
                          {person.user.full_name}
                          <X size={12} />
                        </button>
                      ) : null;
                    })}
                    {departmentGroupMembers.length === 0 && (
                      <span className="department-group-placeholder">
                        Drop employee names here
                      </span>
                    )}
                  </div>
                  {!departmentTargetGroup && (
                    <input
                      aria-label="Group name (optional)"
                      value={departmentGroupTitle}
                      onChange={(event) =>
                        setDepartmentGroupTitle(event.target.value)
                      }
                      placeholder="Optional group name"
                      maxLength={100}
                    />
                  )}
                  <div className="department-group-actions">
                    {departmentTargetGroup && (
                      <button
                        type="button"
                        className="outline-button department-add-selected"
                        disabled={working || departmentGroupMembers.length < 1}
                        onClick={() =>
                          void addEmployeesToDepartmentGroup(
                            departmentGroupMembers,
                          )
                        }
                      >
                        <Users size={14} />
                        Add selected employees
                      </button>
                    )}
                    <button
                      type="button"
                      className="primary-button department-create-group"
                      disabled={
                        working ||
                        (!departmentTargetGroup &&
                          (departmentGroupMembers.length < 1 ||
                            departmentGroupTitle.trim().length === 1))
                      }
                      onClick={
                        departmentTargetGroup
                          ? startNewDepartmentGroup
                          : () => void createDepartmentGroup()
                      }
                    >
                      <Users size={14} />
                      New group
                    </button>
                  </div>
                </section>
                <section
                  className="department-created-groups"
                  aria-label="Available group chats"
                >
                  <div className="department-created-groups-heading">
                    <strong>Group chats</strong>
                    <span>
                      {
                        departmentGroupThreads.length
                      }
                    </span>
                  </div>
                  {departmentGroupThreads
                    .filter(
                      (thread) =>
                        thread.kind === "group" &&
                        !thread.archived_at &&
                        (!filter ||
                          thread.title
                            .toLowerCase()
                            .includes(filter.toLowerCase())),
                    )
                    .map((thread) => (
                      <div
                        key={thread.id}
                        className="department-created-group-row"
                      >
                        <button
                          type="button"
                          className="department-created-group"
                          onClick={() => {
                            setDepartmentTargetGroupId(
                              thread.can_manage_group ? thread.id : null,
                            );
                            setThreadKind("group");
                            setSelected(thread.id);
                          }}
                        >
                          <span className="department-created-group-icon">
                            <Users size={16} />
                          </span>
                          <span className="department-created-group-copy">
                            <strong>{thread.title}</strong>
                            <small>
                              {thread.participants.length} members · Click to
                              open chat
                            </small>
                          </span>
                          <ArrowRight size={16} />
                        </button>
                      </div>
                    ))}
                  {departmentGroupThreads.filter(
                    (thread) =>
                      thread.kind === "group" &&
                      !thread.archived_at &&
                      (!filter ||
                        thread.title
                          .toLowerCase()
                          .includes(filter.toLowerCase())),
                  ).length === 0 && (
                    <p className="department-created-groups-empty">
                      Groups you create will appear here. Click a group to open
                      its chat.
                    </p>
                  )}
                </section>
              </div>
            ) : (
              <div className="private-chat-welcome chat-start-panel">
                <div className="chat-welcome-art" aria-hidden="true">
                  <span className="chat-welcome-orbit" />
                  <span className="chat-welcome-bubble">
                    <MessageCircle size={38} />
                  </span>
                  <span className="chat-welcome-team">
                    <Users size={21} />
                  </span>
                  <span className="chat-welcome-dot" />
                </div>
                <span className="chat-welcome-eyebrow">
                  YOUR TEAM WORKSPACE
                </span>
                <h3>Select a conversation</h3>
                <p>
                  Pick a conversation on the left or start a new chat to share
                  ideas and keep work moving.
                </p>
                <div className="chat-welcome-actions">
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => setMode("direct")}
                  >
                    <Plus size={16} />
                    Start a chat
                  </button>
                  {directory?.can_create_groups && (
                    <button
                      type="button"
                      className="outline-button"
                      onClick={() => setMode("group")}
                    >
                      <Users size={16} />
                      Create a group
                    </button>
                  )}
                </div>
                <div className="chat-welcome-hint">
                  <Search size={14} aria-hidden="true" />
                  Find people and groups using the search on the left.
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {managingGroup && active?.kind === "group" && active.can_manage_group && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setManagingGroup(false);
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Manage group participants"
          >
            <div className="modal-head">
              <div>
                <div className="eyebrow">GROUP CHAT</div>
                <h2>Manage group</h2>
              </div>
              <button
                className="icon-button"
                onClick={() => setManagingGroup(false)}
                aria-label="Close"
              >
                <X size={19} />
              </button>
            </div>
            <div className="modal-body">
              <p className="muted">
                New participants see messages from the time they join, not
                earlier chat history. Transfer ownership before leaving this
                group.
              </p>
              <button
                type="button"
                className="outline-button"
                disabled={working}
                onClick={() => void renameGroup()}
              >
                Rename group
              </button>
              <form className="group-manage-add" onSubmit={addParticipant}>
                <label>
                  Add members
                  <select
                    aria-label="Select teammate to add"
                    value={addEmail}
                    onChange={(e) => { setAddEmail(e.target.value); setGroupAddError(""); }}
                    disabled={working || !groupCandidates.length}
                    required
                  >
                    <option value="">{groupCandidates.length ? "Choose a member" : "No available members"}</option>
                    {groupCandidates.map((m) => (
                      <option key={m.id} value={m.user.email}>
                        {m.user.full_name}
                        {m.job_title || m.user.job_title
                          ? " · " + (m.job_title || m.user.job_title)
                          : ""}{" "}
                        ({m.user.email})
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={!groupCandidates.some(m => m.user.email === addEmail) || working}
                >
                  <Plus size={15} /> {working ? "Adding…" : "Add to group"}
                </button>
              </form>
              {groupAddError && <p className="chat-file-error" role="alert">{groupAddError}</p>}
              <div className="member-list">
                {active.participants.map((p) => (
                  <div className="member-row" key={p.user.id}>
                    <div className="avatar small-avatar">
                      <ChatAvatar person={p.user}/>
                    </div>
                    <div>
                      <strong>
                        {p.user.full_name}<HodTitle person={p.user}/>{!p.user.hod_department&&<span className="employee-role-inline">{employeeRole(p.user)}</span>}
                        {p.user.job_title && (
                          <small className="employee-designation-inline">
                            {" "}
                            · {p.user.job_title}
                          </small>
                        )}
                      </strong>
                      <small>{p.user.email}</small>
                      <PresenceStatus row={presence[p.user.id]} />
                    </div>
                    {p.user.id === active.created_by.id ? (
                      <span className="role-pill">
                        {p.user.id === active.created_by.id
                          ? "Group admin"
                          : "Workspace admin · Group admin"}
                      </span>
                    ) : (
                      <div>
                        <button
                          type="button"
                          className="member-remove"
                          disabled={working}
                          onClick={() => void transferOwnership(p.user)}
                        >
                          Transfer ownership
                        </button>
                        <button
                          type="button"
                          className="member-remove"
                          disabled={working}
                          onClick={() => void removeParticipant(p.user)}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

            </div>
          </div>
        </div>
      )}
      {mode && (
        <div
          className="modal-backdrop chat-create-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !working) setMode(null);
          }}
        >
          <div
            className="modal chat-create-modal"
            ref={createDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={
              mode === "direct" ? "New direct chat" : "New group chat"
            }
            onKeyDown={(e) => {
              if (e.key === "Escape" && !working) {
                e.stopPropagation();
                setMode(null);
              }
              if (e.key === "Tab") {
                const items = Array.from(
                  e.currentTarget.querySelectorAll<HTMLElement>(
                    'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]',
                  ),
                );
                const first = items[0],
                  last = items[items.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                  e.preventDefault();
                  last?.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                  e.preventDefault();
                  first?.focus();
                }
              }
            }}
          >
            <div className="modal-head">
              <div className="chat-create-heading">
                <span className="chat-create-icon" aria-hidden="true">
                  {mode === "group" ? (
                    <Users size={24} />
                  ) : (
                    <MessageCircle size={24} />
                  )}
                </span>
                <div>
                  <div className="eyebrow">TEAMWORKSPACE</div>
                  <h2>
                    {mode === "direct"
                      ? "New direct chat"
                      : "Create group chat"}
                  </h2>
                  <p>
                    {mode === "group"
                      ? "Bring the right people together in one conversation."
                      : "Start a conversation with someone in your workspace."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                disabled={working}
                onClick={() => setMode(null)}
              >
                <X size={19} />
              </button>
            </div>
            <form className="modal-body" onSubmit={create} noValidate>
              <div className="chat-create-fields">
                {mode === "direct" ? (
                  <label>
                    Teammate
                    <select
                      required
                      value={directEmail}
                      onChange={(e) => setDirectEmail(e.target.value)}
                    >
                      <option value="">Select teammate</option>
                      {colleagues.map((m) => (
                        <option key={m.id} value={m.user.email}>
                          {m.user.full_name}
                          {m.job_title || m.user.job_title
                            ? " · " + (m.job_title || m.user.job_title)
                            : ""}{" "}
                          ({m.user.email})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <>
                    <label className="chat-create-name">
                      Group name{" "}
                      <span className="chat-field-required">Required</span>
                      <input
                        required
                        minLength={2}
                        maxLength={100}
                        value={groupTitle}
                        onChange={(e) => setGroupTitle(e.target.value)}
                        onBlur={() => setGroupNameTouched(true)}
                        aria-invalid={Boolean(groupNameError)}
                        aria-describedby={
                          groupNameError
                            ? "chat-group-name-error"
                            : "chat-group-name-hint"
                        }
                        placeholder="e.g. Design discussion"
                      />
                    </label>
                    {groupNameError ? (
                      <p
                        className="chat-create-error"
                        id="chat-group-name-error"
                        role="alert"
                      >
                        {groupNameError}
                      </p>
                    ) : (
                      <p className="chat-field-hint" id="chat-group-name-hint">
                        Choose a name your teammates will recognize.
                      </p>
                    )}
                    <div className="chat-create-member-heading">
                      <div>
                        <strong>Add teammates</strong>
                        <p>Select at least two people from your workspace.</p>
                      </div>
                      <span className="chat-selected-count" role="status">
                        {groupEmails.length} selected
                      </span>
                    </div>
                    <div className="chat-member-search">
                      <Search size={17} aria-hidden="true" />
                      <input
                        aria-label="Search teammates"
                        placeholder="Search name, email or department"
                        value={groupSearch}
                        onChange={(e) => setGroupSearch(e.target.value)}
                      />
                      {groupSearch && (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label="Clear teammate search"
                          onClick={() => setGroupSearch("")}
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>
                    {groupEmails.length > 0 && (
                      <div
                        className="chat-selected-people"
                        aria-label="Selected teammates"
                      >
                        {colleagues
                          .filter((m) => groupEmails.includes(m.user.email))
                          .map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                setGroupEmails((old) =>
                                  old.filter((email) => email !== m.user.email),
                                )
                              }
                              aria-label={"Remove " + m.user.full_name}
                            >
                              <span><ChatAvatar person={m.user}/></span>
                              {m.user.full_name}
                              <X size={12} />
                            </button>
                          ))}
                      </div>
                    )}
                    <div className="chat-member-list-toolbar">
                      <span>
                        {visibleGroupPeople.length}{" "}
                        {visibleGroupPeople.length === 1
                          ? "teammate"
                          : "teammates"}
                        {groupSearch ? " found" : " available"}
                      </span>
                      <button
                        type="button"
                        disabled={!visibleGroupPeople.length}
                        onClick={() =>
                          setGroupEmails((old) =>
                            allVisibleGroupSelected
                              ? old.filter(
                                  (email) =>
                                    !visibleGroupPeople.some(
                                      (m) => m.user.email === email,
                                    ),
                                )
                              : [
                                  ...new Set([
                                    ...old,
                                    ...visibleGroupPeople.map(
                                      (m) => m.user.email,
                                    ),
                                  ]),
                                ],
                          )
                        }
                      >
                        {allVisibleGroupSelected
                          ? "Deselect all"
                          : "Select all"}
                        {groupSearch ? " results" : ""}
                      </button>
                    </div>
                    <div
                      className="group-people-picker"
                      role="group"
                      aria-label="Select teammates"
                    >
                      {filteredGroupDepartments.map((department) => (
                        <section
                          className="group-department-section"
                          key={department.id}
                        >
                          <div className="group-department-heading">
                            <Building2 size={14} />
                            <span>{department.name}</span>
                            <small>{department.people.length}</small>
                          </div>
                          {department.people.map(renderGroupMember)}
                        </section>
                      ))}
                      {filteredUnassigned.length > 0 && (
                        <section className="group-department-section">
                          <div className="group-department-heading">
                            <Users size={14} />
                            <span>Other teammates</span>
                            <small>{filteredUnassigned.length}</small>
                          </div>
                          {filteredUnassigned.map(renderGroupMember)}
                        </section>
                      )}
                      {visibleGroupPeople.length === 0 && (
                        <div className="chat-member-empty">
                          <Search size={22} />
                          <strong>
                            {groupSearch
                              ? "No teammates found"
                              : "No teammates available"}
                          </strong>
                          <p>
                            {groupSearch
                              ? "Try a different name, email or department."
                              : "Invite employees to your company to create a group."}
                          </p>
                        </div>
                      )}
                    </div>
                  </>
                )}
                {mode === "direct" && colleagues.length === 0 && (
                  <p className="muted">
                    Invite employees to your company before starting chats.
                  </p>
                )}
                {createError && (
                  <p className="chat-create-error" role="alert">
                    {createError}
                  </p>
                )}
              </div>
              <div className="modal-actions">
                {mode === "group" && (
                  <span className="chat-create-footer-note">
                    <Users size={15} />
                    {groupEmails.length < 2
                      ? "Choose at least 2 teammates"
                      : `${groupEmails.length} teammates ready to join`}
                  </span>
                )}
                <button
                  type="button"
                  className="outline-button"
                  disabled={working}
                  onClick={() => setMode(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={
                    working ||
                    (mode === "direct"
                      ? !directEmail
                      : !groupTitle.trim() || groupEmails.length < 2)
                  }
                >
                  {working ? "Creating…" : "Create"}
                  {!working && <ArrowRight size={16} />}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
