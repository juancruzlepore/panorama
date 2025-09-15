// Panorama view logic for the Panorama Tab Groups extension.
//
// This file defines the interactive panorama page shown when the user
// clicks the extension icon or presses the configured shortcut.  It
// renders all existing tab groups and ungrouped tabs as draggable
// panels, lets you reposition groups on the canvas, drag tabs
// between groups, rename groups and delete groups.  Positions are
// persisted using chrome.storage.local so that your layout is
// restored on subsequent launches.

/**
 * In-memory cache of group positions, sizes, and colors.  Keys are group IDs (as
 * strings) or the special key 'ungrouped' for ungrouped tabs.  Values
 * are objects with x, y, width, height, and color properties.
 *
 * Example:
 * {
 *   '1': { x: 100, y: 50, width: 250, height: 150, color: '#1976d2' },
 *   '2': { x: 400, y: 120, width: 300, height: 200, color: '#f44336' },
 *   'ungrouped': { x: 50, y: 300, width: 250, height: 150, color: '#757575' }
 * }
 */
let groupPositions = {};

// Elements
const workspace = document.getElementById('workspace');
const newGroupBtn = document.getElementById('newGroup');
const refreshBtn = document.getElementById('refresh');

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

// Listen for toolbar actions
newGroupBtn.addEventListener('click', createNewGroup);
refreshBtn.addEventListener('click', () => {
  loadAndRender();
});

// Load positions from storage and draw groups
document.addEventListener('DOMContentLoaded', () => {
  loadAndRender();
});

// Allow dropping tabs on workspace background to create new groups
workspace.addEventListener('dragover', (ev) => {
  // Only allow drop if the event target is the workspace itself (not a child element)
  if (ev.target === workspace) {
    ev.preventDefault();
  }
});

workspace.addEventListener('drop', async (ev) => {
  // Only handle drops on the workspace itself (not on child elements)
  if (ev.target !== workspace) return;
  
  ev.preventDefault();
  const tabId = parseInt(ev.dataTransfer.getData('text/plain'), 10);
  if (Number.isNaN(tabId)) return;

  // Calculate drop position relative to workspace
  const wsRect = workspace.getBoundingClientRect();
  const dropX = ev.clientX - wsRect.left;
  const dropY = ev.clientY - wsRect.top;

  try {
    // Create a new Chrome group with the dropped tab
    const groupId = await chrome.tabs.group({ tabIds: tabId });
    await chrome.tabGroups.update(groupId, { title: 'New Group' });

    // Store the position where the tab was dropped
    groupPositions[String(groupId)] = { 
      x: dropX - 125, // Center the group on the drop point
      y: dropY - 75,
      width: 250, 
      height: 150,
      color: '#b3d9ff'
    };
    await chrome.storage.local.set({ positions: groupPositions });
  } catch (error) {
    console.warn('Tab grouping operation failed:', error);
  }

  // Delay the re-render to allow Chrome to settle
  setTimeout(() => {
    loadAndRender();
  }, 100);
});

/**
 * Loads saved positions from chrome.storage.local and then fetches
 * tab/group information from the browser to render the UI.
 */
async function loadAndRender() {
  groupPositions = (await chrome.storage.local.get('positions')).positions || {};
  await renderGroups();
}

/**
 * Retrieves all groups and their tabs, as well as ungrouped tabs.  The
 * result is an array of objects: { id: number|-1, title: string,
 * collapsed: boolean, tabs: Tab[] }.
 *
 * @returns {Promise<Array<{id:number,title:string,collapsed:boolean,tabs:chrome.tabs.Tab[]}>>}
 */
async function getGroupData() {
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
      tabs
    });
  }
  // Ungrouped tabs
  const ungroupedTabs = await chrome.tabs.query({ groupId: chrome.tabGroups.TAB_GROUP_ID_NONE, windowId });
  if (ungroupedTabs.length > 0) {
    data.push({ id: -1, title: 'Ungrouped', collapsed: false, tabs: ungroupedTabs });
  }
  return data;
}

/**
 * Clears the workspace and re-renders all groups based on current
 * browser state.
 */
