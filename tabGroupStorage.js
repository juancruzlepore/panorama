// Tab group storage abstraction module
// This module abstracts tab group operations to allow for different storage backends
// (Chrome native vs. custom local storage)

/**
 * @typedef {Object} TabGroupData
 * @property {number|string} id - Group ID (number for Chrome groups, string for custom groups)
 * @property {string} title - Group title
 * @property {boolean} collapsed - Whether group is collapsed
 * @property {chrome.tabs.Tab[]} tabs - Array of tabs in the group
 * @property {string} [color] - Group color
 */

/**
 * Storage backend interface
 */
class TabGroupStorage {
  /**
   * Get all groups and their tabs for the current window
   * @returns {Promise<TabGroupData[]>}
   */
  async getGroupData() {
    throw new Error('getGroupData must be implemented by subclass');
  }

  /**
   * Create a new tab group
   * @param {number[]} tabIds - Tab IDs to group
   * @param {string} [title] - Group title
   * @param {string} [color] - Group color
   * @returns {Promise<number|string>} Created group ID
   */
  async createGroup(tabIds, title, color) {
    throw new Error('createGroup must be implemented by subclass');
  }

  /**
   * Update a tab group's properties
   * @param {number|string} groupId - Group ID
   * @param {Object} updates - Updates object
   * @param {string} [updates.title] - New title
   * @param {boolean} [updates.collapsed] - New collapsed state
   * @param {string} [updates.color] - New color
   * @returns {Promise<void>}
   */
  async updateGroup(groupId, updates) {
    throw new Error('updateGroup must be implemented by subclass');
  }

  /**
   * Delete/ungroup a tab group
   * @param {number|string} groupId - Group ID
   * @returns {Promise<void>}
   */
  async deleteGroup(groupId) {
    throw new Error('deleteGroup must be implemented by subclass');
  }

  /**
   * Add tabs to a group
   * @param {number|string} groupId - Group ID
   * @param {number[]} tabIds - Tab IDs to add
   * @returns {Promise<void>}
   */
  async addTabsToGroup(groupId, tabIds) {
    throw new Error('addTabsToGroup must be implemented by subclass');
  }

  /**
   * Remove tabs from their group (ungroup)
   * @param {number[]} tabIds - Tab IDs to ungroup
   * @returns {Promise<void>}
   */
  async ungroupTabs(tabIds) {
    throw new Error('ungroupTabs must be implemented by subclass');
  }

  /**
   * Query tab groups with filters
   * @param {Object} [queryInfo] - Query filters
   * @param {number} [queryInfo.windowId] - Window ID
   * @returns {Promise<chrome.tabGroups.TabGroup[]>}
   */
  async queryGroups(queryInfo = {}) {
    throw new Error('queryGroups must be implemented by subclass');
  }
}

/**
 * Chrome native tab groups storage backend
 */
class ChromeTabGroupStorage extends TabGroupStorage {
  async getGroupData() {
    const window = await chrome.windows.getCurrent();
    const windowId = window.id;
    const groups = await chrome.tabGroups.query({ windowId });
    const data = [];

    // Map groups to data objects
    for (const group of groups) {
      const tabs = await chrome.tabs.query({ groupId: group.id, windowId });
      data.push({
        id: group.id,
        title: group.title || 'Group ' + group.id,
        collapsed: group.collapsed,
        color: group.color,
        tabs
      });
    }

    // Ungrouped tabs (excluding the panorama tab itself)
    const ungroupedTabs = await chrome.tabs.query({ 
      groupId: chrome.tabGroups.TAB_GROUP_ID_NONE, 
      windowId 
    });
    const panoramaUrl = chrome.runtime.getURL("panorama.html");
    const filteredUngroupedTabs = ungroupedTabs.filter(tab => 
      !tab.url.startsWith(panoramaUrl)
    );
    
    if (filteredUngroupedTabs.length > 0) {
      data.push({ 
        id: -1, 
        title: 'Ungrouped', 
        collapsed: false, 
        color: 'grey',
        tabs: filteredUngroupedTabs 
      });
    }

    return data;
  }

