// Group management functions for the Panorama Tab Groups extension.

/**
 * Retrieves all groups and their tabs, as well as ungrouped tabs.  The
 * result is an array of objects: { id: number|-1, title: string,
 * collapsed: boolean, tabs: Tab[] }.
 *
 * @returns {Promise<Array<{id:number,title:string,collapsed:boolean,tabs:chrome.tabs.Tab[]}>>}
 */
async function getGroupData() {
  const storage = getTabGroupStorage();
  return await storage.getGroupData();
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
  groupDiv.dataset.groupId = group.id; // Add group ID for identification
  if (group.collapsed) {
    groupDiv.classList.add('collapsed');
  }
  // Add active/inactive classes for local storage
  if (group.isActive !== undefined) {
    groupDiv.classList.add(group.isActive ? 'active' : 'inactive');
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
  
  // Add double-click to edit functionality
  titleSpan.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    startRenaming(groupDiv, group);
  });
  
  header.appendChild(titleSpan);
  const actions = document.createElement('div');
  actions.className = 'group-actions';
  
  // Apply header styling to match group color
  updateHeaderColors(header, color);
  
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
    
    // Update header colors to match new group color
    updateHeaderColors(header, newColor);
    
    // Update stored color
    let position = getGroupPosition(group.id);
    if (!position) {
      const rect = groupDiv.getBoundingClientRect();
      const wsRect = workspace.getBoundingClientRect();
      position = {
        x: rect.left - wsRect.left,
        y: rect.top - wsRect.top,
        width: rect.width,
        height: rect.height,
        color: newColor
      };
    } else {
      position = { ...position, color: newColor };
    }
    await setGroupPosition(group.id, position);
    
    // Update group color via storage abstraction
    if (group.id !== -1 && !(typeof group.id === 'string' && group.id.startsWith('temp_'))) {
      const storage = getTabGroupStorage();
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
      await storage.updateGroup(group.id, { color: chromeColor });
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
        await removeGroupPosition(group.id);
        groupDiv.remove();
      } else {
        // For real Chrome groups, delete the group
        const storage = getTabGroupStorage();
        await storage.deleteGroup(group.id);
        // Remove stored position
        await removeGroupPosition(group.id);
        await saveCurrentGroupStates();
        renderGroups();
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
    
    const storage = getTabGroupStorage();
    
    // Handle local storage group switching
    if (storage instanceof LocalTabGroupStorage) {
      if (group.id !== -1 && !group.isActive) {
        await storage.switchToGroup(group.id);
        // Close the Panorama tab after switching
        await closePanoramaTab();
        return;
      }
    } else {
      // Chrome storage behavior
      if (group.id !== -1 && !(typeof group.id === 'string' && group.id.startsWith('temp_'))) {
        // Expand this group and collapse others in the current window.
        const window = await chrome.windows.getCurrent();
        const windowId = window.id;
        const groups = await storage.queryGroups({ windowId });
        for (const g of groups) {
          const collapsed = g.id !== group.id;
          await storage.updateGroup(g.id, { collapsed });
        }
      }
    }
    
    // Activate the first tab in this group (only for real groups with tabs)
    if (group.tabs.length > 0 && !group.tabs[0].hidden) {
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
    if (tab.hidden) {
      tabEl.classList.add('hidden');
    }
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
    
    // Add time overlay (initially hidden)
    const timeOverlay = document.createElement('div');
    timeOverlay.className = 'time-overlay';
    tabEl.appendChild(timeOverlay);
    
    // Load thumbnail lazily (on hover) to prevent aggressive tab switching
    // Load thumbnails for all tabs (including hidden ones) since they're stored persistently
    loadTabThumbnail(tab.id, thumbnail, false);
    
    // Track drag state for this tab
    let tabWasDragged = false;
    let dragStartX = 0;
    let dragStartY = 0;

    // Handle mousedown to track potential drag
    tabEl.addEventListener('mousedown', (ev) => {
      tabWasDragged = false;
      dragStartX = ev.clientX;
      dragStartY = ev.clientY;
    });

    // Handle mousemove to detect if we're dragging
    tabEl.addEventListener('mousemove', (ev) => {
      if (ev.buttons === 1) { // Left mouse button is pressed
        const dx = Math.abs(ev.clientX - dragStartX);
        const dy = Math.abs(ev.clientY - dragStartY);
        if (dx > 3 || dy > 3) { // Movement threshold
          tabWasDragged = true;
        }
      }
    });

    // Handle click to focus tab (only if not dragged)
    tabEl.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      
      // Don't focus if this was a drag operation
      if (tabWasDragged) {
        tabWasDragged = false;
        return;
      }
      
      try {
        const storage = getTabGroupStorage();
        
        // Handle local storage
        if (storage instanceof LocalTabGroupStorage) {
          if (tab.hidden && !group.isActive) {
            // Switch to group and focus the specific tab that was clicked
            await storage.switchToGroup(group.id, tab.id);
          } else if (!tab.hidden) {
            // Activate the visible tab
            await chrome.tabs.update(tab.id, { active: true });
          }
          // Track tab activity
          await updateTabActiveTime(tab.id);
          // Close Panorama tab after any tab interaction in local storage mode
          await closePanoramaTab();
          return;
        } else {
          // Chrome storage behavior
          if (group.id !== -1 && !(typeof group.id === 'string' && group.id.startsWith('temp_'))) {
            const window = await chrome.windows.getCurrent();
            const windowId = window.id;
            const groups = await storage.queryGroups({ windowId });
            
            // Expand this group and collapse others
            for (const g of groups) {
              const collapsed = g.id !== group.id;
              await storage.updateGroup(g.id, { collapsed });
            }
          }
          
          // Activate the clicked tab (only if not hidden)
          if (!tab.hidden) {
            await chrome.tabs.update(tab.id, { active: true });
            // Track tab activity
            await updateTabActiveTime(tab.id);
          }
        }
      } catch (error) {
        console.warn('Failed to focus tab:', error);
      }
    });

    // Handle dragstart
    tabEl.addEventListener('dragstart', (ev) => {
      tabWasDragged = true; // Mark as dragged when drag starts
      ev.dataTransfer.setData('text/plain', String(tab.id));
      // small delay to avoid ghost image interfering with pointer events
      setTimeout(() => {
        tabEl.classList.add('dragging');
      }, 0);
    });
    tabEl.addEventListener('dragend', () => {
      tabEl.classList.remove('dragging');
      // Reset drag state after drag ends
      setTimeout(() => {
        tabWasDragged = false;
      }, 50);
    });
    tabsDiv.appendChild(tabEl);
  }
  groupDiv.appendChild(tabsDiv);

  // Set up initial tab layout
  if (group.tabs.length > 0) {
    updateTabLayout(tabsDiv, width, height, group.tabs.length);
    // Observe this group for resize changes
    observeGroupForLayoutChanges(groupDiv);
  }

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
      const storage = getTabGroupStorage();
      
      if (group.id === -1) {
        // Ungroup
        await storage.ungroupTabs([tabId]);
      } else if (typeof group.id === 'string' && group.id.startsWith('temp_')) {
        // Create a new Chrome group for the temporary group
        const groupId = await storage.createGroup([tabId], group.title);
        
        // Update the stored position to use the real group ID
        const position = getGroupPosition(group.id);
        await removeGroupPosition(group.id);
        if (position) {
          await setGroupPosition(groupId, position);
        }
      } else {
        await storage.addTabsToGroup(group.id, [tabId]);
      }
    } catch (error) {
      console.warn('Tab grouping operation failed:', error);
    }
    
    // Delay the re-render to allow Chrome to settle
    setTimeout(async () => {
      await saveCurrentGroupStates();
      renderGroups();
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
    groupDiv.style.zIndex = '9999';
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
    groupDiv.style.zIndex = '';
    // Save the new position and size
    const rect = groupDiv.getBoundingClientRect();
    const wsRect = workspace.getBoundingClientRect();
    const relativeX = rect.left - wsRect.left;
    const relativeY = rect.top - wsRect.top;
    const currentPosition = getGroupPosition(group.id);
    await setGroupPosition(group.id, {
      x: relativeX, 
      y: relativeY, 
      width: rect.width, 
      height: rect.height,
      color: currentPosition?.color || color
    });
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
    const currentPosition = getGroupPosition(group.id);
    await setGroupPosition(group.id, {
      x: relativeX, 
      y: relativeY, 
      width: rect.width, 
      height: rect.height,
      color: currentPosition?.color || color
    });
  });

  return groupDiv;
}