async function renderGroups() {
  // Clear existing elements
  workspace.innerHTML = '';
  const groups = await getGroupData();
  
  // Also render any temporary groups that exist in positions but not in Chrome
  const tempGroups = [];
  for (const key of Object.keys(groupPositions)) {
    if (key.startsWith('temp_')) {
      tempGroups.push({
        id: key,
        title: 'New Group',
        collapsed: false,
        tabs: [],
        isTemporary: true
      });
    }
  }
  
  // Combine real groups with temporary groups
  const allGroups = [...groups, ...tempGroups];
  
  // Default offsets for new groups if no stored position exists
  let offsetX = 20;
  let offsetY = 20;
  for (const group of allGroups) {
    const pos = groupPositions[group.id === -1 ? 'ungrouped' : String(group.id)];
    const x = pos ? pos.x : offsetX;
    const y = pos ? pos.y : offsetY;
    const width = pos ? pos.width : 250;
    const height = pos ? pos.height : 150;
    const color = pos ? pos.color : '#b3d9ff';
    if (!pos) {
      // increment offsets for next group
      offsetX += 260;
      if (offsetX > workspace.clientWidth - 220) {
        offsetX = 20;
        offsetY += 180;
      }
    }
    const el = createGroupElement(group, x, y, width, height, color);
    workspace.appendChild(el);
  }
}

/**
 * Creates a DOM element representing a group and sets up its event
 * handlers for dragging, renaming and tab operations.
 *
 * @param {{id:number,title:string,collapsed:boolean,tabs:chrome.tabs.Tab[]}} group The group data.
 * @param {number} x Horizontal position of the group card.
 * @param {number} y Vertical position of the group card.
 * @param {number} width Width of the group card.
 * @param {number} height Height of the group card.
 * @param {string} color Color of the group.
 * @returns {HTMLElement} The constructed group element.
 */
