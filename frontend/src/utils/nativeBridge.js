/**
 * Unified Android WebView bridge helper.
 * Prefers modern origin-locked WebViewCompat WebMessageListener (`window.EduStrideNativeBridge`)
 * and falls back gracefully to legacy `@JavascriptInterface` (`window.AndroidNotificationBridge`)
 * on older installed APK builds.
 */
const postNativeMessage = (payload) => {
  if (typeof window === 'undefined') return false;
  if (window.EduStrideNativeBridge && typeof window.EduStrideNativeBridge.postMessage === 'function') {
    try {
      window.EduStrideNativeBridge.postMessage(JSON.stringify(payload));
      return true;
    } catch (err) {
      console.error('EduStrideNativeBridge.postMessage failed:', err);
    }
  }
  return false;
};

export const nativeBridge = {
  setCallActive(active) {
    if (postNativeMessage({ action: 'setCallActive', active: Boolean(active) })) return;
    try {
      if (window.AndroidNotificationBridge?.setCallActive) {
        window.AndroidNotificationBridge.setCallActive(Boolean(active));
      }
    } catch {
      // non-fatal
    }
  },

  showNotification(title, message, tag) {
    if (postNativeMessage({ action: 'showNotification', title, message, tag })) return true;
    try {
      if (window.AndroidNotificationBridge?.showNotification) {
        window.AndroidNotificationBridge.showNotification(title, message, tag);
        return true;
      }
    } catch (err) {
      console.error('Failed to trigger native notification:', err);
    }
    return false;
  },

  registerUserWithToken(email, classLevel, name, socketUrl, authToken) {
    if (postNativeMessage({
      action: 'registerUserWithToken',
      email,
      classLevel,
      name,
      socketUrl,
      authToken
    })) return;
    try {
      if (window.AndroidNotificationBridge?.registerUserWithToken) {
        window.AndroidNotificationBridge.registerUserWithToken(email, classLevel, name, socketUrl, authToken);
      } else if (window.AndroidNotificationBridge?.registerUser) {
        window.AndroidNotificationBridge.registerUser(email, classLevel, name, socketUrl);
      }
    } catch (err) {
      console.error('Failed to register native user:', err);
    }
  },

  logoutUser() {
    if (postNativeMessage({ action: 'logoutUser' })) return;
    try {
      if (window.AndroidNotificationBridge?.logoutUser) {
        window.AndroidNotificationBridge.logoutUser();
      }
    } catch (err) {
      console.error('Failed to logout native user:', err);
    }
  },

  saveBase64Attachment(dataUri, filename, mimeType) {
    if (postNativeMessage({ action: 'saveBase64Attachment', dataUri, filename, mimeType })) return true;
    try {
      if (window.AndroidNotificationBridge?.saveBase64Attachment) {
        window.AndroidNotificationBridge.saveBase64Attachment(dataUri, filename, mimeType);
        return true;
      }
    } catch (err) {
      console.error('Native attachment save failed:', err);
    }
    return false;
  }
};
