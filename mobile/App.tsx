import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Platform, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import WebView, { type WebViewNavigation } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

const HOME = 'https://chat.shabddtechnology.in/';
const TRUSTED_HOST = 'chat.shabddtechnology.in';
const MOBILE_OVERVIEW_FIX = `
  (function () {









  
    var style = document.getElementById('teamworkspace-mobile-overview-fix');
    if (!style) {
      style = document.createElement('style');
      style.id = 'teamworkspace-mobile-overview-fix';
      style.textContent = '@media (max-width: 860px) { .workspace-shell .workspace-overview { padding-top: 10px !important; } .workspace-shell .wo-heading { margin-bottom: 12px !important; } }';
      document.head.appendChild(style);
    }
  })();
  true;
`;

function isTrusted(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname === TRUSTED_HOST;
  } catch {
    return false;
  }
}

export default function App() {
  const webView = useRef<WebView<any>>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const goBack = useCallback(() => {
    if (canGoBack) {
      webView.current?.goBack();
      return true;
    }
    return false;
  }, [canGoBack]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => subscription.remove();
  }, [goBack]);

  useEffect(() => {
    if (!loading) return;
    const timeout = setTimeout(() => setLoading(false), 10000);
    return () => clearTimeout(timeout);
  }, [loading]);

  function navigationChanged(event: WebViewNavigation) {
    setCanGoBack(event.canGoBack);
    setLoading(false);
    setFailed(false);
  }

  function openExternal(url: string) {
    void Linking.openURL(url).catch(() => undefined);
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <View style={styles.container}>
        <WebView<any>
          ref={webView}
          source={{ uri: HOME }}
          style={styles.webView}
          originWhitelist={['https://*']}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          setSupportMultipleWindows={false}
          injectedJavaScriptBeforeContentLoaded={MOBILE_OVERVIEW_FIX}
          onNavigationStateChange={navigationChanged}
          onShouldStartLoadWithRequest={(request: ShouldStartLoadRequest) => {
            if (isTrusted(request.url)) return true;
            openExternal(request.url);
            return false;
          }}
          onLoadStart={() => { setLoading(true); setFailed(false); }}
          onLoadEnd={() => setLoading(false)}
          onError={() => { setLoading(false); setFailed(true); }}
        />

        {loading && <View style={styles.loading} pointerEvents="none"><Text style={styles.loadingText}>Loading TeamWorkspace…</Text></View>}
        {failed && <View style={styles.errorPanel}>
          <Text style={styles.errorTitle}>TeamWorkspace is unavailable</Text>
          <Text style={styles.errorText}>Check your internet connection and try again.</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => webView.current?.reload()}><Text style={styles.retryText}>Retry</Text></TouchableOpacity>
        </View>}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#172033' },
  container: { flex: 1, backgroundColor: '#fff' },
  webView: { flex: 1 },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#172033' },
  loadingText: { color: '#fff', fontSize: 16 },
  errorPanel: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 28, backgroundColor: '#172033' },
  errorTitle: { color: '#fff', fontSize: 20, fontWeight: '700', textAlign: 'center' },
  errorText: { color: '#d6dbe6', fontSize: 15, marginTop: 10, textAlign: 'center' },
  retryButton: { backgroundColor: '#fff', borderRadius: 10, marginTop: 22, paddingHorizontal: 24, paddingVertical: 12 },
  retryText: { color: '#172033', fontSize: 15, fontWeight: '700' },
});
