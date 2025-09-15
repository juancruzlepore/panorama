/*
 * Background service worker for the Panorama Tab Groups extension.
 *
 * This script listens for keyboard shortcut commands to switch between
 * tab groups, maintains the index of the currently active group, and
 * exposes helper functions that can be called from the panorama view
 * via message passing (if needed in future enhancements).
 */

// Tab activity tracking utilities (inline to avoid import issues in service worker)
let tabActivityTimes = {};

// Color generation utilities (inline to avoid import issues in service worker)
function generateRandomDarkPastelColor() {
  // Define HSL ranges for dark pastel colors
  // Hue: 0-360 (full spectrum)
  // Saturation: 30-60% (moderate saturation for pastel effect)
  // Lightness: 25-45% (dark range)
  
  const hue = Math.floor(Math.random() * 360);
  const saturation = Math.floor(Math.random() * 30) + 30; // 30-60%
  const lightness = Math.floor(Math.random() * 20) + 25;  // 25-45%
  
  return hslToHex(hue, saturation, lightness);
}

function hslToHex(h, s, l) {
  s /= 100;
  l /= 100;
  
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h / 60) % 2 - 1));
  const m = l - c / 2;
  
  let r = 0, g = 0, b = 0;
  
  if (0 <= h && h < 60) {
    r = c; g = x; b = 0;
  } else if (60 <= h && h < 120) {
    r = x; g = c; b = 0;
  } else if (120 <= h && h < 180) {
    r = 0; g = c; b = x;
  } else if (180 <= h && h < 240) {
    r = 0; g = x; b = c;
  } else if (240 <= h && h < 300) {
    r = x; g = 0; b = c;
  } else if (300 <= h && h < 360) {
    r = c; g = 0; b = x;
  }
  
  r = Math.round((r + m) * 255);
  g = Math.round((g + m) * 255);
  b = Math.round((b + m) * 255);
  
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

async function loadTabActivityData() {
  try {
    const result = await chrome.storage.local.get('tabActivityTimes');
    tabActivityTimes = result.tabActivityTimes || {};
    return tabActivityTimes;
  } catch (error) {
    console.warn('Failed to load tab activity data:', error);
    return {};
  }
}

async function saveTabActivityData() {
  try {
    await chrome.storage.local.set({ tabActivityTimes });
  } catch (error) {
    console.warn('Failed to save tab activity data:', error);
  }
}

async function updateTabActiveTime(tabId) {
  if (!tabActivityTimes[tabId]) {
    tabActivityTimes[tabId] = {
      lastActiveTime: Date.now(),
      totalActiveTime: 0
    };
  } else {
    tabActivityTimes[tabId].lastActiveTime = Date.now();
  }
  await saveTabActivityData();
}

async function removeTabActivityData(tabId) {
  if (tabActivityTimes[tabId]) {
    delete tabActivityTimes[tabId];
    await saveTabActivityData();
  }
}

// Keep track of the current group index in this window.  Because tab
// group IDs are only unique per session and per window, we maintain
// this index separately for each window.  Using a Map keyed by window
// ID allows us to remember the last-used group per window.
const groupIndices = new Map();

/**
 * Retrieves a list of all tab groups in the specified window.  If no
 * window is specified, the current window is used.
 *
 * @param {number} [windowId] The ID of the window whose groups should be returned.
 * @returns {Promise<chrome.tabGroups.TabGroup[]>} A promise resolving to
 *          an array of tab groups.
 */
// Note: This function is kept for backward compatibility
// but should eventually be replaced by the storage abstraction
async function getGroups(windowId) {
  const queryInfo = {};
  if (windowId !== undefined) {
    queryInfo.windowId = windowId;
  }
  return await chrome.tabGroups.query(queryInfo);
}

/**
 * Collapses all tab groups except the one with the given ID.  Expands
 * the target group so that its tabs become visible.
 *
 * @param {number} windowId The window containing the groups.
 * @param {number} targetGroupId The ID of the group to expand.
 */