function createGroupElement(group, x, y, width, height, color) {
  const groupDiv = document.createElement('div');
  groupDiv.classList.add('group');
  if (group.collapsed) {
    groupDiv.classList.add('collapsed');
  }
  groupDiv.style.left = x + 'px';
  groupDiv.style.top = y + 'px';
  groupDiv.style.width = width + 'px';
  groupDiv.style.height = height + 'px';
  groupDiv.style.backgroundColor = color;
  groupDiv.style.borderColor = darkenColor(color, 20);

  // Header
  const header = document.createElement('div');
  header.className = 'group-header';
  const titleSpan = document.createElement('span');
  titleSpan.className = 'group-title';
  titleSpan.textContent = group.title;
  header.appendChild(titleSpan);
  const actions = document.createElement('div');
  actions.className = 'group-actions';
  // Rename button
  const renameBtn = document.createElement('button');
  renameBtn.textContent = '✎';
  renameBtn.title = 'Rename group';
  renameBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    startRenaming(groupDiv, group);
  });
  // Color picker
  const colorPicker = document.createElement('input');
  colorPicker.type = 'color';
  colorPicker.className = 'color-picker';
  colorPicker.value = color;
  colorPicker.title = 'Change group color';
  colorPicker.addEventListener('click', (e) => {
    e.stopPropagation();
  });
  colorPicker.addEventListener('change', async (e) => {
    e.stopPropagation();
    const newColor = e.target.value;
    groupDiv.style.backgroundColor = newColor;
    groupDiv.style.borderColor = darkenColor(newColor, 20);
    
    // Update stored color
    const key = group.id === -1 ? 'ungrouped' : String(group.id);
    if (!groupPositions[key]) {
      const rect = groupDiv.getBoundingClientRect();
      const wsRect = workspace.getBoundingClientRect();
      groupPositions[key] = {
        x: rect.left - wsRect.left,
        y: rect.top - wsRect.top,
        width: rect.width,
        height: rect.height,
        color: newColor
      };
    } else {
      groupPositions[key].color = newColor;
    }
    await chrome.storage.local.set({ positions: groupPositions });
    
    // Update Chrome tab group color if it's a real group
    if (group.id !== -1 && !(typeof group.id === 'string' && group.id.startsWith('temp_'))) {
      // Map hex colors to Chrome's color options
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
      const chromeColor = chromeColors[newColor] || 'grey';
      await chrome.tabGroups.update(group.id, { color: chromeColor });
    }
  });
  // Delete button (not for ungrouped)
  const deleteBtn = document.createElement('button');
  deleteBtn.textContent = '🗑';
  deleteBtn.title = 'Delete group';
  deleteBtn.disabled = group.id === -1;
  deleteBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (group.id !== -1) {
      if (typeof group.id === 'string' && group.id.startsWith('temp_')) {
        // For temporary groups, just remove from DOM and storage
        delete groupPositions[group.id];
        await chrome.storage.local.set({ positions: groupPositions });
        groupDiv.remove();
      } else {
        // For real Chrome groups, ungroup tabs
        const tabIds = group.tabs.map((t) => t.id);
        if (tabIds.length > 0) {
          await chrome.tabs.ungroup(tabIds);
        }
        // Remove stored position
        delete groupPositions[String(group.id)];
        await chrome.storage.local.set({ positions: groupPositions });
        loadAndRender();
      }
    }
  });
  actions.appendChild(renameBtn);
  actions.appendChild(colorPicker);
  actions.appendChild(deleteBtn);
  header.appendChild(actions);

  // Focus group on header click (but not during drag)
  let wasDragged = false;
  header.addEventListener('click', async () => {
    if (wasDragged) {
      wasDragged = false;
      return;
    }
    if (group.id !== -1 && !(typeof group.id === 'string' && group.id.startsWith('temp_'))) {
      // Expand this group and collapse others in the current window.
      const window = await chrome.windows.getCurrent();
      const windowId = window.id;
      const groups = await chrome.tabGroups.query({ windowId });
      for (const g of groups) {
        const collapsed = g.id !== group.id;
        await chrome.tabGroups.update(g.id, { collapsed });
      }
    }
    // Activate the first tab in this group (only for real groups with tabs)
    if (group.tabs.length > 0) {
      await chrome.tabs.update(group.tabs[0].id, { active: true });
    }
  });

  groupDiv.appendChild(header);

  // Tabs container
  const tabsDiv = document.createElement('div');
  tabsDiv.className = 'tabs';
  for (const tab of group.tabs) {
    const tabEl = document.createElement('div');
    tabEl.className = 'tab';
    tabEl.draggable = true;
    tabEl.dataset.tabId = tab.id;
    
    // Thumbnail
    const thumbnail = document.createElement('div');
    thumbnail.className = 'thumbnail loading';
    tabEl.appendChild(thumbnail);
    
    // Tab info container
    const tabInfo = document.createElement('div');
    tabInfo.className = 'tab-info';
    
    // Favicon
    const fav = document.createElement('div');
    fav.className = 'favicon';
    if (tab.favIconUrl) {
      fav.style.backgroundImage = `url(${tab.favIconUrl})`;
    }
    tabInfo.appendChild(fav);
    
    // Title
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = tab.title;
    tabInfo.appendChild(title);
    
    tabEl.appendChild(tabInfo);
    
    // Load thumbnail
    loadTabThumbnail(tab.id, thumbnail);
    
    // Handle dragstart
    tabEl.addEventListener('dragstart', (ev) => {
      ev.dataTransfer.setData('text/plain', String(tab.id));
      // small delay to avoid ghost image interfering with pointer events
      setTimeout(() => {
        tabEl.classList.add('dragging');
      }, 0);
    });
    tabEl.addEventListener('dragend', () => {
      tabEl.classList.remove('dragging');
    });
    tabsDiv.appendChild(tabEl);
  }
  groupDiv.appendChild(tabsDiv);

  // Add resize handle
  const resizeHandle = document.createElement('div');
  resizeHandle.className = 'resize-handle';
  groupDiv.appendChild(resizeHandle);

  // Drag over and drop for group
  groupDiv.addEventListener('dragover', (ev) => {
    ev.preventDefault();
  });
  groupDiv.addEventListener('drop', async (ev) => {
    ev.preventDefault();
    const tabId = parseInt(ev.dataTransfer.getData('text/plain'), 10);
    if (Number.isNaN(tabId)) return;
    
    try {
      if (group.id === -1) {
        // Ungroup
        await chrome.tabs.ungroup(tabId);
      } else if (typeof group.id === 'string' && group.id.startsWith('temp_')) {
        // Create a new Chrome group for the temporary group
        const groupId = await chrome.tabs.group({ tabIds: tabId });
        await chrome.tabGroups.update(groupId, { title: group.title });
        
        // Update the stored position to use the real group ID
        const position = groupPositions[group.id];
        delete groupPositions[group.id];
        groupPositions[String(groupId)] = position;
        await chrome.storage.local.set({ positions: groupPositions });
      } else {
        await chrome.tabs.group({ groupId: group.id, tabIds: tabId });
      }
    } catch (error) {
      console.warn('Tab grouping operation failed:', error);
    }
    
    // Delay the re-render to allow Chrome to settle
    setTimeout(() => {
      loadAndRender();
    }, 100);
  });

  // Make group draggable by header
  let isDragging = false;
  let startX, startY, origX, origY;
  header.addEventListener('mousedown', (ev) => {
    isDragging = true;
    wasDragged = false;
    startX = ev.clientX;
    startY = ev.clientY;
    const rect = groupDiv.getBoundingClientRect();
    origX = rect.left;
    origY = rect.top;
    header.style.cursor = 'grabbing';
  });
  document.addEventListener('mousemove', (ev) => {
    if (!isDragging) return;
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    // If we moved more than a few pixels, it's a drag not a click
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      wasDragged = true;
    }
    const newX = origX + dx;
    const newY = origY + dy;
    groupDiv.style.left = newX + 'px';
    groupDiv.style.top = newY + 'px';
  });
  document.addEventListener('mouseup', async () => {
    if (!isDragging) return;
    isDragging = false;
    header.style.cursor = 'grab';
    // Save the new position and size
    const rect = groupDiv.getBoundingClientRect();
    const wsRect = workspace.getBoundingClientRect();
    const relativeX = rect.left - wsRect.left;
    const relativeY = rect.top - wsRect.top;
    const key = group.id === -1 ? 'ungrouped' : String(group.id);
    groupPositions[key] = { 
      x: relativeX, 
      y: relativeY, 
      width: rect.width, 
      height: rect.height,
      color: groupPositions[key]?.color || color
    };
    await chrome.storage.local.set({ positions: groupPositions });
  });

  // Make group resizable by resize handle
  let isResizing = false;
  let resizeStartX, resizeStartY, origWidth, origHeight;
  resizeHandle.addEventListener('mousedown', (ev) => {
    ev.stopPropagation();
    isResizing = true;
    resizeStartX = ev.clientX;
    resizeStartY = ev.clientY;
    const rect = groupDiv.getBoundingClientRect();
    origWidth = rect.width;
    origHeight = rect.height;
    resizeHandle.style.cursor = 'nw-resize';
  });
  document.addEventListener('mousemove', (ev) => {
    if (!isResizing) return;
    const dx = ev.clientX - resizeStartX;
    const dy = ev.clientY - resizeStartY;
    const newWidth = Math.max(200, origWidth + dx);
    const newHeight = Math.max(100, origHeight + dy);
    groupDiv.style.width = newWidth + 'px';
    groupDiv.style.height = newHeight + 'px';
  });
  document.addEventListener('mouseup', async () => {
    if (!isResizing) return;
    isResizing = false;
    resizeHandle.style.cursor = 'nw-resize';
    // Save the new size
    const rect = groupDiv.getBoundingClientRect();
    const wsRect = workspace.getBoundingClientRect();
    const relativeX = rect.left - wsRect.left;
    const relativeY = rect.top - wsRect.top;
    const key = group.id === -1 ? 'ungrouped' : String(group.id);
    groupPositions[key] = { 
      x: relativeX, 
      y: relativeY, 
      width: rect.width, 
      height: rect.height,
      color: groupPositions[key]?.color || color
    };
    await chrome.storage.local.set({ positions: groupPositions });
  });

  return groupDiv;
}

