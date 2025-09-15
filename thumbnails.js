// Thumbnail management for the Panorama Tab Groups extension.

// Queue to manage sequential thumbnail captures
let thumbnailCaptureQueue = [];
let isProcessingQueue = false;
let thumbnailCache = new Map();

// Global setting to disable thumbnails completely
let thumbnailsEnabled = true;

/**
 * Processes the thumbnail capture queue sequentially to avoid conflicts
 */
async function processThumbnailQueue() {
  if (isProcessingQueue || thumbnailCaptureQueue.length === 0) return;
  
  isProcessingQueue = true;
  
  while (thumbnailCaptureQueue.length > 0) {
    const { tabId, thumbnailEl } = thumbnailCaptureQueue.shift();
    await captureTabThumbnail(tabId, thumbnailEl);
    // Small delay between captures to prevent browser issues
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  
  isProcessingQueue = false;
}

/**
 * Loads a thumbnail for a tab by queueing it for capture.
 *
 * @param {number} tabId - The ID of the tab to capture
 * @param {HTMLElement} thumbnailEl - The thumbnail element to update
 * @param {boolean} immediate - Whether to load immediately or on hover
 */
async function loadTabThumbnail(tabId, thumbnailEl, immediate = false) {
  // If thumbnails are disabled, just show favicon
  if (!thumbnailsEnabled) {
    loadFaviconFallback(tabId, thumbnailEl);
    return;
  }
  
  // Check if we already have a cached thumbnail
  if (thumbnailCache.has(tabId)) {
    const cachedUrl = thumbnailCache.get(tabId);
    if (cachedUrl) {
      thumbnailEl.style.backgroundImage = `url(${cachedUrl})`;
      thumbnailEl.classList.remove('loading');
      return;
    }
  }
  
  // Check for stored thumbnail first
  const storedThumbnail = await getStoredThumbnail(tabId);
  if (storedThumbnail) {
    thumbnailCache.set(tabId, storedThumbnail);
    thumbnailEl.style.backgroundImage = `url(${storedThumbnail})`;
    thumbnailEl.classList.remove('loading');
    return;
  }
  
  if (immediate) {
    // Add to queue for immediate processing
    thumbnailCaptureQueue.push({ tabId, thumbnailEl });
    processThumbnailQueue();
  } else {
    // Set up lazy loading on hover
    setupLazyThumbnailLoading(tabId, thumbnailEl);
  }
}

/**
 * Sets up lazy loading for thumbnails - loads only when hovered
 */
function setupLazyThumbnailLoading(tabId, thumbnailEl) {
  let hasLoaded = false;
  
  const loadOnHover = () => {
    if (!hasLoaded) {
      hasLoaded = true;
      thumbnailCaptureQueue.push({ tabId, thumbnailEl });
      processThumbnailQueue();
      thumbnailEl.removeEventListener('mouseenter', loadOnHover);
    }
  };
  
  thumbnailEl.addEventListener('mouseenter', loadOnHover);
  
  // Show favicon as placeholder immediately
  loadFaviconFallback(tabId, thumbnailEl);
}

/**
 * Loads favicon as a fallback/placeholder
 */
async function loadFaviconFallback(tabId, thumbnailEl) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab && tab.favIconUrl) {
      thumbnailEl.style.backgroundImage = `url(${tab.favIconUrl})`;
      thumbnailEl.style.backgroundSize = '32px 32px';
      thumbnailEl.style.backgroundRepeat = 'no-repeat';
      thumbnailEl.style.backgroundPosition = 'center';
      thumbnailEl.style.backgroundColor = '#f8f9fa';
    } else {
      // Show domain initial or generic icon
      thumbnailEl.style.backgroundImage = 'none';
      thumbnailEl.style.backgroundColor = '#e9ecef';
      thumbnailEl.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#6c757d;font-size:24px;">📄</div>';
    }
    thumbnailEl.classList.remove('loading');
  } catch (error) {
    console.warn('Failed to load favicon for tab', tabId, error);
    thumbnailEl.style.backgroundImage = 'none';
    thumbnailEl.style.backgroundColor = '#e9ecef';
    thumbnailEl.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#6c757d;font-size:24px;">📄</div>';
    thumbnailEl.classList.remove('loading');
  }
}

