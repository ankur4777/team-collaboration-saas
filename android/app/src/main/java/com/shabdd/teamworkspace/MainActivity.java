package com.shabdd.teamworkspace;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.media.AudioAttributes;
import android.media.MediaRecorder;
import android.os.SystemClock;
import android.util.Base64;
import android.media.RingtoneManager;
import android.os.Handler;
import android.os.Looper;
import org.json.JSONArray;
import org.json.JSONObject;
import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.os.CancellationSignal;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.print.PageRange;
import android.print.PrintJob;
import android.widget.ImageView;
import java.io.File;
import java.io.FileOutputStream;
import java.util.Locale;
import android.webkit.MimeTypeMap;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Live HTTPS client. No credentials, privileged sessions or JavaScript bridge are embedded. */
public class MainActivity extends Activity {
    private static final String HOME = "https://chat.shabddtechnology.in/";
    private static final int FILE_PICKER = 100, MEDIA_PERMISSION = 101, SAVE_FILE = 102, NOTIFICATION_PERMISSION = 103;
    private static final String MESSAGE_CHANNEL="workspace_messages", SILENT_CHANNEL="workspace_messages_silent", CALL_CHANNEL="workspace_calls";
    private static final int MESSAGE_NOTICE=200, CALL_NOTICE=201, MEETING_NOTICE=202, TASK_NOTICE=203, FILE_NOTICE=204, MENTION_NOTICE=205, TEST_NOTICE=206;
    private Bitmap notificationBrand;
    private final Handler alertHandler=new Handler(Looper.getMainLooper());
    private boolean alertReadInProgress=false;
    private long alertReadStarted=0;
    private int alertReadToken=0;
    private int pageGeneration=0;
    private String currentCallId=null;
    private boolean activityResumed=false;
    private long lastBackgroundCheck=0;
    private final Runnable alertPoll=new Runnable(){@Override public void run(){readWorkspaceAlerts(); if(activityResumed)syncBackgroundAlerts(false); if(!isFinishing()&&!isDestroyed())alertHandler.postDelayed(this,1000);}};
    private WebView web;
    private ProgressBar progress;
    private FrameLayout content;
    private LinearLayout root, offline, toolbar;
    private ValueCallback<Uri[]> fileCallback;
    private byte[] pendingDownload;
    private boolean readingBlob;
    private AlertDialog pdfDialog;
    private static final String FILE_ACTION = "/__teamworkspace_android_file";
    private static final String VOICE_ACTION = "/__teamworkspace_android_voice";
    private static final String PRINT_ACTION = "/__teamworkspace_android_print";
    private static final String NOTIFICATION_SETTINGS_ACTION = "/__teamworkspace_android_notification_settings";
    private WebView printView;
    private PrintJob calendarPrintJob;
    private boolean calendarPrintLoading;
    private final Runnable printTimeout=()->{if(calendarPrintLoading){releasePrintView();message("Could not prepare calendar printing. Try again.");}};
    private static final int VOICE_PERMISSION=104;
    private MediaRecorder voiceRecorder;
    private AlertDialog voiceDialog;
    private File voiceFile;
    private String voiceRequestId;
    private int voiceGeneration;
    private long voiceStarted;
    private boolean inlineVoice;
    private final Runnable voiceMeter=new Runnable(){@Override public void run(){
        if(!inlineVoice||voiceRecorder==null||voiceRequestId==null)return;
        try{int level=Math.max(0,Math.min(32767,voiceRecorder.getMaxAmplitude()));voiceEvent(voiceRequestId,voiceGeneration,"level",null,null,level/32767.0);}catch(Exception ignored){}
        if(inlineVoice&&voiceRecorder!=null)alertHandler.postDelayed(this,180);
    }};
    private final Runnable voiceLimit=()->finishVoice(true,null);
    private PermissionRequest mediaRequest;
    private View fullScreenVideo;
    private WebChromeClient.CustomViewCallback fullScreenCallback;

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
    private boolean trusted(Uri uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
            && "chat.shabddtechnology.in".equalsIgnoreCase(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443) && uri.getUserInfo() == null;
    }
    private void message(String value) { Toast.makeText(this, value, Toast.LENGTH_LONG).show(); }
    private void external(Uri uri) {
        if (!Arrays.asList("https", "http", "mailto", "tel").contains(uri.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (ActivityNotFoundException e) { message("No app is available to open this link."); }
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        createNotificationChannels();
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(23,32,51));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return insets;
            });
        } else root.setFitsSystemWindows(true);
        toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(14),0,dp(4),0);
        TextView brand = new TextView(this);
        brand.setText("TeamWorkspace"); brand.setTextColor(Color.WHITE); brand.setTextSize(16);
        brand.setTypeface(null, android.graphics.Typeface.BOLD);
        toolbar.addView(brand, new LinearLayout.LayoutParams(0,dp(48),1));
        brand.setGravity(Gravity.CENTER_VERTICAL);
        Button refresh = new Button(this); refresh.setText("Reload");
        refresh.setTextColor(Color.WHITE); refresh.setBackgroundColor(Color.TRANSPARENT);
        refresh.setContentDescription("Reload workspace");
        refresh.setOnClickListener(v -> retry()); toolbar.addView(refresh);
        Button browser = new Button(this); browser.setText("Browser");
        browser.setTextColor(Color.WHITE); browser.setBackgroundColor(Color.TRANSPARENT);
        browser.setOnClickListener(v -> {
            String current = web.getUrl() == null ? HOME : web.getUrl();
            external(Uri.parse(trusted(Uri.parse(current)) ? current : HOME));
        });
        toolbar.addView(browser);
        root.addView(toolbar, new LinearLayout.LayoutParams(-1,dp(48)));
        progress = new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100); root.addView(progress,new LinearLayout.LayoutParams(-1,dp(3)));
        content = new FrameLayout(this); content.setBackgroundColor(Color.WHITE);
        root.addView(content,new LinearLayout.LayoutParams(-1,0,1));
        web = new WebView(this); content.addView(web,new FrameLayout.LayoutParams(-1,-1));
        WebSettings settings = web.getSettings();
        settings.setUserAgentString(settings.getUserAgentString()+" TeamWorkspaceAndroid/1.9");
        settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri=request.getUrl();
                if(trusted(uri)&&"/__teamworkspace_android_background_alerts".equals(uri.getPath())) {
                    if(request.isForMainFrame()&&trusted(Uri.parse(view.getUrl()==null?"":view.getUrl()))){
                        final int generation=pageGeneration;
                        view.evaluateJavascript("Boolean(navigator.userActivation&&navigator.userActivation.isActive)",active->{
                            if(("true".equals(active)||request.hasGesture())&&generation==pageGeneration&&activityResumed&&!isFinishing()&&!isDestroyed()){
                                BackgroundAlertService.enable(MainActivity.this);syncBackgroundAlerts(true);
                                if(!canNotify())enablePhoneAlerts();else message("Background workspace alerts enabled.");
                            }
                        });
                    }
                    return true;
                }
                if(trusted(uri)&&NOTIFICATION_SETTINGS_ACTION.equals(uri.getPath())) {
                    if(request.isForMainFrame()&&trusted(Uri.parse(view.getUrl()==null?"":view.getUrl()))){
                        if(request.hasGesture())enablePhoneAlerts();
                        else {
                            final int generation=pageGeneration;
                            view.evaluateJavascript("Boolean(navigator.userActivation&&navigator.userActivation.isActive)",active->{
                                if("true".equals(active)&&generation==pageGeneration&&!isFinishing()&&!isDestroyed()&&trusted(Uri.parse(view.getUrl()==null?"":view.getUrl())))enablePhoneAlerts();
                            });
                        }
                    }
                    return true;
                }
                if(trusted(uri)&&PRINT_ACTION.equals(uri.getPath())) {
                    if(request.isForMainFrame()&&trusted(Uri.parse(view.getUrl()==null?"":view.getUrl()))) {
                        String id=uri.getQueryParameter("id");
                        if(id!=null&&id.matches("[0-9a-fA-F-]{36}"))readCalendarPrint(id);
                    }
                    return true;
                }
                if(trusted(uri)&&VOICE_ACTION.equals(uri.getPath())) {
                    if(request.isForMainFrame()&&trusted(Uri.parse(view.getUrl()==null?"":view.getUrl()))) {
                        String id=uri.getQueryParameter("id"),action=uri.getQueryParameter("action");
                        if("start".equals(action)&&id!=null&&id.matches("[0-9a-fA-F-]{36}")){
                            boolean inline="1".equals(uri.getQueryParameter("inline"));
                            if(inline&&!request.hasGesture()){
                                // Some WebView versions omit hasGesture on script navigation.
                                // Require a current user activation from the trusted page instead.
                                final int generation=pageGeneration;
                                view.evaluateJavascript("Boolean(navigator.userActivation&&navigator.userActivation.isActive)",active->{
                                    if(generation!=pageGeneration||isFinishing()||isDestroyed()||!trusted(Uri.parse(view.getUrl()==null?"":view.getUrl())))return;
                                    if("true".equals(active))requestVoice(id,true);
                                    else voiceResult(id,generation,"error",null,"Tap the microphone to start recording.");
                                });
                            }else requestVoice(id,inline);
                        }else if("cancel".equals(action)&&id!=null&&id.equals(voiceRequestId))finishVoice(false,null);
                        else if("stop".equals(action)&&id!=null&&id.equals(voiceRequestId)&&inlineVoice&&voiceRecorder!=null)finishVoice(true,null);
                    }
                    return true;
                }
                if(trusted(uri)&&FILE_ACTION.equals(uri.getPath())) {
                    if(request.isForMainFrame() && trusted(Uri.parse(view.getUrl()==null?"":view.getUrl()))) {
                        String action=uri.getQueryParameter("action"), blob=uri.getQueryParameter("blob");
                        if(blob!=null && ("preview".equals(action)||"download".equals(action)))
                            saveBlob(blob,uri.getQueryParameter("mime"),null,uri.getQueryParameter("name"),"preview".equals(action));
                    }
                    return true;
                }
                if (trusted(uri)) return false;
                if (request.isForMainFrame()) external(request.getUrl());
                return true;
            }
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon) {
                pageGeneration++;alertReadToken++;alertReadInProgress=false;clearPhoneAlerts();finishVoice(false,null);
                if (mediaRequest != null) { mediaRequest.deny(); mediaRequest = null; }
                progress.setVisibility(View.VISIBLE);
            }
            @Override public void onPageFinished(WebView view,String url) { CookieManager.getInstance().flush(); }
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError error) {
                if(request.isForMainFrame()) showOffline();
            }
            @Override public void onReceivedHttpError(WebView view,WebResourceRequest request,WebResourceResponse response) {
                if(request.isForMainFrame() && response.getStatusCode() >= 500) showOffline();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view,int value) { progress.setProgress(value); progress.setVisibility(value == 100 ? View.GONE : View.VISIBLE); }
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params) {
                if(!trusted(Uri.parse(view.getUrl() == null ? "" : view.getUrl()))) return false;
                if(fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try { startActivityForResult(params.createIntent(),FILE_PICKER); }
                catch(ActivityNotFoundException e) { fileCallback.onReceiveValue(null); fileCallback=null; message("Install a file manager to select files."); }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) { runOnUiThread(() -> askForMedia(request)); }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) { if(mediaRequest == request) mediaRequest=null; }
            @Override public void onShowCustomView(View view,CustomViewCallback callback) {
                if(fullScreenVideo != null) { callback.onCustomViewHidden(); return; }
                fullScreenVideo=view; fullScreenCallback=callback;
                toolbar.setVisibility(View.GONE); web.setVisibility(View.GONE);
                content.addView(view,new FrameLayout.LayoutParams(-1,-1));
            }
            @Override public void onHideCustomView() { closeVideo(); }
        });
        web.setDownloadListener((url,userAgent,disposition,mime,length) -> {
            Uri uri=Uri.parse(url);
            if("blob".equals(uri.getScheme())) { saveBlob(url, mime, disposition,null,false); return; }
            if(!trusted(uri)) { message("For this download, use the Browser button."); return; }
            try {
                DownloadManager.Request request=new DownloadManager.Request(uri);
                String cookie=CookieManager.getInstance().getCookie(url);
                if(cookie!=null) request.addRequestHeader("Cookie",cookie);
                request.addRequestHeader("User-Agent",userAgent);
                String name=URLUtil.guessFileName(url,disposition,mime);
                String type=resolveMime(mime,name,null);
                name=safeName(name,type);
                request.setMimeType(type); request.setTitle(name);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,name);
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                ((DownloadManager)getSystemService(DOWNLOAD_SERVICE)).enqueue(request);
                message("Download started. Check Downloads.");
            } catch(Exception e) { message("Could not download. Try the Browser button."); }
        });
        offline = new LinearLayout(this); offline.setOrientation(LinearLayout.VERTICAL);
        offline.setGravity(Gravity.CENTER); offline.setPadding(dp(28),dp(28),dp(28),dp(28));
        offline.setBackgroundColor(Color.rgb(245,247,250));
        TextView title=new TextView(this); title.setText("Unable to connect"); title.setTextSize(23); title.setTextColor(Color.rgb(23,32,51)); offline.addView(title);
        TextView hint=new TextView(this); hint.setText("Check your internet connection and try again."); hint.setGravity(Gravity.CENTER); hint.setPadding(0,dp(16),0,dp(24)); offline.addView(hint);
        Button retry=new Button(this); retry.setText("Try again"); retry.setOnClickListener(v -> retry()); offline.addView(retry);
        offline.setVisibility(View.GONE); content.addView(offline,new FrameLayout.LayoutParams(-1,-1));
        setContentView(root);
        if(state == null || web.restoreState(state) == null) web.loadUrl(HOME);
        alertHandler.post(alertPoll);
        if(Build.VERSION.SDK_INT>=33&&!getPreferences(MODE_PRIVATE).getBoolean("asked_alerts",false)){
            getPreferences(MODE_PRIVATE).edit().putBoolean("asked_alerts",true).apply();
            if(checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},NOTIFICATION_PERMISSION);
        }
    }
    private void syncBackgroundAlerts(boolean force){
        if(!activityResumed||isFinishing()||isDestroyed())return;
        long now=SystemClock.elapsedRealtime();if(!force&&now-lastBackgroundCheck<4000)return;lastBackgroundCheck=now;
        String session=BackgroundAlertService.sessionCookie();
        if(session.isEmpty()||!canNotify()||!BackgroundAlertService.enabled(this)){
            if(BackgroundAlertService.running())stopService(new Intent(this,BackgroundAlertService.class));
            return;
        }
        if(BackgroundAlertService.shouldStart(session)){
            try{startForegroundService(new Intent(this,BackgroundAlertService.class));}
            catch(RuntimeException failure){android.util.Log.w("TeamWorkspaceAlerts","Background service unavailable",failure);}
        }
    }
    private NotificationManager notifications(){return getSystemService(NotificationManager.class);}
    private void createNotificationChannels(){
        NotificationManager manager=notifications();
        NotificationChannel messages=new NotificationChannel(MESSAGE_CHANNEL,"Workspace messages",NotificationManager.IMPORTANCE_HIGH);
        messages.enableVibration(true);
        NotificationChannel silent=new NotificationChannel(SILENT_CHANNEL,"Silent workspace messages",NotificationManager.IMPORTANCE_HIGH);
        silent.setSound(null,null);silent.enableVibration(false);
        NotificationChannel calls=new NotificationChannel(CALL_CHANNEL,"Incoming calls",NotificationManager.IMPORTANCE_HIGH);
        calls.enableVibration(true);calls.setVibrationPattern(new long[]{0,500,300,500});
        calls.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build());
        manager.createNotificationChannels(Arrays.asList(messages,silent,calls));
        createAlertChannels("workspace_meetings","Meeting invitations and reminders");
        createAlertChannels("workspace_tasks","Task updates");
        createAlertChannels("workspace_files","Shared files");
        createAlertChannels("workspace_mentions","Mentions");
    }
    private void createAlertChannels(String id,String label){
        NotificationChannel audible=new NotificationChannel(id,label,NotificationManager.IMPORTANCE_HIGH);
        audible.enableVibration(true);
        NotificationChannel quiet=new NotificationChannel(id+"_silent",label+" (silent)",NotificationManager.IMPORTANCE_HIGH);
        quiet.setSound(null,null);quiet.enableVibration(false);
        notifications().createNotificationChannels(Arrays.asList(audible,quiet));
    }
    private boolean canNotify(){
        return (Build.VERSION.SDK_INT<33||checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED)
            &&notifications().areNotificationsEnabled();
    }
    private void enablePhoneAlerts(){
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED
                &&shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)){
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},NOTIFICATION_PERMISSION);return;
        }
        Intent settings=new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        settings.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName());startActivity(settings);
    }
    private void clearPhoneAlerts(){
        clearNonCallAlerts();notifications().cancel(CALL_NOTICE);currentCallId=null;
    }
    private void clearNonCallAlerts(){
        for(int id:new int[]{MESSAGE_NOTICE,MEETING_NOTICE,TASK_NOTICE,FILE_NOTICE,MENTION_NOTICE,TEST_NOTICE})notifications().cancel(id);
    }
    private Notification.Builder brandedNotice(String channel){
        if(notificationBrand==null){
            android.graphics.drawable.Drawable logo=getDrawable(R.drawable.ic_launcher);
            if(logo!=null){notificationBrand=Bitmap.createBitmap(dp(48),dp(48),Bitmap.Config.ARGB_8888);
                android.graphics.Canvas canvas=new android.graphics.Canvas(notificationBrand);logo.setBounds(0,0,canvas.getWidth(),canvas.getHeight());logo.draw(canvas);}
        }
        Notification.Builder builder=new Notification.Builder(this,channel).setSmallIcon(R.drawable.ic_notification).setColor(Color.rgb(189,23,40))
            .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(openWorkspace()).setAutoCancel(true);
        if(notificationBrand!=null)builder.setLargeIcon(notificationBrand);
        return builder;
    }
    private void postWorkspaceNotice(String kind,int count,boolean sound){
        String title,body,channel,category;int id;
        switch(kind){
            case "meeting": title="Meeting update";body=count==1?"New meeting invitation, reminder or response":count+" meeting updates";channel="workspace_meetings";id=MEETING_NOTICE;category=Notification.CATEGORY_EVENT;break;
            case "task": title="Task update";body=count==1?"You have a new task update":count+" task updates";channel="workspace_tasks";id=TASK_NOTICE;category=Notification.CATEGORY_REMINDER;break;
            case "file": title="File shared";body=count==1?"A workspace member shared a file with you":count+" new shared files";channel="workspace_files";id=FILE_NOTICE;category=Notification.CATEGORY_SOCIAL;break;
            case "mention": title="New mention";body=count==1?"You were mentioned in a conversation":count+" new mentions";channel="workspace_mentions";id=MENTION_NOTICE;category=Notification.CATEGORY_MESSAGE;break;
            case "test": title="TeamWorkspace notification test";body="Phone notifications are working.";channel=MESSAGE_CHANNEL;id=TEST_NOTICE;category=Notification.CATEGORY_STATUS;break;
            default: title="New message";body=count==1?"New workspace message":count+" new workspace messages";channel=MESSAGE_CHANNEL;id=MESSAGE_NOTICE;category=Notification.CATEGORY_MESSAGE;
        }
        if(!sound)channel=channel.equals(MESSAGE_CHANNEL)?SILENT_CHANNEL:channel+"_silent";
        NotificationChannel configured=notifications().getNotificationChannel(channel);
        if(configured==null||configured.getImportance()==NotificationManager.IMPORTANCE_NONE){
            if("test".equals(kind))message("Workspace messages notification category is disabled. Enable it in Android settings.");
            return;
        }
        Notification notice=brandedNotice(channel).setContentTitle(title).setContentText(body).setCategory(category).setNumber(count).build();
        notifications().notify(id,notice);
    }
    private PendingIntent openWorkspace(){
        Intent intent=new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this,0,intent,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    }
    // Pull a bounded queue from the trusted top-level page. No privileged JavaScript
    // interface is exposed to embedded frames. This is a live-session transport,
    // not a push service, and cannot wake a stopped Android process.
    private void readWorkspaceAlerts(){
        if(web==null||!trusted(Uri.parse(web.getUrl()==null?"":web.getUrl())))return;
        long now=android.os.SystemClock.elapsedRealtime();
        if(alertReadInProgress&&now-alertReadStarted<10000L)return;
        if(alertReadInProgress)android.util.Log.w("TeamWorkspaceAlerts","Recovering stalled notification bridge");
        alertReadInProgress=true;alertReadStarted=now;final int generation=pageGeneration,token=++alertReadToken;
        web.evaluateJavascript("(()=>{const q=window.__twAndroidAlerts;return Array.isArray(q)?q.splice(0,32):[]})()",result->{
            if(token==alertReadToken)alertReadInProgress=false;
            if(isFinishing()||isDestroyed()||generation!=pageGeneration||!trusted(Uri.parse(web.getUrl()==null?"":web.getUrl())))return;
            try{
                JSONArray events=new JSONArray(result);
                for(int i=0;i<Math.min(events.length(),32);i++){
                    JSONObject event=events.optJSONObject(i);if(event==null)continue;
                    String kind=event.optString("kind"), id=event.optString("id");
                    if("clear".equals(kind)){clearPhoneAlerts();continue;}
                    if("clear-messages".equals(kind)){if(!BackgroundAlertService.delivering("message"))clearNonCallAlerts();continue;}
                    if(!"test".equals(kind)&&BackgroundAlertService.delivering("call-end".equals(kind)?"call":kind))continue;
                    if("call-end".equals(kind)){if(id.equals(currentCallId)){notifications().cancel(CALL_NOTICE);currentCallId=null;}continue;}
                    if(!canNotify()){
                        if("test".equals(kind))message("Phone notifications are disabled. Allow notifications in Android app settings.");
                        continue;
                    }
                    try{
                    if(Arrays.asList("message","meeting","task","file","mention","test").contains(kind)){
                        int count=Math.max(1,Math.min(event.optInt("count",1),999));
                        postWorkspaceNotice(kind,count,"test".equals(kind)||event.optBoolean("sound"));
                    }else if("call".equals(kind)&&id.matches("[0-9a-fA-F-]{36}")){
                        long remaining=Math.min(45000L,event.optLong("expiresAt")-System.currentTimeMillis());
                        if(remaining<=0||id.equals(currentCallId))continue;
                        Notification notice=brandedNotice(CALL_CHANNEL)
                            .setContentTitle("Incoming video call")
                            .setContentText("Open TeamWorkspace to answer or decline")
                            .setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_PRIVATE)
                            .setContentIntent(openWorkspace()).setTimeoutAfter(remaining).setAutoCancel(true).build();
                        notifications().notify(CALL_NOTICE,notice);currentCallId=id;
                    }
                    }catch(Exception failure){android.util.Log.w("TeamWorkspaceAlerts","Could not post a workspace alert",failure);}
                }
            }catch(Exception failure){android.util.Log.w("TeamWorkspaceAlerts","Could not decode workspace alert batch",failure);}
        });
    }

    // Read an object URL only inside the trusted top-level document; no native
    // JavaScript interface is exposed to this page or to embedded frames.
    private void saveBlob(String url, String mime, String disposition, String name, boolean preview) {
        if(readingBlob || pendingDownload != null || pdfDialog!=null) { message("Finish saving the current file first."); return; }
        if(!trusted(Uri.parse(web.getUrl() == null ? "" : web.getUrl())) || !url.startsWith("blob:"+HOME.substring(0,HOME.length()-1)+"/")) return;
        readingBlob=true;
        String script="(async()=>{try{const b=await(await fetch("+org.json.JSONObject.quote(url)+")).blob();if(b.size>20971520)return '';return await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.onerror=()=>r('');f.readAsDataURL(b)})}catch(e){return ''}})()";
        // evaluateJavascript does not await Promises, so use a bounded poll of a
        // document-local result. The page receives no privileged native bridge.
        String token="__twDownload"+System.nanoTime();
        web.evaluateJavascript("window["+org.json.JSONObject.quote(token)+"]=null;"+script+".then(v=>window["+org.json.JSONObject.quote(token)+"]=v);",null);
        pollBlob(token,mime,disposition,name,preview,0,web.getUrl());
    }
    private void pollBlob(String token,String mime,String disposition,String name,boolean preview,int attempts,String pageUrl) {
        web.postDelayed(()->{
            if(isFinishing()||isDestroyed()||!java.util.Objects.equals(pageUrl,web.getUrl())) { readingBlob=false; return; }
            web.evaluateJavascript("window["+org.json.JSONObject.quote(token)+"]", result->{
                if("null".equals(result)) { if(attempts<150)pollBlob(token,mime,disposition,name,preview,attempts+1,pageUrl);else {readingBlob=false; web.evaluateJavascript("delete window["+org.json.JSONObject.quote(token)+"]",null);message("File took too long. Try again.");} return; }
                readingBlob=false;
                web.evaluateJavascript("delete window["+org.json.JSONObject.quote(token)+"]",null);
                try {
                    String data=(String)new org.json.JSONTokener(result).nextValue();
                    if(!data.startsWith("data:")) { message("Use Browser for files larger than 20 MB."); return; }
                    int comma=data.indexOf(',');
                    byte[] bytes=android.util.Base64.decode(data.substring(comma+1),android.util.Base64.DEFAULT);
                    if(bytes.length==0||bytes.length>20971520)throw new java.io.IOException("Invalid file size");
                    String blobType=data.substring(5,comma).split(";",2)[0];
                    String suggested=name==null||name.isEmpty()?URLUtil.guessFileName("https://files.invalid/download",disposition,mime):name;
                    String type=resolveMime(blobType,suggested,bytes);
                    if("application/octet-stream".equals(type))type=resolveMime(mime,suggested,bytes);
                    String filename=safeName(suggested,type);
                    if(preview) {
                        if(!isPdf(bytes)) { message("This file is not a supported PDF."); return; }
                        showPdf(bytes,filename); return;
                    }
                    pendingDownload=bytes;
                    Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type);
                    intent.putExtra(Intent.EXTRA_TITLE,filename);
                    startActivityForResult(intent,SAVE_FILE);
                } catch(Exception e) { pendingDownload=null; message("Could not save file. Try Browser."); }
            });
        },200);
    }
    private boolean isPdf(byte[] bytes) {
        return bytes!=null&&bytes.length>=5&&bytes[0]=='%'&&bytes[1]=='P'&&bytes[2]=='D'&&bytes[3]=='F'&&bytes[4]=='-';
    }
    private String resolveMime(String mime,String name,byte[] bytes) {
        if(isPdf(bytes))return "application/pdf";
        String type=mime==null?"":mime.split(";",2)[0].trim().toLowerCase(Locale.ROOT);
        if(name!=null) {
            int dot=name.lastIndexOf('.');
            if(dot>=0) {
                String ext=name.substring(dot+1).toLowerCase(Locale.ROOT);
                if("pdf".equals(ext))return "application/pdf";
                String inferred=MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if((type.isEmpty()||"application/octet-stream".equals(type))&&inferred!=null)return inferred;
            }
        }
        return type.isEmpty()?"application/octet-stream":type;
    }
    private String safeName(String name,String mime) {
        String filename=name==null?"document":name.replace('\\','/');
        filename=filename.substring(filename.lastIndexOf('/')+1).replaceAll("[\\p{Cntrl}]","_").trim();
        if(filename.isEmpty()||filename.equals(".")||filename.equals(".."))filename="document";
        if("application/pdf".equals(mime)&&!filename.toLowerCase(Locale.ROOT).endsWith(".pdf")) {
            if(filename.toLowerCase(Locale.ROOT).endsWith(".bin"))filename=filename.substring(0,filename.length()-4);
            filename+=".pdf";
        }
        return filename;
    }
    private void showPdf(byte[] bytes,String filename) {
        File temp=null; ParcelFileDescriptor fd=null; PdfRenderer renderer=null;
        try {
            temp=File.createTempFile("preview-",".pdf",getCacheDir());
            try(FileOutputStream out=new FileOutputStream(temp)){out.write(bytes);}
            fd=ParcelFileDescriptor.open(temp,ParcelFileDescriptor.MODE_READ_ONLY);
            renderer=new PdfRenderer(fd);
            fd=null; // renderer owns the descriptor after successful construction
            if(renderer.getPageCount()<1)throw new java.io.IOException("Empty PDF");
            final File cached=temp; final PdfRenderer pdf=renderer;
            LinearLayout viewer=new LinearLayout(this);viewer.setOrientation(LinearLayout.VERTICAL);
            ImageView image=new ImageView(this);image.setScaleType(ImageView.ScaleType.FIT_CENTER);
            image.setBackgroundColor(Color.rgb(245,247,250));
            viewer.addView(image,new LinearLayout.LayoutParams(-1,0,1));
            LinearLayout nav=new LinearLayout(this);nav.setGravity(Gravity.CENTER);
            Button previous=new Button(this);previous.setText("Previous");Button next=new Button(this);next.setText("Next");
            TextView counter=new TextView(this);counter.setGravity(Gravity.CENTER);
            nav.addView(previous);nav.addView(counter,new LinearLayout.LayoutParams(0,dp(48),1));nav.addView(next);
            viewer.addView(nav);
            final int[] pageIndex={0};final Bitmap[] bitmap={null};
            Runnable render=()->{
                try(PdfRenderer.Page page=pdf.openPage(pageIndex[0])) {
                    float scale=Math.min(1400f/page.getWidth(),1800f/page.getHeight());
                    Bitmap fresh=Bitmap.createBitmap(Math.max(1,Math.round(page.getWidth()*scale)),Math.max(1,Math.round(page.getHeight()*scale)),Bitmap.Config.ARGB_8888);
                    fresh.eraseColor(Color.WHITE);
                    page.render(fresh,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    image.setImageBitmap(fresh);if(bitmap[0]!=null)bitmap[0].recycle();bitmap[0]=fresh;
                    counter.setText((pageIndex[0]+1)+" / "+pdf.getPageCount());
                    previous.setEnabled(pageIndex[0]>0);next.setEnabled(pageIndex[0]+1<pdf.getPageCount());
                } catch(Exception e){message("Could not render this PDF page.");}
            };
            previous.setOnClickListener(v->{if(pageIndex[0]>0){pageIndex[0]--;render.run();}});
            next.setOnClickListener(v->{if(pageIndex[0]+1<pdf.getPageCount()){pageIndex[0]++;render.run();}});
            pdfDialog=new AlertDialog.Builder(this).setTitle(filename).setView(viewer).setPositiveButton("Close",null).create();
            pdfDialog.setOnDismissListener(dialog->{image.setImageDrawable(null);if(bitmap[0]!=null)bitmap[0].recycle();pdf.close();cached.delete();pdfDialog=null;});
            pdfDialog.show();
            if(pdfDialog.getWindow()!=null)pdfDialog.getWindow().setLayout(-1,Math.round(getResources().getDisplayMetrics().heightPixels*.85f));
            render.run();
        } catch(Exception e) {
            if(pdfDialog!=null){pdfDialog.dismiss();}
            else {if(renderer!=null)renderer.close();if(fd!=null)try{fd.close();}catch(Exception ignored){}if(temp!=null)temp.delete();}
            message("PDF preview unavailable. The document may be damaged or password protected.");
        }
    }
    private void showOffline() { progress.setVisibility(View.GONE); offline.setVisibility(View.VISIBLE); }
    private void retry() { offline.setVisibility(View.GONE); if(web.getUrl() == null) web.loadUrl(HOME); else web.reload(); }
    // Native recorder requires a user gesture (or legacy confirmation) and is foreground-only.
    // No raw microphone bridge or external recording URL is exposed.
    private void requestVoice(String id,boolean inline) {
        if(voiceRequestId!=null){voiceResult(id,pageGeneration,"error",null,"Finish the current voice recording first.");return;}
        voiceRequestId=id;voiceGeneration=pageGeneration;inlineVoice=inline;
        if(inline){
            if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},VOICE_PERMISSION);
            else startVoice();
            return;
        }
        // Retain the old dialog only for older deployed web frontends.
        voiceDialog=new AlertDialog.Builder(this).setTitle("Record voice note")
            .setMessage("Start recording with your phone microphone. You can preview the recording before sending.")
            .setPositiveButton("Start",(dialog,which)->{
                voiceDialog=null;
                if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},VOICE_PERMISSION);
                else startVoice();
            }).setNegativeButton("Cancel",(dialog,which)->finishVoice(false,null))
            .setOnCancelListener(dialog->finishVoice(false,null)).create();
        voiceDialog.show();
    }
    private void startVoice() {
        if(voiceRequestId==null||voiceGeneration!=pageGeneration||isFinishing()||isDestroyed()) {finishVoice(false,null);return;}
        if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED) {
            finishVoice(false,"Allow microphone access in Android app settings and try again.");return;
        }
        try {
            voiceFile=File.createTempFile("voice-",".m4a",getCacheDir());
            voiceRecorder=Build.VERSION.SDK_INT>=31?new MediaRecorder(this):new MediaRecorder();
            voiceRecorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            voiceRecorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            voiceRecorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            voiceRecorder.setAudioChannels(1);
            voiceRecorder.setAudioEncodingBitRate(64000);
            voiceRecorder.setAudioSamplingRate(44100);
            voiceRecorder.setOutputFile(voiceFile.getAbsolutePath());
            voiceRecorder.setOnErrorListener((recorder,what,extra)->finishVoice(false,"Recording stopped unexpectedly. Check microphone access and retry."));
            voiceRecorder.prepare();voiceRecorder.start();voiceStarted=SystemClock.elapsedRealtime();
            if(inlineVoice){
                voiceResult(voiceRequestId,voiceGeneration,"started",null,null);
                alertHandler.postDelayed(voiceMeter,180);
                alertHandler.postDelayed(voiceLimit,120000);
                return;
            }
            voiceDialog=new AlertDialog.Builder(this).setTitle("Recording voice note")
                .setMessage("Recording… Tap Stop to preview. Maximum duration: 2 minutes.")
                .setPositiveButton("Stop & preview",(dialog,which)->finishVoice(true,null))
                .setNegativeButton("Cancel",(dialog,which)->finishVoice(false,null))
                .setOnCancelListener(dialog->finishVoice(false,null)).create();
            voiceDialog.show();alertHandler.postDelayed(voiceLimit,120000);
        }catch(Exception e){finishVoice(false,"Could not start the microphone. Close other calls or recording apps, enable microphone access and try again.");}
    }
    private void finishVoice(boolean keep,String error) {
        String id=voiceRequestId;int generation=voiceGeneration;
        voiceRequestId=null;inlineVoice=false;alertHandler.removeCallbacks(voiceLimit);alertHandler.removeCallbacks(voiceMeter);
        AlertDialog dialog=voiceDialog;voiceDialog=null;
        if(dialog!=null)dialog.dismiss();
        MediaRecorder recorder=voiceRecorder;voiceRecorder=null;
        File file=voiceFile;voiceFile=null;
        if(recorder!=null){
            try{recorder.stop();}catch(Exception e){if(keep)error="Recording was too short or the microphone was unavailable.";keep=false;}
            finally{try{recorder.release();}catch(Exception ignored){}}
        }
        if(id==null){if(file!=null)file.delete();return;}
        try {
            if(keep&&file!=null&&file.length()>0&&file.length()<=5L*1024*1024&&SystemClock.elapsedRealtime()-voiceStarted>=300){
                byte[] bytes=java.nio.file.Files.readAllBytes(file.toPath());
                voiceResult(id,generation,"ready",Base64.encodeToString(bytes,Base64.NO_WRAP),null);
            }else if(keep||error!=null)voiceResult(id,generation,"error",null,error==null?"Record a longer voice note and try again.":error);
            else voiceResult(id,generation,"cancelled",null,null);
        }catch(Exception e){voiceResult(id,generation,"error",null,"Could not prepare the recording.");}
        finally{if(file!=null)file.delete();}
    }
    private void voiceResult(String id,int generation,String state,String data,String error) {
        voiceEvent(id,generation,state,data,error,null);
    }
    private void voiceEvent(String id,int generation,String state,String data,String error,Double level) {
        if(web==null||isFinishing()||isDestroyed()||generation!=pageGeneration||!trusted(Uri.parse(web.getUrl()==null?"":web.getUrl())))return;
        try{
            JSONObject result=new JSONObject();result.put("id",id);result.put("state",state);
            if(data!=null)result.put("data",data);if(error!=null)result.put("error",error);if(level!=null)result.put("level",level);
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('teamworkspace:android-voice',{detail:"+result.toString()+"}))",null);
        }catch(Exception ignored){}
    }
    // Print only a user-requested, local calendar snapshot. The dedicated
    // WebView cannot execute scripts or fetch external resources.
    private void readCalendarPrint(String id) {
        if(calendarPrintLoading){message("Preparing calendar printing.");return;}
        if(calendarPrintJob!=null&&!calendarPrintJob.isCompleted()&&!calendarPrintJob.isCancelled()&&!calendarPrintJob.isFailed()){
            message("Finish the current calendar print job first.");return;
        }
        releasePrintView();calendarPrintLoading=true;
        final int generation=pageGeneration;
        alertHandler.postDelayed(printTimeout,15000);
        String script="(()=>{const p=window.__twCalendarPrint;if(!p||p.id!=="+JSONObject.quote(id)+")return null;delete window.__twCalendarPrint;return p.html;})()";
        web.evaluateJavascript(script,result->{
            if(!calendarPrintLoading||isFinishing()||isDestroyed())return;
            if(generation!=pageGeneration||!trusted(Uri.parse(web.getUrl()==null?"":web.getUrl()))){releasePrintView();return;}
            try{
                Object value=new org.json.JSONTokener(result).nextValue();
                if(!(value instanceof String)||((String)value).length()>1024*1024)throw new IllegalArgumentException("Invalid print snapshot");
                prepareCalendarPrint((String)value,generation);
            }catch(Exception e){releasePrintView();message("Could not prepare calendar printing. Try again.");}
        });
    }
    private void prepareCalendarPrint(String html,int generation) {
        WebView snapshot=new WebView(this);printView=snapshot;
        WebSettings config=snapshot.getSettings();
        config.setJavaScriptEnabled(false);config.setAllowFileAccess(false);config.setAllowContentAccess(false);config.setBlockNetworkLoads(true);
        snapshot.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return true;}
            @Override public void onPageFinished(WebView view,String url){
                if(view!=printView||!calendarPrintLoading)return;
                if(generation!=pageGeneration||isFinishing()||isDestroyed()){releasePrintView();return;}
                calendarPrintLoading=false;alertHandler.removeCallbacks(printTimeout);
                try{
                    PrintManager manager=(PrintManager)getSystemService(PRINT_SERVICE);
                    if(manager==null)throw new IllegalStateException("Print service unavailable");
                    PrintDocumentAdapter delegate=snapshot.createPrintDocumentAdapter("TeamWorkspace Calendar");
                    PrintDocumentAdapter adapter=new PrintDocumentAdapter(){
                        @Override public void onStart(){delegate.onStart();}
                        @Override public void onLayout(PrintAttributes oldAttributes,PrintAttributes newAttributes,CancellationSignal cancellationSignal,LayoutResultCallback callback,Bundle extras){delegate.onLayout(oldAttributes,newAttributes,cancellationSignal,callback,extras);}
                        @Override public void onWrite(PageRange[] pages,ParcelFileDescriptor destination,CancellationSignal cancellationSignal,WriteResultCallback callback){delegate.onWrite(pages,destination,cancellationSignal,callback);}
                        @Override public void onFinish(){try{delegate.onFinish();}finally{alertHandler.post(()->{if(printView==snapshot)releasePrintView();});}}
                    };
                    calendarPrintJob=manager.print("TeamWorkspace Calendar",adapter,new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                }catch(Exception e){releasePrintView();message("Android print service is unavailable. Check phone printing settings.");}
            }
        });
        snapshot.loadDataWithBaseURL(null,html,"text/html","UTF-8",null);
    }
    private void releasePrintView(){
        calendarPrintLoading=false;alertHandler.removeCallbacks(printTimeout);
        WebView snapshot=printView;printView=null;
        if(snapshot!=null){snapshot.stopLoading();snapshot.destroy();}
    }
    private void askForMedia(PermissionRequest request) {
        if(!trusted(request.getOrigin()) || !trusted(Uri.parse(web.getUrl() == null ? "" : web.getUrl())) || mediaRequest != null) { request.deny(); return; }
        mediaRequest=request;
        List<String> permissions=new ArrayList<>();
        for(String resource:request.getResources()) {
            String permission=PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)?Manifest.permission.CAMERA:PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)?Manifest.permission.RECORD_AUDIO:null;
            if(permission!=null && checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED) permissions.add(permission);
        }
        if(permissions.isEmpty()) grantMedia();
        else requestPermissions(permissions.toArray(new String[0]),MEDIA_PERMISSION);
    }
    private void grantMedia() {
        if(mediaRequest==null) return;
        List<String> resources=new ArrayList<>();
        for(String resource:mediaRequest.getResources()) {
            if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)&&checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED) resources.add(resource);
            if(PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)&&checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED) resources.add(resource);
        }
        if(resources.isEmpty()) mediaRequest.deny(); else mediaRequest.grant(resources.toArray(new String[0]));
        mediaRequest=null;
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] grants) { super.onRequestPermissionsResult(code,permissions,grants); if(code==NOTIFICATION_PERMISSION)syncBackgroundAlerts(true); else if(code==MEDIA_PERMISSION) grantMedia(); else if(code==VOICE_PERMISSION){if(voiceRequestId!=null)startVoice();} }
    @Override public void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if(request==SAVE_FILE) {
            byte[] bytes=pendingDownload; pendingDownload=null;
            if(result==RESULT_OK && data!=null && data.getData()!=null && bytes!=null) {
                Uri destination=data.getData();
                new Thread(()->{
                    try(java.io.OutputStream output=getContentResolver().openOutputStream(destination)) {
                        if(output==null)throw new java.io.IOException("No destination");
                        output.write(bytes); runOnUiThread(()->message("File saved."));
                    } catch(Exception e) { runOnUiThread(()->message("File could not be saved.")); }
                }).start();
            }
        }
        if(request==FILE_PICKER&&fileCallback!=null) { fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data)); fileCallback=null; }
    }
    private void closeVideo() {
        if(fullScreenVideo==null) return;
        content.removeView(fullScreenVideo); fullScreenVideo=null;
        web.setVisibility(View.VISIBLE); toolbar.setVisibility(View.VISIBLE);
        if(fullScreenCallback!=null) fullScreenCallback.onCustomViewHidden(); fullScreenCallback=null;
    }
    private boolean backInProgress;
    private AlertDialog exitDialog;
    private void confirmExit(){
        if(isFinishing()||isDestroyed()||exitDialog!=null)return;
        exitDialog=new AlertDialog.Builder(this).setTitle("Leave TeamWorkspace?")
            .setMessage("The app will move to the background. You can return to your workspace at any time.")
            .setNegativeButton("Stay",null).setPositiveButton("Exit",(dialog,which)->moveTaskToBack(true)).create();
        exitDialog.setOnDismissListener(dialog->exitDialog=null);
        exitDialog.show();
    }
    @Override public void onBackPressed() {
        if(fullScreenVideo!=null){closeVideo();return;}
        if(voiceRequestId!=null){finishVoice(false,null);return;}
        if(pdfDialog!=null){pdfDialog.dismiss();return;}
        if(backInProgress||exitDialog!=null)return;
        if(web==null||!trusted(Uri.parse(web.getUrl()==null?"":web.getUrl()))){confirmExit();return;}
        backInProgress=true;final int generation=pageGeneration;
        // React navigation uses component state rather than browser history.
        // Never accidentally finish the Activity or revisit a stale login page.
        web.evaluateJavascript("!window.dispatchEvent(new Event('teamworkspace:android-back',{cancelable:true}))",result->{
            backInProgress=false;
            if(isFinishing()||isDestroyed()||generation!=pageGeneration)return;
            if(!"true".equals(result))confirmExit();
        });
    }
    @Override public void onSaveInstanceState(Bundle state) { web.saveState(state); super.onSaveInstanceState(state); }
    @Override protected void onPause() { activityResumed=false;CookieManager.getInstance().flush(); web.onPause(); super.onPause(); }
    @Override protected void onResume() {
        super.onResume();activityResumed=true;
        if(web!=null){web.onResume();syncBackgroundAlerts(true);readWorkspaceAlerts();}
    }
    @Override protected void onStop(){if(voiceRecorder!=null)finishVoice(false,"Recording stopped because the app went into the background.");super.onStop();}
    @Override protected void onDestroy() {
        finishVoice(false,null);
        if(exitDialog!=null)exitDialog.dismiss();
        releasePrintView();
        alertHandler.removeCallbacks(alertPoll);if(!BackgroundAlertService.running())clearPhoneAlerts();
        if(pdfDialog!=null)pdfDialog.dismiss();
        if(mediaRequest!=null)mediaRequest.deny();
        if(fileCallback!=null)fileCallback.onReceiveValue(null);
        web.stopLoading(); ((ViewGroup)web.getParent()).removeView(web); web.destroy(); super.onDestroy();
    }
}
