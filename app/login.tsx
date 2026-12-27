import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { WebView, WebViewNavigation } from 'react-native-webview';
import { useRouter } from 'expo-router';
import CookieManager from '@react-native-cookies/cookies';
import { saveInstagramCookies } from '../src/services/storage';

const INSTAGRAM_LOGIN_URL = 'https://www.instagram.com/accounts/login/';
const INSTAGRAM_HOME_URL = 'https://www.instagram.com/';

export default function LoginScreen() {
  const [loading, setLoading] = useState(true);
  const [cookiesSaved, setCookiesSaved] = useState(false);
  const webViewRef = useRef<WebView>(null);
  const router = useRouter();

  const extractAndSaveCookies = async () => {
    if (cookiesSaved) return;
    try {
      // Use CookieManager to get ALL cookies including HttpOnly ones (like sessionid)
      const cookies = await CookieManager.get('https://www.instagram.com');
      const cookieParts: string[] = [];
      for (const [name, cookie] of Object.entries(cookies)) {
        cookieParts.push(`${name}=${cookie.value}`);
      }
      const cookieString = cookieParts.join('; ');

      // Verify we got the sessionid (required for authenticated requests)
      if (cookieString.includes('sessionid=')) {
        setCookiesSaved(true);
        await saveInstagramCookies(cookieString);
        Alert.alert('Success', 'Logged in successfully! You can now download from private accounts.', [
          {
            text: 'OK',
            onPress: () => router.back(),
          },
        ]);
      }
    } catch {
      // Silently fail — will retry on next navigation change
    }
  };

  const handleNavigationChange = async (navState: WebViewNavigation) => {
    const { url } = navState;

    // If user successfully logged in and is redirected to home
    if (
      url === INSTAGRAM_HOME_URL ||
      url === 'https://www.instagram.com/' ||
      (url.includes('instagram.com') && !url.includes('/accounts/login'))
    ) {
      await extractAndSaveCookies();
    }
  };

  const handleMessage = async (_event: { nativeEvent: { data: string } }) => {
    // Fallback: also try extracting cookies when WebView sends a message
    await extractAndSaveCookies();
  };

  return (
    <View style={styles.container}>
      {loading && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color="#6C63FF" />
          <Text style={styles.loadingText}>Loading login page...</Text>
        </View>
      )}
      <WebView
        ref={webViewRef}
        source={{ uri: INSTAGRAM_LOGIN_URL }}
        style={styles.webview}
        onLoadEnd={() => setLoading(false)}
        onNavigationStateChange={handleNavigationChange}
        onMessage={handleMessage}
        userAgent="Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        sharedCookiesEnabled
        startInLoadingState
        incognito={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  webview: {
    flex: 1,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000',
  },
  loadingText: {
    color: '#888',
    marginTop: 12,
    fontSize: 14,
  },
});
