const CSS = ['src/page.css'];
const JS = ['src/anchor.js', 'src/dark.js', 'src/ui.js', 'src/sketch.js', 'src/content.js'];

async function tell(tab, type) {
  if (!tab?.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type });
  } catch {
    // The tab was open before the extension was installed or reloaded.
    try {
      await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: CSS });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: JS });
      await chrome.tabs.sendMessage(tab.id, { type });
    } catch {
      // Chrome does not let extensions run here (chrome:// pages, the Web Store).
      chrome.action.setBadgeBackgroundColor({ color: '#8a8a8a' });
      chrome.action.setBadgeText({ tabId: tab.id, text: 'off' });
      chrome.action.setTitle({ tabId: tab.id, title: 'Chrome does not allow extensions on this page' });
    }
  }
}

chrome.action.onClicked.addListener((tab) => tell(tab, 'dock'));
chrome.commands.onCommand.addListener((command, tab) => tell(tab, command));