  async createGroup(tabIds, title, color) {
    const groupId = await chrome.tabs.group({ tabIds });
    const updates = {};
    if (title) updates.title = title;
    if (color) {
      updates.color = color;
    } else {
      // Generate random dark pastel color and map to closest Chrome color
      const randomHexColor = generateRandomDarkPastelColor();
      const chromeColors = {
        '#1976d2': 'blue',
        '#f44336': 'red', 
        '#4caf50': 'green',
        '#ff9800': 'orange',
        '#9c27b0': 'purple',
        '#607d8b': 'grey',
        '#ffeb3b': 'yellow',
        '#e91e63': 'pink'
      };
      
      // Find the closest Chrome color based on hue similarity
      let closestColor = 'grey';
      let minDistance = Infinity;
      
      for (const [hex, chromeName] of Object.entries(chromeColors)) {
        const distance = getColorDistance(randomHexColor, hex);
        if (distance < minDistance) {
          minDistance = distance;
          closestColor = chromeName;
        }
      }
      
      updates.color = closestColor;
    }
    if (Object.keys(updates).length > 0) {
      await chrome.tabGroups.update(groupId, updates);
    }
    return groupId;
  }

  async updateGroup(groupId, updates) {
    if (groupId === -1) return; // Can't update ungrouped
    await chrome.tabGroups.update(groupId, updates);
  }

  async deleteGroup(groupId) {
    if (groupId === -1) return; // Can't delete ungrouped
    
    // Get tabs in the group first
    const window = await chrome.windows.getCurrent();
    const tabs = await chrome.tabs.query({ groupId, windowId: window.id });
    
    if (tabs.length > 0) {
      const tabIds = tabs.map(tab => tab.id);
      await chrome.tabs.ungroup(tabIds);
    }
  }

  async addTabsToGroup(groupId, tabIds) {
    if (groupId === -1) {
      // Ungroup the tabs
      await chrome.tabs.ungroup(tabIds);
    } else {
      // Get the tabs first to check their current groups
      const window = await chrome.windows.getCurrent();
      const allTabs = await chrome.tabs.query({ windowId: window.id });
      
      // For each tab being moved, check if it's leaving a single-tab group
      for (const tabId of tabIds) {
        const tab = allTabs.find(t => t.id === tabId);
        if (tab && tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) {
          // Check if this is the only tab in its current group
          const siblingTabs = allTabs.filter(t => t.groupId === tab.groupId);
          if (siblingTabs.length === 1) {
            // This tab is the only one in its group, so moving it will empty the group
            // Chrome will automatically delete empty groups, so this should work correctly
          }
        }
      }
      
      await chrome.tabs.group({ groupId, tabIds });
    }
  }

  async ungroupTabs(tabIds) {
    await chrome.tabs.ungroup(tabIds);
  }

  async queryGroups(queryInfo = {}) {
    return await chrome.tabGroups.query(queryInfo);
  }
}

/**
 * Custom local storage backend that manages tab visibility
 * Only shows tabs from the currently active group in Chrome's tab bar
 */
class LocalTabGroupStorage extends TabGroupStorage {
  constructor() {
    super();
    this.storageKey = 'panorama_groups';
    this.activeGroupKey = 'panorama_active_group';
    this.hiddenTabsKey = 'panorama_hidden_tabs';
    this.nextGroupId = 1;
  }

  async _loadGroups() {
    const result = await chrome.storage.local.get([this.storageKey]);
    return result[this.storageKey] || {};
  }

  async _saveGroups(groups) {
    await chrome.storage.local.set({ [this.storageKey]: groups });
  }

  async _getActiveGroup() {
    const result = await chrome.storage.local.get([this.activeGroupKey]);
    return result[this.activeGroupKey] || null;
  }

  async _setActiveGroup(groupId) {
    await chrome.storage.local.set({ [this.activeGroupKey]: groupId });
  }

  async _getHiddenTabs() {
    const result = await chrome.storage.local.get([this.hiddenTabsKey]);
    return result[this.hiddenTabsKey] || [];
  }

  async _saveHiddenTabs(hiddenTabs) {
    await chrome.storage.local.set({ [this.hiddenTabsKey]: hiddenTabs });
  }

  async _hideTab(tab) {
    try {
      // Store tab data before hiding
      const hiddenTabs = await this._getHiddenTabs();
      hiddenTabs.push({
        id: tab.id,
        url: tab.url,
        title: tab.title,
        favIconUrl: tab.favIconUrl,
        pinned: tab.pinned
      });
      await this._saveHiddenTabs(hiddenTabs);
      
      // Remove the tab from Chrome
      await chrome.tabs.remove(tab.id);
    } catch (error) {
      console.warn('Failed to hide tab:', error);
    }
  }

