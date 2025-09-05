// Storage management for the Panorama Tab Groups extension.

/**
 * In-memory cache of group positions, sizes, and colors.  Keys are group IDs (as
 * strings) or the special key 'ungrouped' for ungrouped tabs.  Values
 * are objects with x, y, width, height, and color properties.
 *
 * Example:
 * {
 *   '1': { x: 100, y: 50, width: 250, height: 150, color: '#b3d9ff' },
 *   '2': { x: 400, y: 120, width: 300, height: 200, color: '#f44336' },
 *   'ungrouped': { x: 50, y: 300, width: 250, height: 150, color: '#757575' }
 * }
 */
let groupPositions = {};

/**
 * Loads saved positions from chrome.storage.local
 */
async function loadPositions() {
  groupPositions = (await chrome.storage.local.get('positions')).positions || {};
  return groupPositions;
}

/**
 * Saves positions to chrome.storage.local
 */
async function savePositions() {
  await chrome.storage.local.set({ positions: groupPositions });
}

/**
 * Gets position data for a group
 * @param {string|number} groupId - The group ID
 * @returns {Object|null} Position data or null if not found
 */
function getGroupPosition(groupId) {
  const key = groupId === -1 ? 'ungrouped' : String(groupId);
  return groupPositions[key] || null;
}

/**
 * Sets position data for a group
 * @param {string|number} groupId - The group ID
 * @param {Object} position - Position data with x, y, width, height, color
 */
async function setGroupPosition(groupId, position) {
  const key = groupId === -1 ? 'ungrouped' : String(groupId);
  groupPositions[key] = position;
  await savePositions();
}

/**
 * Removes position data for a group
 * @param {string|number} groupId - The group ID
 */
async function removeGroupPosition(groupId) {
  const key = groupId === -1 ? 'ungrouped' : String(groupId);
  delete groupPositions[key];
  await savePositions();
}