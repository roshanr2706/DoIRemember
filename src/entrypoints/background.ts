import { handleBackgroundMessage } from '../lib/ai/background';
import { API_ORIGIN_PATTERN } from '../lib/ai/client';
import { getApiKey } from '../lib/ai/keyStore';
import { routeCommand } from '../lib/commands';
import { isBackgroundMessage, type ContentMessage } from '../lib/messaging';
import { browserLocalStore } from '../lib/storage/store';

export default defineBackground(() => {
  // Clicking the toolbar icon opens the side panel.
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  // Keyboard shortcuts (manifest `commands`) go to the Docs tab they were pressed in.
  // Registered synchronously at startup so the MV3 worker wakes up for them.
  browser.commands.onCommand.addListener((command, tab) => {
    void routeCommand(command, tab, {
      sendToTab: (tabId, msg: ContentMessage) => browser.tabs.sendMessage(tabId, msg),
      getActiveTab: async () =>
        (await browser.tabs.query({ active: true, currentWindow: true }))[0],
    }).then((result) => {
      if (result === 'no-receiver' && tab?.id !== undefined) void flagReload(tab.id);
    });
  });

  // AI check (plan §4). Only our own pages and content scripts may ask.
  browser.runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id || !isBackgroundMessage(msg)) return false;
    void handleBackgroundMessage(msg, {
      getKey: () => getApiKey(browserLocalStore()),
      hasPermission: () => browser.permissions.contains({ origins: [API_ORIGIN_PATTERN] }),
    }).then(sendResponse);
    return true; // reply asynchronously
  });
});

/**
 * The Docs tab was open before the extension was installed or updated, so our
 * content script isn't in it. Show a hint on the toolbar icon for a few seconds.
 */
async function flagReload(tabId: number): Promise<void> {
  await browser.action.setBadgeBackgroundColor({ tabId, color: '#cf222e' });
  await browser.action.setBadgeText({ tabId, text: '!' });
  await browser.action.setTitle({ tabId, title: 'Reload this Google Doc to use DoIRemember' });
  setTimeout(() => {
    void browser.action.setBadgeText({ tabId, text: '' });
    void browser.action.setTitle({ tabId, title: 'Open DoIRemember' });
  }, 6000);
}