  async _showTab(tabData, windowId) {
    try {
      // Restore the tab in Chrome
      const newTab = await chrome.tabs.create({
        url: tabData.url,
        windowId: windowId,
        pinned: tabData.pinned
      });
      
      // Remove from hidden tabs
      const hiddenTabs = await this._getHiddenTabs();
      const updatedHidden = hiddenTabs.filter(t => t.id !== tabData.id);
      await this._saveHiddenTabs(updatedHidden);
      
      return newTab;
    } catch (error) {
      console.warn('Failed to show tab:', error);
      return null;
    }
  }

  async getGroupData() {
    const groups = await this._loadGroups();
    const activeGroupId = await this._getActiveGroup();
    const window = await chrome.windows.getCurrent();
    const windowId = window.id;
    const hiddenTabs = await this._getHiddenTabs();
    
    // Get currently visible tabs (excluding panorama)
    const visibleTabs = await chrome.tabs.query({ windowId });
    const panoramaUrl = chrome.runtime.getURL("panorama.html");
    const filteredVisibleTabs = visibleTabs.filter(tab => !tab.url.startsWith(panoramaUrl));
    
    const data = [];
    
    // Create group data for each stored group
    for (const [groupId, groupInfo] of Object.entries(groups)) {
      const isActive = groupId === activeGroupId;
      const tabs = [];
      
      if (isActive) {
        // Active group gets visible tabs
        tabs.push(...filteredVisibleTabs);
      } else {
        // Inactive groups get their hidden tabs (as mock tab objects)
        for (const tabId of groupInfo.tabIds || []) {
          const hiddenTab = hiddenTabs.find(t => t.id === tabId);
          if (hiddenTab) {
            tabs.push({
              id: hiddenTab.id,
              url: hiddenTab.url,
              title: hiddenTab.title,
              favIconUrl: hiddenTab.favIconUrl,
              pinned: hiddenTab.pinned,
              active: false,
              hidden: true // Mark as hidden for UI
            });
          } else {
            // Tab might not be in hiddenTabs yet - this can happen during drag operations
            // Create a placeholder tab entry
            console.warn(`Tab ${tabId} not found in hidden tabs for group ${groupId}`);
            tabs.push({
              id: tabId,
              url: 'about:blank',
              title: 'Loading...',
              favIconUrl: null,
              pinned: false,
              active: false,
              hidden: true,
              placeholder: true // Mark as placeholder
            });
          }
        }
      }
      
      data.push({
        id: groupId,
        title: groupInfo.title || `Group ${groupId}`,
        collapsed: groupInfo.collapsed || false,
        color: groupInfo.color || generateRandomDarkPastelColor(),
        tabs,
        isActive
      });
    }
    
    // If no groups exist yet, create initial group with all tabs
    if (data.length === 0 && filteredVisibleTabs.length > 0) {
      const initialGroupId = 'group_1';
      const initialGroup = {
        title: 'Main Group',
        collapsed: false,
        color: generateRandomDarkPastelColor(),
        tabIds: filteredVisibleTabs.map(t => t.id)
      };
      
      await this._saveGroups({ [initialGroupId]: initialGroup });
      await this._setActiveGroup(initialGroupId);
      
      data.push({
        id: initialGroupId,
        title: initialGroup.title,
        collapsed: false,
        color: initialGroup.color,
        tabs: filteredVisibleTabs,
        isActive: true
      });
    }
    
    return data;
  }

  async createGroup(tabIds, title, color) {
    const groups = await this._loadGroups();
    const groupId = `group_${Date.now()}`;
    const finalColor = color || generateRandomDarkPastelColor();
    
    console.log('LocalTabGroupStorage.createGroup - Generated color:', finalColor);
    
    groups[groupId] = {
      title: title || `New Group`,
      color: finalColor,
      collapsed: false,
      tabIds: [...tabIds]
    };
    
    await this._saveGroups(groups);
    return groupId;
  }

  async updateGroup(groupId, updates) {
    const groups = await this._loadGroups();
    if (groups[groupId]) {
      Object.assign(groups[groupId], updates);
      await this._saveGroups(groups);
    }
  }

  async deleteGroup(groupId) {
    const groups = await this._loadGroups();
    const activeGroupId = await this._getActiveGroup();
    
    if (groups[groupId]) {
      // If deleting the active group, show all its tabs before deletion
      if (groupId === activeGroupId) {
        // Make another group active if available
        const otherGroupIds = Object.keys(groups).filter(id => id !== groupId);
        if (otherGroupIds.length > 0) {
          await this._switchToGroup(otherGroupIds[0]);
        } else {
          await this._setActiveGroup(null);
        }
      }
      
      delete groups[groupId];
      await this._saveGroups(groups);
    }
  }