// Note: This function is kept for backward compatibility
// but should eventually be replaced by the storage abstraction
async function focusGroup(windowId, targetGroupId) {
  const groups = await getGroups(windowId);
  for (const group of groups) {
    const collapsed = group.id !== targetGroupId;
    await chrome.tabGroups.update(group.id, { collapsed });
  }
  // Activate the first tab in the group so the user is taken there.
  const tabs = await chrome.tabs.query({ groupId: targetGroupId, windowId });
  if (tabs.length > 0) {
    await chrome.tabs.update(tabs[0].id, { active: true });
  }
}

/**
 * Switches to a different group based on an offset from the current
 * group index.  A positive offset moves forward and a negative
 * offset moves backward through the list of groups.  When the end
 * (or beginning) is reached, the selection wraps around.
 *
 * @param {number} offset The number of positions to move, positive or negative.
 */
async function switchGroup(offset) {
  // Find the currently focused window.  Commands are always sent from
  // the active window, so we can use windows.WINDOW_ID_CURRENT.
  const window = await chrome.windows.getCurrent();
  const windowId = window.id;
  const groups = await getGroups(windowId);
  if (groups.length === 0) {
    return;
  }
  let index = groupIndices.get(windowId) ?? 0;
  index = (index + offset + groups.length) % groups.length;
  groupIndices.set(windowId, index);
  const groupId = groups[index].id;
  await focusGroup(windowId, groupId);
}

// Listen for keyboard shortcut commands defined in manifest.json.
chrome.commands.onCommand.addListener((command) => {
  if (command === "next-group") {
    switchGroup(1);
  } else if (command === "prev-group") {
    switchGroup(-1);
  }
});

// When the active tab changes, record its group as the current
// group for that window.  This keeps the index in sync when the
// user clicks a tab outside of the panorama view or uses built-in UI.
// Also track tab activity time and capture thumbnail.
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  const tab = await chrome.tabs.get(tabId);
  
  // Update tab activity tracking
  await updateTabActiveTime(tabId);
  
  // Capture thumbnail for the newly active tab (opportunistically)
  await captureActiveTabThumbnail(tabId, windowId);
  
  if (tab.groupId && tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) {
    const groups = await getGroups(windowId);
    const index = groups.findIndex((g) => g.id === tab.groupId);
    if (index !== -1) {
      groupIndices.set(windowId, index);
    }
  }
});
// background.js (MV3 service worker)

// Open the panorama view in a new tab when the toolbar icon is clicked
chrome.action.onClicked.addListener(async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL("panorama.html") });
});

// Keyboard shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  if (command === "open_panorama") {
    await chrome.tabs.create({ url: chrome.runtime.getURL("panorama.html") });
    return;
  }

  // Next/prev group switching logic
  if (command === "switch_next_group" || command === "switch_prev_group") {
    const [win] = await chrome.windows.getAll({ populate: false, windowTypes: ["normal"] });
    if (!win) return;

    const groups = await chrome.tabGroups.query({ windowId: win.id });
    if (groups.length === 0) return;

    // find index of currently expanded group
    const expanded = groups.filter(g => !g.collapsed);
    let idx = expanded.length ? groups.findIndex(g => g.id === expanded[0].id)
                              : 0;

    idx = command === "switch_next_group"
      ? (idx + 1) % groups.length
      : (idx - 1 + groups.length) % groups.length;

    // collapse others and expand target
    for (const g of groups) {
      await chrome.tabGroups.update(g.id, { collapsed: g.id !== groups[idx].id });
    }

    // focus a tab in the target group
    const tabs = await chrome.tabs.query({ groupId: groups[idx].id });
    if (tabs.length) await chrome.tabs.update(tabs[0].id, { active: true });
  }
});

// Import tab group storage for new tab handling
// Note: We'll import this dynamically since service workers have different module handling