/**
 * Actually captures the thumbnail for a specific tab
 * @param {number} tabId - The ID of the tab to capture
 * @param {HTMLElement} thumbnailEl - The thumbnail element to update
 */
async function captureTabThumbnail(tabId, thumbnailEl) {
  try {
    const tab = await chrome.tabs.get(tabId);
    
    // Only proceed if the tab still exists
    if (!tab) {
      throw new Error('Tab no longer exists');
    }
    
    // Only capture if the tab is already active - don't switch to it
    if (tab.active) {
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { 
        format: 'jpeg', 
        quality: 30
      });
      
      if (dataUrl) {
        // Cache the thumbnail in memory
        thumbnailCache.set(tabId, dataUrl);
        
        // Store persistently
        await storeThumbnailPersistently(tabId, dataUrl);
        
        thumbnailEl.style.backgroundImage = `url(${dataUrl})`;
        thumbnailEl.classList.remove('loading');
        return;
      }
    }
    
    // If tab is not active, check for stored thumbnail first
    const storedThumbnail = await getStoredThumbnail(tabId);
    if (storedThumbnail) {
      thumbnailCache.set(tabId, storedThumbnail);
      thumbnailEl.style.backgroundImage = `url(${storedThumbnail})`;
      thumbnailEl.classList.remove('loading');
      return;
    }
    
    // If no stored thumbnail and tab is not active, fall back to favicon
    throw new Error('Tab not active and no stored thumbnail - using favicon fallback');
    
  } catch (error) {
    console.warn('Using favicon fallback for tab', tabId, error.message);
    
    // Fall back to favicon or generic placeholder
    await loadFaviconFallback(tabId, thumbnailEl);
  }
}

/**
 * Clears the thumbnail cache (useful when tabs are closed/modified)
 */
function clearThumbnailCache() {
  thumbnailCache.clear();
}

/**
 * Removes a specific tab from the cache and persistent storage
 * @param {number} tabId - The tab ID to remove from cache
 */
async function removeThumbnailFromCache(tabId) {
  thumbnailCache.delete(tabId);
  await removeStoredThumbnail(tabId);
}

/**
 * Enables or disables thumbnail capture globally
 * @param {boolean} enabled - Whether to enable thumbnails
 */
function setThumbnailsEnabled(enabled) {
  thumbnailsEnabled = enabled;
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
 * Retrieves a stored thumbnail from Chrome storage
 * @param {number} tabId - The tab ID
 * @returns {Promise<string|null>} The thumbnail data URL or null
 */
async function getStoredThumbnail(tabId) {
  try {
    const result = await chrome.storage.local.get([`thumbnail_${tabId}`]);
    const thumbnailData = result[`thumbnail_${tabId}`];
    
    if (thumbnailData) {
      // Check if thumbnail is not too old (7 days)
      const age = Date.now() - thumbnailData.timestamp;
      const maxAge = 7 * 24 * 60 * 60 * 1000; // 7 days in milliseconds
      
      if (age < maxAge) {
        return thumbnailData.data;
      } else {
        // Remove expired thumbnail
        await chrome.storage.local.remove([`thumbnail_${tabId}`]);
      }
    }
  } catch (error) {
    console.warn('Failed to retrieve stored thumbnail for tab', tabId, error);
  }
  return null;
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

/**
 * Opportunistically captures thumbnails for active tabs
 * This should be called from background script when tabs become active
 */
async function captureActiveTabThumbnail() {
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (activeTab && activeTab.status === 'complete') {
      const dataUrl = await chrome.tabs.captureVisibleTab(activeTab.windowId, { 
        format: 'jpeg', 
        quality: 30
      });
      
      if (dataUrl) {
        // Store in both memory cache and persistent storage
        thumbnailCache.set(activeTab.id, dataUrl);
        await storeThumbnailPersistently(activeTab.id, dataUrl);
      }
    }
  } catch (error) {
    console.warn('Failed to capture active tab thumbnail:', error);
  }
}