// Utility functions for the Panorama Tab Groups extension.

/**
 * Utility function to darken a hex color by a percentage
 * @param {string} hex - The hex color (e.g., '#ff0000')
 * @param {number} percent - The percentage to darken (e.g., 20 for 20%)
 * @returns {string} The darkened hex color
 */
function darkenColor(hex, percent) {
  const num = parseInt(hex.slice(1), 16);
  const amt = Math.round(2.55 * percent);
  const R = (num >> 16) - amt;
  const G = (num >> 8 & 0x00FF) - amt;
  const B = (num & 0x0000FF) - amt;
  return '#' + (0x1000000 + (R < 255 ? R < 1 ? 0 : R : 255) * 0x10000 +
    (G < 255 ? G < 1 ? 0 : G : 255) * 0x100 +
    (B < 255 ? B < 1 ? 0 : B : 255)).toString(16).slice(1);
}

/**
 * Calculates the luminance of a color
 * @param {string} hex - The hex color (e.g., '#ff0000')
 * @returns {number} Luminance value between 0 and 1
 */
function getLuminance(hex) {
  const num = parseInt(hex.slice(1), 16);
  const r = (num >> 16) / 255;
  const g = ((num >> 8) & 0x00FF) / 255;
  const b = (num & 0x0000FF) / 255;
  
  // Apply gamma correction
  const sRGB = [r, g, b].map(c => {
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  
  // Calculate luminance using the formula
  return 0.2126 * sRGB[0] + 0.7152 * sRGB[1] + 0.0722 * sRGB[2];
}

/**
 * Determines the best text color (black or white) for readability on a background
 * @param {string} backgroundColor - The background hex color
 * @returns {string} Either '#000000' or '#ffffff'
 */
function getReadableTextColor(backgroundColor) {
  const luminance = getLuminance(backgroundColor);
  // Use white text for dark backgrounds, black text for light backgrounds
  return luminance > 0.5 ? '#000000' : '#ffffff';
}

/**
 * Tab time tracking utilities
 */

/**
 * In-memory cache of tab activity times
 * Structure: { tabId: { lastActiveTime: timestamp, totalActiveTime: milliseconds } }
 */
let tabActivityTimes = {};

/**
 * Loads tab activity data from chrome storage
 */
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

/**
 * Saves tab activity data to chrome storage
 */
async function saveTabActivityData() {
  try {
    await chrome.storage.local.set({ tabActivityTimes });
  } catch (error) {
    console.warn('Failed to save tab activity data:', error);
  }
}

/**
 * Updates the last active time for a tab
 * @param {number} tabId - The tab ID
 */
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

/**
 * Gets the time since a tab was last active
 * @param {number} tabId - The tab ID
 * @returns {number} Milliseconds since last active, or 0 if never tracked
 */
function getTimeSinceLastActive(tabId) {
  if (!tabActivityTimes[tabId]) {
    return 0;
  }
  return Date.now() - tabActivityTimes[tabId].lastActiveTime;
}

/**
 * Gets formatted time since last active
 * @param {number} tabId - The tab ID
 * @returns {string} Human readable time format
 */
function getFormattedTimeSinceActive(tabId) {
  const timeSince = getTimeSinceLastActive(tabId);
  if (timeSince === 0) return 'Never';
  
  const seconds = Math.floor(timeSince / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  
  if (days > 0) return `${days}d ago`;
  if (hours > 0) return `${hours}h ago`;
  if (minutes > 0) return `${minutes}m ago`;
  return `${seconds}s ago`;
}

/**
 * Removes tracking data for a tab (cleanup when tab is closed)
 * @param {number} tabId - The tab ID
 */
async function removeTabActivityData(tabId) {
  if (tabActivityTimes[tabId]) {
    delete tabActivityTimes[tabId];
    await saveTabActivityData();
  }
}