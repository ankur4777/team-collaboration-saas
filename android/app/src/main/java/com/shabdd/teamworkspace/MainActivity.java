package com.shabdd.teamworkspace;

import android.Manifest;
import android.app.Activity;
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
    private static final int FILE_PICKER = 100, MEDIA_PERMISSION = 101, SAVE_FILE = 102;
    private WebView web;
    private ProgressBar progress;
    private FrameLayout content;
    private LinearLayout root, offline, toolbar;
    private ValueCallback<Uri[]> fileCallback;
    private byte[] pendingDownload;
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
        settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (trusted(request.getUrl())) return false;
                if (request.isForMainFrame()) external(request.getUrl());
                return true;
            }
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon) {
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
            if("blob".equals(uri.getScheme())) { saveBlob(url, mime, disposition); return; }
            if(!trusted(uri)) { message("For this download, use the Browser button."); return; }
            try {
                DownloadManager.Request request=new DownloadManager.Request(uri);
                String cookie=CookieManager.getInstance().getCookie(url);
                if(cookie!=null) request.addRequestHeader("Cookie",cookie);
                request.addRequestHeader("User-Agent",userAgent);
                request.setMimeType(mime); request.setTitle(URLUtil.guessFileName(url,disposition,mime));
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,URLUtil.guessFileName(url,disposition,mime));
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
    }
    // Read an object URL only inside the trusted top-level document; no native
    // JavaScript interface is exposed to this page or to embedded frames.
    private void saveBlob(String url, String mime, String disposition) {
        if(pendingDownload != null) { message("Finish saving the current file first."); return; }
        if(!trusted(Uri.parse(web.getUrl() == null ? "" : web.getUrl())) || !url.startsWith("blob:"+HOME.substring(0,HOME.length()-1)+"/")) return;
        String script="(async()=>{try{const b=await(await fetch("+org.json.JSONObject.quote(url)+")).blob();if(b.size>20971520)return '';return await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.onerror=()=>r('');f.readAsDataURL(b)})}catch(e){return ''}})()";
        // evaluateJavascript does not await Promises, so use a bounded poll of a
        // document-local result. The page receives no privileged native bridge.
        String token="__twDownload"+System.nanoTime();
        web.evaluateJavascript("window["+org.json.JSONObject.quote(token)+"]=null;"+script+".then(v=>window["+org.json.JSONObject.quote(token)+"]=v);",null);
        pollBlob(token,mime,disposition,0,web.getUrl());
    }
    private void pollBlob(String token,String mime,String disposition,int attempts,String pageUrl) {
        web.postDelayed(()->{
            if(isFinishing()||isDestroyed()||!java.util.Objects.equals(pageUrl,web.getUrl())) return;
            web.evaluateJavascript("window["+org.json.JSONObject.quote(token)+"]", result->{
                if("null".equals(result)) { if(attempts<150)pollBlob(token,mime,disposition,attempts+1,pageUrl);else message("Download took too long. Try Browser."); return; }
                web.evaluateJavascript("delete window["+org.json.JSONObject.quote(token)+"]",null);
                try {
                    String data=(String)new org.json.JSONTokener(result).nextValue();
                    if(!data.startsWith("data:")) { message("Use Browser for files larger than 20 MB."); return; }
                    int comma=data.indexOf(',');
                    pendingDownload=android.util.Base64.decode(data.substring(comma+1),android.util.Base64.DEFAULT);
                    String type=mime==null||mime.isEmpty()?"application/octet-stream":mime;
                    Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type);
                    intent.putExtra(Intent.EXTRA_TITLE,URLUtil.guessFileName("https://files.invalid/download",disposition,type));
                    startActivityForResult(intent,SAVE_FILE);
                } catch(Exception e) { pendingDownload=null; message("Could not save file. Try Browser."); }
            });
        },200);
    }
    private void showOffline() { progress.setVisibility(View.GONE); offline.setVisibility(View.VISIBLE); }
    private void retry() { offline.setVisibility(View.GONE); if(web.getUrl() == null) web.loadUrl(HOME); else web.reload(); }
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
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] grants) { super.onRequestPermissionsResult(code,permissions,grants); if(code==MEDIA_PERMISSION) grantMedia(); }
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
    @Override public void onBackPressed() { if(fullScreenVideo!=null) closeVideo(); else if(web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override public void onSaveInstanceState(Bundle state) { web.saveState(state); super.onSaveInstanceState(state); }
    @Override protected void onPause() { CookieManager.getInstance().flush(); web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); if(web!=null)web.onResume(); }
    @Override protected void onDestroy() {
        if(mediaRequest!=null)mediaRequest.deny();
        if(fileCallback!=null)fileCallback.onReceiveValue(null);
        web.stopLoading(); ((ViewGroup)web.getParent()).removeView(web); web.destroy(); super.onDestroy();
    }
}