  async addTabsToGroup(groupId, tabIds) {
    const groups = await this._loadGroups();
    const activeGroupId = await this._getActiveGroup();
    const groupsToCleanup = [];
    
    // First, remove tabs from their current groups to prevent duplication
    for (const tabId of tabIds) {
      for (const [currentGroupId, groupInfo] of Object.entries(groups)) {
        if (groupInfo.tabIds && groupInfo.tabIds.includes(tabId)) {
          groupInfo.tabIds = groupInfo.tabIds.filter(id => id !== tabId);
          // Track groups that might become empty for cleanup
          if (groupInfo.tabIds.length === 0) {
            groupsToCleanup.push(currentGroupId);
          }
          break;
        }
      }
    }
    
    // Clean up empty groups
    for (const emptyGroupId of groupsToCleanup) {
      delete groups[emptyGroupId];
      // If we deleted the active group, set active to the target group if it exists
      if (emptyGroupId === activeGroupId && groups[groupId]) {
        await this._setActiveGroup(groupId);
      }
    }
    
    if (!groups[groupId]) {
      // Create group if it doesn't exist
      groups[groupId] = {
        title: `Group ${groupId}`,
        color: generateRandomDarkPastelColor(),
        collapsed: false,
        tabIds: []
      };
    }
    
    // Add tabs to target group
    groups[groupId].tabIds = groups[groupId].tabIds || [];
    groups[groupId].tabIds.push(...tabIds);
    
    // If moving to inactive group, hide the tabs
    const currentActiveGroupId = await this._getActiveGroup(); // Re-fetch in case it changed
    if (groupId !== currentActiveGroupId) {
      const window = await chrome.windows.getCurrent();
      const tabs = await chrome.tabs.query({ windowId: window.id });
      
      for (const tabId of tabIds) {
        const tab = tabs.find(t => t.id === tabId);
        if (tab) {
          await this._hideTab(tab);
        }
      }
    }
    
    await this._saveGroups(groups);
  }

  async ungroupTabs(tabIds) {
    const groups = await this._loadGroups();
    const groupsToCleanup = [];
    
    // Remove tabs from all groups and track empty groups
    for (const [groupId, groupInfo] of Object.entries(groups)) {
      if (groupInfo.tabIds) {
        const originalLength = groupInfo.tabIds.length;
        groupInfo.tabIds = groupInfo.tabIds.filter(id => !tabIds.includes(id));
        
        // If the group became empty, mark it for cleanup
        if (originalLength > 0 && groupInfo.tabIds.length === 0) {
          groupsToCleanup.push(groupId);
        }
      }
    }
    
    // Clean up empty groups
    for (const emptyGroupId of groupsToCleanup) {
      delete groups[emptyGroupId];
    }
    
    // If we deleted the active group, clear the active group
    const activeGroupId = await this._getActiveGroup();
    if (groupsToCleanup.includes(activeGroupId)) {
      await this._setActiveGroup(null);
    }
    
    await this._saveGroups(groups);
  }

  async queryGroups(queryInfo = {}) {
    const groups = await this._loadGroups();
    return Object.entries(groups).map(([id, info]) => ({
      id,
      title: info.title,
      color: info.color,
      collapsed: info.collapsed
    }));
  }

  async _switchToGroup(groupId, focusTabId = null) {
    const groups = await this._loadGroups();
    const currentActiveId = await this._getActiveGroup();
    
    if (groupId === currentActiveId) {
      // Already active, just focus the specific tab if requested
      if (focusTabId) {
        try {
          await chrome.tabs.update(focusTabId, { active: true });
        } catch (error) {
          console.warn('Failed to focus tab:', error);
        }
      }
      return;
    }
    
    const window = await chrome.windows.getCurrent();
    const windowId = window.id;
    const panoramaUrl = chrome.runtime.getURL("panorama.html");
    
    // Hide current group's tabs
    if (currentActiveId && groups[currentActiveId]) {
      const currentTabs = await chrome.tabs.query({ windowId });
      const tabsToHide = currentTabs.filter(tab => !tab.url.startsWith(panoramaUrl));
      
      // Update current group's tab IDs
      groups[currentActiveId].tabIds = tabsToHide.map(t => t.id);
      
      // Hide all tabs from current group
      for (const tab of tabsToHide) {
        await this._hideTab(tab);
      }
    }
    
    // Show new group's tabs and track the tab we want to focus
    let tabToFocus = null;
    if (groups[groupId] && groups[groupId].tabIds) {
      const hiddenTabs = await this._getHiddenTabs();
      
      for (const tabId of groups[groupId].tabIds) {
        const hiddenTab = hiddenTabs.find(t => t.id === tabId);
        if (hiddenTab) {
          const newTab = await this._showTab(hiddenTab, windowId);
          
          // If this is the tab we want to focus, remember the new tab
          if (focusTabId && tabId === focusTabId && newTab) {
            tabToFocus = newTab;
          }
        }
      }
    }
    
    await this._setActiveGroup(groupId);
    await this._saveGroups(groups);
    
    // Focus the specific tab if requested
    if (tabToFocus) {
      try {
        await chrome.tabs.update(tabToFocus.id, { active: true });
      } catch (error) {
        console.warn('Failed to focus restored tab:', error);
      }
    }
  }

