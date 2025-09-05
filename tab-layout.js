// Tab layout management for responsive tab sizing within groups.

/**
 * Calculates and applies optimal tab layout for a group based on its size
 * @param {HTMLElement} tabsContainer - The tabs container element
 * @param {number} groupWidth - Width of the group
 * @param {number} groupHeight - Height of the group
 * @param {number} tabCount - Number of tabs in the group
 */
function updateTabLayout(tabsContainer, groupWidth, groupHeight, tabCount) {
  if (!tabsContainer || tabCount === 0) return;
  
  // Account for padding and header
  const availableWidth = groupWidth - 8; // 4px padding on each side
  const availableHeight = groupHeight - 48; // ~40px header + 8px padding
  
  // Fixed 3:2 aspect ratio
  const aspectRatio = 3 / 2;
  
  // Calculate optimal grid dimensions for 3:2 aspect ratio tabs
  const { columns, rows, tabWidth, tabHeight } = calculateOptimalFixedRatioGrid(
    availableWidth, 
    availableHeight, 
    tabCount, 
    aspectRatio
  );
  
  // Apply the grid layout
  tabsContainer.style.gridTemplateColumns = `repeat(${columns}, ${tabWidth}px)`;
  tabsContainer.style.gridTemplateRows = `repeat(${rows}, ${tabHeight}px)`;
  
  // Update individual tab styles
  const tabs = tabsContainer.querySelectorAll('.tab');
  tabs.forEach(tab => {
    tab.style.width = `${tabWidth}px`;
    tab.style.height = `${tabHeight}px`;
  });
}

/**
 * Calculates optimal grid dimensions for tabs with fixed aspect ratio
 * @param {number} width - Available width
 * @param {number} height - Available height
 * @param {number} count - Number of tabs
 * @param {number} aspectRatio - Fixed aspect ratio (width/height)
 * @returns {Object} Object with columns, rows, tabWidth, and tabHeight properties
 */
function calculateOptimalFixedRatioGrid(width, height, count, aspectRatio) {
  if (count === 0) return { columns: 1, rows: 1, tabWidth: 120, tabHeight: 80 };
  if (count === 1) {
    // For single tab, use maximum available space while maintaining aspect ratio
    const maxWidth = width - 4; // Account for padding
    const maxHeight = height - 4;
    
    let tabWidth = maxWidth;
    let tabHeight = tabWidth / aspectRatio;
    
    if (tabHeight > maxHeight) {
      tabHeight = maxHeight;
      tabWidth = tabHeight * aspectRatio;
    }
    
    // Ensure minimum size
    tabWidth = Math.max(90, Math.floor(tabWidth));
    tabHeight = Math.max(60, Math.floor(tabHeight));
    
    return { columns: 1, rows: 1, tabWidth, tabHeight };
  }
  
  const gap = 4;
  const minTabWidth = 90; // Minimum width for 3:2 ratio
  const minTabHeight = 60; // Minimum height for 3:2 ratio
  
  let bestLayout = null;
  let bestSize = 0;
  
  // Try different column counts
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    
    // Calculate available space for each tab
    const availableTabWidth = (width - (cols - 1) * gap) / cols;
    const availableTabHeight = (height - (rows - 1) * gap) / rows;
    
    // Calculate tab size maintaining 3:2 aspect ratio
    let tabWidth = availableTabWidth;
    let tabHeight = tabWidth / aspectRatio;
    
    // If height constraint is tighter, adjust based on height
    if (tabHeight > availableTabHeight) {
      tabHeight = availableTabHeight;
      tabWidth = tabHeight * aspectRatio;
    }
    
    // Check if this layout is valid (meets minimum sizes)
    if (tabWidth >= minTabWidth && tabHeight >= minTabHeight) {
      const tabArea = tabWidth * tabHeight;
      
      // Prefer layouts that give larger tabs
      if (tabArea > bestSize) {
        bestSize = tabArea;
        bestLayout = {
          columns: cols,
          rows: rows,
          tabWidth: Math.floor(tabWidth),
          tabHeight: Math.floor(tabHeight)
        };
      }
    }
  }
  
  // Fallback if no valid layout found
  if (!bestLayout) {
    return {
      columns: Math.min(count, Math.floor(width / (minTabWidth + gap))),
      rows: Math.ceil(count / Math.min(count, Math.floor(width / (minTabWidth + gap)))),
      tabWidth: minTabWidth,
      tabHeight: minTabHeight
    };
  }
  
  return bestLayout;
}

/**
 * Updates tab layout for all groups on the workspace
 */
function updateAllTabLayouts() {
  const groups = document.querySelectorAll('.group');
  groups.forEach(group => {
    const tabsContainer = group.querySelector('.tabs');
    const tabs = tabsContainer ? tabsContainer.querySelectorAll('.tab') : [];
    
    if (tabsContainer && tabs.length > 0) {
      const rect = group.getBoundingClientRect();
      updateTabLayout(tabsContainer, rect.width, rect.height, tabs.length);
    }
  });
}

/**
 * Sets up a ResizeObserver to automatically update tab layouts when groups resize
 */
function initializeTabLayoutObserver() {
  if (typeof ResizeObserver !== 'undefined') {
    const resizeObserver = new ResizeObserver(entries => {
      entries.forEach(entry => {
        const group = entry.target;
        const tabsContainer = group.querySelector('.tabs');
        const tabs = tabsContainer ? tabsContainer.querySelectorAll('.tab') : [];
        
        if (tabsContainer && tabs.length > 0) {
          const { width, height } = entry.contentRect;
          updateTabLayout(tabsContainer, width, height, tabs.length);
        }
      });
    });
    
    // Observe all existing groups
    document.querySelectorAll('.group').forEach(group => {
      resizeObserver.observe(group);
    });
    
    // Store observer globally so we can add new groups to it
    window.tabLayoutObserver = resizeObserver;
  }
}

/**
 * Adds a group to the layout observer
 * @param {HTMLElement} group - The group element to observe
 */
function observeGroupForLayoutChanges(group) {
  if (window.tabLayoutObserver) {
    window.tabLayoutObserver.observe(group);
  }
}