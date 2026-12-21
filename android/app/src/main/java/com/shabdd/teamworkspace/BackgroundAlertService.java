package com.shabdd.teamworkspace;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.IBinder;
import android.os.SystemClock;
import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Native, user-visible notification monitor. No WebView timers or stored credentials. */
public final class BackgroundAlertService extends Service {
    private static final String HOME="https://chat.shabddtechnology.in/";
    private static final String STATUS_CHANNEL="workspace_background_alerts", STOP="com.shabdd.teamworkspace.STOP_ALERTS";
    private static final int STATUS_ID=207;
    private static volatile boolean running=false;
    private static volatile String rejectedSession="";
    private static volatile Set<String> ready=java.util.Collections.emptySet();
    private volatile boolean stopped=false;
    private ScheduledExecutorService worker;
    private String scope="",callId="";
    private long lastFull=0;
    private boolean authorized=false, sound=false;
    private final Map<String,Map<String,String>> previous=new HashMap<>();

    static String sessionCookie(){
        try{
            String cookies=CookieManager.getInstance().getCookie(HOME);
            if(cookies!=null)for(String part:cookies.split(";")){
                String item=part.trim();
                if(item.startsWith("sessionid=")&&item.length()>10)return item;
            }
        }catch(RuntimeException ignored){}
        return "";
    }
    static boolean enabled(Context context){return context.getSharedPreferences("background_alerts",MODE_PRIVATE).getBoolean("enabled",true);}
    static void enable(Context context){context.getSharedPreferences("background_alerts",MODE_PRIVATE).edit().putBoolean("enabled",true).apply();rejectedSession="";}
    static boolean running(){return running;}
    static boolean shouldStart(String session){return !running&&!session.equals(rejectedSession);}
    static boolean delivering(String category){return running&&ready.contains(category);}
    private NotificationManager manager(){return getSystemService(NotificationManager.class);}
    private boolean permission(){return (Build.VERSION.SDK_INT<33||checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED)&&manager().areNotificationsEnabled();}
    private PendingIntent openApp(){
        Intent intent=new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this,20,intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    }
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(intent!=null&&STOP.equals(intent.getAction())){
            getSharedPreferences("background_alerts",MODE_PRIVATE).edit().putBoolean("enabled",false).apply();shutdown();return START_NOT_STICKY;
        }
        if(worker!=null)return START_NOT_STICKY;
        NotificationChannel status=new NotificationChannel(STATUS_CHANNEL,"Background workspace alerts",NotificationManager.IMPORTANCE_LOW);
        status.setSound(null,null);status.enableVibration(false);manager().createNotificationChannel(status);
        PendingIntent stop=PendingIntent.getService(this,21,new Intent(this,BackgroundAlertService.class).setAction(STOP),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification ongoing=new Notification.Builder(this,STATUS_CHANNEL).setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("TeamWorkspace").setContentText("Background notifications active")
            .setContentIntent(openApp()).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
            .addAction(new Notification.Action.Builder(null,"Stop",stop).build()).build();
        startForeground(STATUS_ID,ongoing);
        if(!enabled(this)||!permission()||sessionCookie().isEmpty()){shutdown();return START_NOT_STICKY;}
        running=true;stopped=false;
        worker=Executors.newSingleThreadScheduledExecutor();
        worker.scheduleWithFixedDelay(this::tick,0,4,TimeUnit.SECONDS);
        return START_NOT_STICKY;
    }
    private void shutdown(){
        stopped=true;running=false;ready=java.util.Collections.emptySet();stopSelf();
    }
    @Override public void onDestroy(){
        stopped=true;running=false;ready=java.util.Collections.emptySet();
        if(worker!=null)worker.shutdownNow();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
    private boolean current(String session){return !stopped&&permission()&&enabled(this)&&session.equals(sessionCookie());}
    private static final class Denied extends Exception{
        final int status;Denied(int code){status=code;}
    }
    /** Fixed HTTPS origin, no redirects, GET only; auth is the current WebView session. */
    private Object get(String path,String session)throws Exception{
        if(!current(session))throw new Denied(401);
        HttpURLConnection conn=(HttpURLConnection)new URL(HOME+"api/"+path).openConnection();
        try{
            conn.setInstanceFollowRedirects(false);conn.setUseCaches(false);conn.setConnectTimeout(4000);conn.setReadTimeout(4000);
            conn.setRequestProperty("Cookie",session);conn.setRequestProperty("Accept","application/json");
            conn.setRequestProperty("User-Agent","TeamWorkspaceAndroid/1.9");
            int code=conn.getResponseCode();
            if(code==401||code==403)throw new Denied(code);
            if(code!=200)throw new java.io.IOException("HTTP "+code);
            try(InputStream in=conn.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buffer=new byte[8192];int n;
                while((n=in.read(buffer))!=-1){if(out.size()+n>8*1024*1024)throw new java.io.IOException("Response too large");out.write(buffer,0,n);}
                return new org.json.JSONTokener(new String(out.toByteArray(),StandardCharsets.UTF_8)).nextValue();
            }
        }finally{conn.disconnect();}
    }
    private JSONArray rows(String path,String session)throws Exception{
        Object data=get(path,session);
        JSONArray result=data instanceof JSONArray?(JSONArray)data:((JSONObject)data).optJSONArray("results");
        if(result==null)throw new java.io.IOException("Missing results");
        return result;
    }
    private static String id(JSONObject row,String field){JSONObject child=row.optJSONObject(field);return child==null?"":child.optString("id");}
    private static boolean missing(JSONObject row,String field){return !row.has(field)||row.isNull(field);}
    private void markReady(String category){
        Set<String> copy=new HashSet<>(ready);copy.add(category);ready=java.util.Collections.unmodifiableSet(copy);
    }
    private void resetScope(String value){
        scope=value;previous.clear();ready=java.util.Collections.emptySet();callId="";lastFull=0;authorized=false;
        for(int id=200;id<=205;id++)manager().cancel(id);
    }
    private void tick(){
        if(stopped)return;
        String session=sessionCookie();
        if(session.isEmpty()||!permission()||!enabled(this)){shutdown();return;}
        try{
            // Verify membership and account scope each cycle. Never reuse a revoked session.
            JSONObject me=(JSONObject)get("auth/me/",session);
            String user=id(me,"user"),org=me.optString("active_organization_id","");
            if(user.isEmpty()||org.isEmpty()||"null".equals(org)){rejectedSession=session;shutdown();return;}
            String nextScope=session+"|"+user+"|"+org;
            if(!nextScope.equals(scope))resetScope(nextScope);
            authorized=true;
            // Calls are short-lived: check them on every cycle, not only the full feed refresh.
            pollCalls(session);
            long now=SystemClock.elapsedRealtime();
            if(lastFull!=0&&now-lastFull<10000)return;
            JSONObject prefs=(JSONObject)get("notification-preferences/",session);
            sound=prefs.optBoolean("sound_enabled",false);
            pollCategory("message","chats/",session,user,prefs);
            pollCategory("channel","channel-notifications/",session,user,prefs);
            pollCategory("meeting","meetings/notifications/",session,user,prefs);
            pollCategory("task","tasks/?status=&scope=all",session,user,prefs);
            pollCategory("file","files/?notifications=1",session,user,prefs);
            pollCategory("mention","mentions/",session,user,prefs);
            lastFull=now;
        }catch(Denied e){
            if(e.status==401||e.status==403){rejectedSession=session;shutdown();}
        }catch(Exception e){
            // Retain the last baseline during transient network errors; retry automatically.
            android.util.Log.d("TeamWorkspaceAlerts","Background refresh will retry");
        }
    }
    private void pollCalls(String session)throws Exception{
        try{
            JSONArray list=rows("chats/calls/incoming/",session);
            JSONObject call=list.optJSONObject(0);String fresh=call==null?"":call.optString("id");
            if(!current(session))return;
            if(fresh.isEmpty()){if(!callId.isEmpty())manager().cancel(201);callId="";}
            else if(!fresh.equals(callId)){
                long remaining=0;
                try{remaining=Instant.parse(call.optString("started_at")).toEpochMilli()+45000-System.currentTimeMillis();}catch(Exception ignored){}
                if(remaining>0){
                    Notification notice=builder("workspace_calls").setContentTitle("Incoming video call").setContentText("Open TeamWorkspace to answer or decline")
                        .setCategory(Notification.CATEGORY_CALL).setTimeoutAfter(Math.min(remaining,45000)).build();
                    manager().notify(201,notice);callId=fresh;
                }
            }
            markReady("call");
        }catch(Denied e){if(e.status==401)throw e;callId="";manager().cancel(201);markReady("call");}
        catch(Exception e){android.util.Log.d("TeamWorkspaceAlerts","Call refresh will retry");}
    }
    private void pollCategory(String category,String path,String session,String user,JSONObject prefs)throws Exception{
        try{
            JSONArray list=rows(path,session);Map<String,String> next=new HashMap<>();int count=0;
            Map<String,String> old=previous.get(category);
            for(int i=0;i<list.length();i++){
                JSONObject row=list.optJSONObject(i);if(row==null)continue;
                String key=row.optString("id"),value="1";boolean show=true;
                if("message".equals(category)){
                    JSONObject incoming=row.optJSONObject("latest_incoming");
                    int unread=row.optInt("unread_count");
                    value=incoming==null?"unread:"+unread:"incoming:"+incoming.optString("id");
                    show=!row.optBoolean("is_muted")&&prefs.optBoolean("group".equals(row.optString("kind"))?"group_chats":"direct_chats");
                    if(incoming==null&&unread==0)show=false;
                }else if("channel".equals(category)){
                    key=row.optString("channel_id");value="unread:"+row.optInt("unread_count");
                    show=!row.optBoolean("is_muted")&&prefs.optBoolean("team_channels")&&row.optInt("unread_count")>0;
                }else if("meeting".equals(category)){
                    key+=":"+row.optString("kind")+":"+row.optString("starts_at");show=prefs.optBoolean("meeting_notifications");
                }else if("task".equals(category)){
                    boolean assigned=user.equals(id(row,"assignee"))&&!user.equals(id(row,"assigned_by"))&&missing(row,"seen_at")&&missing(row,"assignment_dismissed_at");
                    boolean viewed=user.equals(id(row,"assigned_by"))&&!user.equals(id(row,"assignee"))&&!missing(row,"seen_at")&&missing(row,"seen_notification_dismissed_at");
                    if(!assigned&&!viewed)continue;key=(assigned?"assigned:":"viewed:")+key;show=prefs.optBoolean("task_notifications");
                }else if("mention".equals(category)){
                    show=missing(row,"read_at")&&prefs.optBoolean("channel".equals(row.optString("kind"))?"team_channels":"group".equals(row.optString("chat_kind"))?"group_chats":"direct_chats");
                }
                if(key.isEmpty())continue;
                next.put(key,value);
                if(old==null||!show)continue;
                String prior=old.get(key);
                if(value.startsWith("unread:")){
                    int before=0;try{if(prior!=null&&prior.startsWith("unread:"))before=Integer.parseInt(prior.substring(7));}catch(NumberFormatException ignored){}
                    count+=Math.max(0,Integer.parseInt(value.substring(7))-before);
                }else if(!value.equals(prior))count++;
            }
            if(!current(session))return;
            previous.put(category,next);markReady(category);
            if("channel".equals(category)&&previous.containsKey("message"))markReady("message");
            if(count>0)post(category,count,session);
        }catch(Denied e){
            if(e.status==401)throw e;
            previous.remove(category);markReady(category);
        }catch(Exception e){android.util.Log.d("TeamWorkspaceAlerts","Workspace category refresh will retry");}
    }
    private Notification.Builder builder(String channel){
        return new Notification.Builder(this,channel).setSmallIcon(R.drawable.ic_notification).setColor(0xffbd1728)
            .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true).setContentIntent(openApp());
    }
    private void post(String category,int count,String session){
        if(!authorized||!current(session))return;
        String title,channel;int number;
        switch(category){
            case "meeting":title="Meeting update";channel="workspace_meetings";number=202;break;
            case "task":title="Task update";channel="workspace_tasks";number=203;break;
            case "file":title="File shared";channel="workspace_files";number=204;break;
            case "mention":title="New mention";channel="workspace_mentions";number=205;break;
            default:title="New message";channel="workspace_messages";number=200;
        }
        if(!sound)channel+="_silent";
        NotificationChannel configured=manager().getNotificationChannel(channel);
        if(configured==null||configured.getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        manager().notify(number,builder(channel).setContentTitle(title).setContentText(count==1?"You have a new workspace alert":count+" new workspace alerts").setNumber(Math.min(count,999)).build());
    }
}