  // Public method to switch groups
  async switchToGroup(groupId, focusTabId = null) {
    await this._switchToGroup(groupId, focusTabId);
  }

  // Move a tab to a new group (removes it from current group first)
  async moveTabToNewGroup(tabId, newGroupTitle = 'New Group', newGroupColor = generateRandomDarkPastelColor()) {
    const groups = await this._loadGroups();
    
    // Try to get tab info from visible tabs first
    const window = await chrome.windows.getCurrent();
    const visibleTabs = await chrome.tabs.query({ windowId: window.id });
    let tab = visibleTabs.find(t => t.id === tabId);
    
    // If not found in visible tabs, check hidden tabs
    let isHiddenTab = false;
    if (!tab) {
      const hiddenTabs = await this._getHiddenTabs();
      const hiddenTabData = hiddenTabs.find(t => t.id === tabId);
      if (hiddenTabData) {
        tab = {
          id: hiddenTabData.id,
          url: hiddenTabData.url,
          title: hiddenTabData.title,
          favIconUrl: hiddenTabData.favIconUrl,
          pinned: hiddenTabData.pinned
        };
        isHiddenTab = true;
      }
    }
    
    if (!tab) {
      console.warn(`Tab ${tabId} not found in visible or hidden tabs when trying to move to new group`);
      return null;
    }
    
    // Remove tab from its current group
    for (const groupInfo of Object.values(groups)) {
      if (groupInfo.tabIds && groupInfo.tabIds.includes(tabId)) {
        groupInfo.tabIds = groupInfo.tabIds.filter(id => id !== tabId);
        break;
      }
    }
    
    // Create new group with the tab
    const newGroupId = `group_${Date.now()}`;
    groups[newGroupId] = {
      title: newGroupTitle,
      color: newGroupColor,
      collapsed: false,
      tabIds: [tabId]
    };
    
    await this._saveGroups(groups);
    
    // Handle the tab based on whether it was visible or hidden
    if (isHiddenTab) {
      // Tab was already hidden, just ensure it stays in the hidden tabs list
      // (it should already be there since we found it there)
      console.log(`Moved hidden tab ${tabId} to new group ${newGroupId}`);
    } else {
      // Tab was visible, now hide it since the new group is not active
      await this._hideTab(tab);
    }
    
    return newGroupId;
  }
}

// Singleton storage instance
let storageInstance = null;

/**
 * Get the current tab group storage instance
 * @returns {TabGroupStorage}
 */
function getTabGroupStorage() {
  if (!storageInstance) {
    // Default to local storage for focused tab management
    storageInstance = new LocalTabGroupStorage();
  }
  console.log('getTabGroupStorage - Using:', storageInstance.constructor.name);
  return storageInstance;
}

/**
 * Set the tab group storage backend
 * @param {'chrome'|'local'} backend - Storage backend to use
 */
function setTabGroupStorageBackend(backend) {
  switch (backend) {
    case 'chrome':
      storageInstance = new ChromeTabGroupStorage();
      break;
    case 'local':
      storageInstance = new LocalTabGroupStorage();
      break;
    default:
      throw new Error(`Unknown storage backend: ${backend}`);
  }
}

// Export the classes and functions
if (typeof module !== 'undefined' && module.exports) {
  // Node.js environment
  module.exports = {
    TabGroupStorage,
    ChromeTabGroupStorage,
    LocalTabGroupStorage,
    getTabGroupStorage,
    setTabGroupStorageBackend
  };
} else {
  // Browser environment - make available globally
  window.TabGroupStorage = TabGroupStorage;
  window.ChromeTabGroupStorage = ChromeTabGroupStorage;
  window.LocalTabGroupStorage = LocalTabGroupStorage;
  window.getTabGroupStorage = getTabGroupStorage;
  window.setTabGroupStorageBackend = setTabGroupStorageBackend;
}