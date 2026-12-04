// Adding Wolfpack to a phone's home screen. Shared by the root layout
// (server) and the install banner (browser), so it can't be a client file.

/** Fired on window once Chrome's install prompt has been caught. */
export const INSTALL_READY_EVENT = "wp-install-ready";

/** Where "Not now" / "I've added it" is remembered in this browser. */
export const INSTALL_HIDDEN_KEY = "wp-install-hidden";

/**
 * Android browsers announce "this site can be installed" with a
 * beforeinstallprompt event, sometimes before React has loaded. This runs
 * first thing, keeps the event for the Install button, and stops the
 * browser's own small banner (the button replaces it).
 */
export const INSTALL_SCRIPT = `window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__wpInstall=e;window.dispatchEvent(new Event("${INSTALL_READY_EVENT}"))});window.addEventListener("appinstalled",function(){window.__wpInstall=null;window.dispatchEvent(new Event("${INSTALL_READY_EVENT}"))});`;