// Handle new tabs by adding them to the active group
chrome.tabs.onCreated.addListener(async (tab) => {
  // Skip if it's the panorama tab
  const panoramaUrl = chrome.runtime.getURL("panorama.html");
  if (tab.url && tab.url.startsWith(panoramaUrl)) return;
  
  try {
    // Get active group from storage
    const result = await chrome.storage.local.get(['panorama_active_group', 'panorama_groups']);
    const activeGroupId = result.panorama_active_group;
    const groups = result.panorama_groups || {};
    
    if (activeGroupId && groups[activeGroupId]) {
      // Add the new tab to the active group
      groups[activeGroupId].tabIds = groups[activeGroupId].tabIds || [];
      groups[activeGroupId].tabIds.push(tab.id);
      await chrome.storage.local.set({ panorama_groups: groups });
    } else if (Object.keys(groups).length === 0) {
      // No groups exist yet, create initial group
      const initialGroupId = 'group_1';
      const initialGroup = {
        title: 'Main Group',
        collapsed: false,
        color: generateRandomDarkPastelColor(),
        tabIds: [tab.id]
      };
      await chrome.storage.local.set({ 
        panorama_groups: { [initialGroupId]: initialGroup },
        panorama_active_group: initialGroupId
      });
    }
  } catch (error) {
    console.warn('Failed to assign new tab to active group:', error);
  }
});

// Clean up tab activity data and thumbnails when tabs are removed
chrome.tabs.onRemoved.addListener(async (tabId) => {
  await removeTabActivityData(tabId);
  // Clean up stored thumbnail
  await removeStoredThumbnail(tabId);
});

// Capture thumbnail when a tab finishes loading (and if it's active)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.active) {
    await captureActiveTabThumbnail(tabId, tab.windowId);
  }
});

/**
 * Opportunistically captures thumbnails for active tabs
 * @param {number} tabId - The tab ID
 * @param {number} windowId - The window ID
 */
async function captureActiveTabThumbnail(tabId, windowId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab && tab.active && tab.status === 'complete') {
      const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { 
        format: 'jpeg', 
        quality: 30
      });
      
      if (dataUrl) {
        // Store persistently
        await storeThumbnailPersistently(tabId, dataUrl);
      }
    }
  } catch (error) {
    console.warn('Failed to capture active tab thumbnail:', error);
  }
}

/**
 * Stores a thumbnail persistently in Chrome storage
 * @param {number} tabId - The tab ID
 * @param {string} dataUrl - The thumbnail data URL
 */
async function storeThumbnailPersistently(tabId, dataUrl) {
  try {
    await chrome.storage.local.set({
      [`thumbnail_${tabId}`]: {
        data: dataUrl,
        timestamp: Date.now()
      }
    });
  } catch (error) {
    console.warn('Failed to store thumbnail for tab', tabId, error);
  }
}

/**
 * Removes stored thumbnail for a tab
 * @param {number} tabId - The tab ID
 */
async function removeStoredThumbnail(tabId) {
  try {
    await chrome.storage.local.remove([`thumbnail_${tabId}`]);
  } catch (error) {
    console.warn('Failed to remove stored thumbnail for tab', tabId, error);
  }
}

// Initialize tab activity data on startup
(async function initializeTabTracking() {
  await loadTabActivityData();
  
  // Track currently active tabs on startup
  try {
    const windows = await chrome.windows.getAll({ populate: true });
    for (const window of windows) {
      for (const tab of window.tabs) {
        if (tab.active) {
          await updateTabActiveTime(tab.id);
        }
      }
    }
  } catch (error) {
    console.warn('Failed to initialize tab tracking on startup:', error);
  }
})();

// Note: This file can be updated to use the tab group storage abstraction
// (tabGroupStorage.js) when replacing direct Chrome API calls with the
// abstraction layer for consistency with the frontend code.