/**
 * Updates header colors to match the group background color
 * @param {HTMLElement} header - The header element
 * @param {string} backgroundColor - The background color
 */
function updateHeaderColors(header, backgroundColor) {
  const textColor = getReadableTextColor(backgroundColor);
  
  header.style.backgroundColor = backgroundColor;
  header.style.color = textColor;
  
  // Update text elements in header
  const title = header.querySelector('.group-title');
  if (title) {
    title.style.color = textColor;
  }
  
  // Update action buttons
  const buttons = header.querySelectorAll('button');
  buttons.forEach(button => {
    button.style.color = textColor;
    button.style.backgroundColor = 'transparent';
    button.style.border = 'none';
    
    // Add hover effects that work with the text color
    button.addEventListener('mouseenter', () => {
      button.style.backgroundColor = textColor === '#ffffff' ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.1)';
    });
    button.addEventListener('mouseleave', () => {
      button.style.backgroundColor = 'transparent';
    });
  });
  
  // Update input field (for renaming)
  const input = header.querySelector('input');
  if (input) {
    input.style.color = textColor;
    input.style.backgroundColor = 'transparent';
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
  
  // Apply the same styling as the title
  const header = groupEl.querySelector('.group-header');
  const currentBackgroundColor = header.style.backgroundColor || '#b3d9ff';
  const textColor = getReadableTextColor(currentBackgroundColor);
  input.style.color = textColor;
  input.style.backgroundColor = 'transparent';
  input.style.border = `1px solid ${textColor}`;
  input.style.borderRadius = '2px';
  input.style.padding = '2px 4px';
  input.style.fontSize = '14px';
  input.style.fontWeight = 'bold';
  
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
        const storage = getTabGroupStorage();
        await storage.updateGroup(group.id, { title: newTitle });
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