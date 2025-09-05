// Main panorama view controller for the Panorama Tab Groups extension.

// Elements
const workspace = document.getElementById('workspace');
const fullscreenToggle = document.getElementById('fullscreen-toggle');

// Load positions from storage and draw groups
document.addEventListener('DOMContentLoaded', async () => {
  // Initialize tab activity tracking
  await loadTabActivityData();
  
  loadAndRender();
  // Initialize the tab layout observer system
  setTimeout(() => {
    initializeTabLayoutObserver();
  }, 100);
  
  // Initialize fullscreen functionality
  setupFullscreenToggle();
  
  // Initialize time overlay functionality
  setupTimeOverlayToggle();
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
    const storage = getTabGroupStorage();
    let groupId;
    
    if (storage instanceof LocalTabGroupStorage) {
      // Local storage: Move tab to a new panorama group
      groupId = await storage.moveTabToNewGroup(tabId, 'New Group', 'blue');
    } else {
      // Chrome storage: Create a new Chrome group
      groupId = await chrome.tabs.group({ tabIds: tabId });
      await chrome.tabGroups.update(groupId, { title: 'New Group' });
    }

    // Store the position where the tab was dropped
    await setGroupPosition(groupId, {
      x: dropX - 125, // Center the group on the drop point
      y: dropY - 75,
      width: 250, 
      height: 150,
      color: '#b3d9ff'
    });
  } catch (error) {
    console.warn('Tab grouping operation failed:', error);
  }

  // Delay the re-render to allow Chrome to settle
  setTimeout(async () => {
    await saveCurrentGroupStates();
    renderGroups();
  }, 100);
});

/**
 * Closes the current Panorama tab
 */
async function closePanoramaTab() {
  try {
    const currentTab = await chrome.tabs.getCurrent();
    if (currentTab) {
      await chrome.tabs.remove(currentTab.id);
    }
  } catch (error) {
    console.warn('Failed to close Panorama tab:', error);
  }
}

/**
 * Loads saved positions from chrome.storage.local and then fetches
 * tab/group information from the browser to render the UI.
 */
async function loadAndRender() {
  await loadPositions();
  await renderGroups();
}

/**
 * Saves current positions and sizes of all visible groups to storage
 * before a re-render to preserve user modifications.
 */
async function saveCurrentGroupStates() {
  const groupElements = workspace.querySelectorAll('.group');
  const wsRect = workspace.getBoundingClientRect();
  
  for (const groupEl of groupElements) {
    const groupId = groupEl.dataset.groupId;
    if (!groupId) continue;
    
    const rect = groupEl.getBoundingClientRect();
    const currentPosition = getGroupPosition(groupId);
    
    await setGroupPosition(groupId, {
      x: rect.left - wsRect.left,
      y: rect.top - wsRect.top,
      width: rect.width,
      height: rect.height,
      color: currentPosition?.color || '#b3d9ff'
    });
  }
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
    const pos = getGroupPosition(group.id);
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
 * Sets up fullscreen toggle functionality
 */
function setupFullscreenToggle() {
  let hideButtonTimeout;
  
  // Toggle fullscreen on button click
  fullscreenToggle.addEventListener('click', toggleFullscreen);
  
  // Keyboard shortcut (F11)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'F11') {
      e.preventDefault();
      toggleFullscreen();
    }
    // ESC to exit fullscreen
    if (e.key === 'Escape' && document.fullscreenElement) {
      document.exitFullscreen();
    }
  });
  
  // Update button text based on fullscreen state
  document.addEventListener('fullscreenchange', updateFullscreenButton);
  
  // Auto-hide button after period of inactivity
  document.addEventListener('mousemove', () => {
    fullscreenToggle.classList.remove('hidden');
    clearTimeout(hideButtonTimeout);
    
    if (document.fullscreenElement) {
      hideButtonTimeout = setTimeout(() => {
        fullscreenToggle.classList.add('hidden');
      }, 3000);
    }
  });
  
  // Initially update button state
  updateFullscreenButton();
}

/**
 * Toggles fullscreen mode
 */
function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(err => {
      console.warn('Failed to enter fullscreen:', err);
    });
  } else {
    document.exitFullscreen().catch(err => {
      console.warn('Failed to exit fullscreen:', err);
    });
  }
}

/**
 * Updates fullscreen button appearance and text
 */
function updateFullscreenButton() {
  const isFullscreen = !!document.fullscreenElement;
  fullscreenToggle.textContent = isFullscreen ? '🗗' : '⛶';
  fullscreenToggle.title = isFullscreen ? 'Exit Fullscreen (F11 or ESC)' : 'Enter Fullscreen (F11)';
  
  if (isFullscreen) {
    fullscreenToggle.classList.add('hidden');
  } else {
    fullscreenToggle.classList.remove('hidden');
  }
}

/**
 * Sets up Q key functionality to show/hide time overlays
 */
function setupTimeOverlayToggle() {
  let qKeyPressed = false;
  
  document.addEventListener('keydown', (event) => {
    if (event.key === 'q' || event.key === 'Q') {
      if (!qKeyPressed) {
        qKeyPressed = true;
        showTimeOverlays();
      }
    }
  });
  
  document.addEventListener('keyup', (event) => {
    if (event.key === 'q' || event.key === 'Q') {
      qKeyPressed = false;
      hideTimeOverlays();
    }
  });
}

/**
 * Shows time overlays on all tabs
 */
async function showTimeOverlays() {
  const tabs = document.querySelectorAll('.tab');
  
  for (const tabEl of tabs) {
    const tabId = parseInt(tabEl.dataset.tabId);
    const timeOverlay = tabEl.querySelector('.time-overlay');
    
    if (timeOverlay && !isNaN(tabId)) {
      const timeText = getFormattedTimeSinceActiveInHours(tabId);
      timeOverlay.textContent = timeText;
      timeOverlay.classList.add('visible');
    }
  }
}

/**
 * Hides all time overlays
 */
function hideTimeOverlays() {
  const timeOverlays = document.querySelectorAll('.time-overlay');
  timeOverlays.forEach(overlay => {
    overlay.classList.remove('visible');
  });
}

/**
 * Gets formatted time since last active in hours format
 * @param {number} tabId - The tab ID
 * @returns {string} Hours since last active (e.g., "2.3h ago", "Never")
 */
function getFormattedTimeSinceActiveInHours(tabId) {
  const timeSince = getTimeSinceLastActive(tabId);
  if (timeSince === 0) return 'Never';
  
  const hours = timeSince / (1000 * 60 * 60);
  
  if (hours < 0.1) {
    return 'Just now';
  } else if (hours < 1) {
    return `${Math.round(hours * 10) / 10}h ago`;
  } else if (hours < 24) {
    return `${Math.round(hours * 10) / 10}h ago`;
  } else {
    const days = Math.floor(hours / 24);
    const remainingHours = Math.round((hours % 24) * 10) / 10;
    return remainingHours > 0 ? `${days}d ${remainingHours}h ago` : `${days}d ago`;
  }
}