/**
 * Loads a thumbnail for a tab by capturing its visible content.
 * Falls back to favicon if capture fails.
 *
 * @param {number} tabId - The ID of the tab to capture
 * @param {HTMLElement} thumbnailEl - The thumbnail element to update
 */
async function loadTabThumbnail(tabId, thumbnailEl) {
  try {
    // First check if tab is active in its window to capture directly
    const tab = await chrome.tabs.get(tabId);
    let dataUrl = null;
    
    if (tab.active) {
      // Tab is active, capture directly
      dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 50 });
    } else {
      // Tab is not active, temporarily activate it to capture
      const originalActiveTab = await chrome.tabs.query({ active: true, windowId: tab.windowId });
      await chrome.tabs.update(tabId, { active: true });
      
      // Wait a moment for the tab to load
      await new Promise(resolve => setTimeout(resolve, 100));
      
      dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 50 });
      
      // Restore original active tab
      if (originalActiveTab[0]) {
        await chrome.tabs.update(originalActiveTab[0].id, { active: true });
      }
    }
    
    if (dataUrl) {
      thumbnailEl.style.backgroundImage = `url(${dataUrl})`;
      thumbnailEl.classList.remove('loading');
    } else {
      throw new Error('Failed to capture tab');
    }
  } catch (error) {
    console.warn('Failed to capture thumbnail for tab', tabId, error);
    // Fall back to favicon or placeholder
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab && tab.favIconUrl) {
      thumbnailEl.style.backgroundImage = `url(${tab.favIconUrl})`;
      thumbnailEl.style.backgroundSize = '32px 32px';
      thumbnailEl.style.backgroundRepeat = 'no-repeat';
      thumbnailEl.style.backgroundPosition = 'center';
    }
    thumbnailEl.classList.remove('loading');
  }
}

/**
 * Initiates renaming of a group by replacing the title span with an
 * input field.  When editing ends (on blur or Enter), the group title
 * is updated via the Chrome tabGroups API and the view is refreshed.
 *
 * @param {HTMLElement} groupEl The DOM element representing the group.
 * @param {{id:number,title:string,collapsed:boolean,tabs:chrome.tabs.Tab[]}} group The group data.
 */
function startRenaming(groupEl, group) {
  const titleEl = groupEl.querySelector('.group-title');
  if (!titleEl) return;
  const currentTitle = titleEl.textContent;
  const input = document.createElement('input');
  input.type = 'text';
  input.value = currentTitle;
  // Replace span with input
  titleEl.replaceWith(input);
  input.focus();
  input.select();
  const finish = async (save) => {
    const newTitle = input.value.trim();
    input.remove();
    // Restore span
    titleEl.textContent = save && newTitle ? newTitle : currentTitle;
    groupEl.querySelector('.group-header').prepend(titleEl);
    if (save && group.id !== -1 && newTitle !== currentTitle) {
      if (typeof group.id === 'string' && group.id.startsWith('temp_')) {
        // For temporary groups, just update the title in memory (no Chrome API call)
        group.title = newTitle;
      } else {
        await chrome.tabGroups.update(group.id, { title: newTitle });
      }
    }
  };
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      finish(true);
    } else if (ev.key === 'Escape') {
      finish(false);
    }
  });
}

/**
 * Creates a new empty group placeholder in the panorama view only.
 * This creates a visual group that doesn't create a Chrome tab group
 * until tabs are actually dragged into it.
 */
async function createNewGroup() {
  // Generate a unique temporary ID for the new group
  const tempId = 'temp_' + Date.now();
  
  // Find a good position for the new group
  let offsetX = 20;
  let offsetY = 20;
  
  // Check existing positions to avoid overlap
  const existingPositions = Object.values(groupPositions);
  while (existingPositions.some(pos => 
    Math.abs(pos.x - offsetX) < 240 && Math.abs(pos.y - offsetY) < 160)) {
    offsetX += 260;
    if (offsetX > workspace.clientWidth - 220) {
      offsetX = 20;
      offsetY += 180;
    }
  }
  
  // Store position, default size, and color for the temporary group
  groupPositions[tempId] = { x: offsetX, y: offsetY, width: 250, height: 150, color: '#b3d9ff' };
  await chrome.storage.local.set({ positions: groupPositions });
  
  // Create a temporary group object for rendering
  const tempGroup = {
    id: tempId,
    title: 'New Group',
    collapsed: false,
    tabs: [],
    isTemporary: true
  };
  
  // Create and add the group element directly
  const groupEl = createGroupElement(tempGroup, offsetX, offsetY, 250, 150, generateRandomDarkPastelColor());
  workspace.appendChild(groupEl);
}