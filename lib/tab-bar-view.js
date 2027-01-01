const { AnimationFrame, CompositeDisposable, Disposable } = require("lumine");
const TabView = require("./tab-view.js");

const hoverTrackers = new WeakMap();
const WHEEL_GAP_MS = 240;
// Revealing a tab should never scroll a pane that contains the strip.
const tabScrollOptions = { block: "nearest", inline: "nearest", container: "nearest" };

// Chromium can leave :hover behind after native mouse capture. Resolve the
// real target from the pointer position without changing focus or clicking.
class TabHoverTracker {
  constructor(document) {
    this.document = document;
    this.bars = new Map();
    this.hoveredTab = null;
    this.onMouseMove = this.onMouseMove.bind(this);
    this.onMouseOut = this.onMouseOut.bind(this);
    this.clear = this.clear.bind(this);
    document.addEventListener("mousemove", this.onMouseMove, { capture: true, passive: true });
    document.addEventListener("mouseout", this.onMouseOut, { capture: true, passive: true });
    document.addEventListener("dragstart", this.clear, { capture: true, passive: true });
    document.defaultView.addEventListener("blur", this.clear);
  }

  add(bar) {
    this.bars.set(bar.element, bar);
    return new Disposable(() => {
      this.clearBar(bar);
      this.bars.delete(bar.element);
      if (this.bars.size > 0) return;
      this.document.removeEventListener("mousemove", this.onMouseMove, true);
      this.document.removeEventListener("mouseout", this.onMouseOut, true);
      this.document.removeEventListener("dragstart", this.clear, true);
      this.document.defaultView.removeEventListener("blur", this.clear);
      hoverTrackers.delete(this.document);
    });
  }

  mayContainTab(target) {
    if (!target.firstElementChild) return false;
    if (target.closest(".tab-bar")) return true;
    // Test registered strips, without walking a potentially huge token tree.
    for (const strip of this.bars.keys()) if (target.contains(strip)) return true;
    return false;
  }

  onMouseMove(event) {
    // A hovered subtree outside every strip already rules out a tab.
    // Mouse capture (Chromium's mouse pointer is 1) can retarget a move
    // even while the old target still matches :hover.
    const target = event.target;
    if (
      target?.matches?.(":hover") &&
      !(event.buttons && target.hasPointerCapture(1)) &&
      !this.mayContainTab(target)
    )
      return this.clear();
    const element = this.document.elementFromPoint(event.clientX, event.clientY);
    const bar = this.bars.get(element?.closest?.(".tab-bar"));
    const tab = bar?.tabForElement(element);
    const fallback = tab && !tab.element.matches(":hover") ? tab : null;
    if (fallback === this.hoveredTab) return;
    this.clear();
    this.hoveredTab = fallback;
    fallback?.element.classList.add("is-hovered");
  }

  onMouseOut(event) {
    if (event.relatedTarget == null) this.clear();
  }

  clearBar(bar) {
    if (this.hoveredTab && bar.tabsByElement.has(this.hoveredTab.element)) this.clear();
  }

  clear() {
    this.hoveredTab?.element.classList.remove("is-hovered");
    this.hoveredTab = null;
  }
}

class TabTitleManager {
  constructor() {
    this.groups = new Map();
  }

  update(tab, title, { restoring = false } = {}) {
    if (tab.destroyed) return;
    if (tab.shortTitle !== title) this.remove(tab);
    tab.shortTitle = title;
    let group = this.groups.get(title);
    if (!group) this.groups.set(title, (group = new Set()));
    group.add(tab);
    if (!restoring) this.refreshGroup(title, group);
  }

  finishRestore() {
    // Each restored TabView already carries its short label. Resolve only
    // collisions, once the entire pane is known and before mounting the bar.
    for (const [title, group] of this.groups) {
      if (group.size > 1) this.refreshGroup(title, group);
    }
  }

  remove(tab) {
    const title = tab.shortTitle;
    const group = this.groups.get(title);
    if (!group?.delete(tab)) return;
    if (group.size) this.refreshGroup(title, group);
    else this.groups.delete(title);
  }

  // A rename can change both collision groups. A same-name move can also
  // change the directory suffix needed to distinguish their long titles.
  // Compare against the last label we wrote, without rereading every DOM
  // text node in the group on each insertion and removal.
  refreshGroup(title, group) {
    for (const tab of group) {
      const label = group.size > 1 ? (tab.item.getLongTitle?.() ?? title) : title;
      if (tab.displayedTitle !== label) tab.updateTitle(label);
    }
  }
}

class TabBarLayout {
  constructor(bar) {
    this.bar = bar;
    this.frame = new AnimationFrame();
    this.measureOccupancy = () => this.updateOccupancy();
    this.disposed = false;
    this.bindWindow();
  }

  bindWindow() {
    if (this.disposed) return;
    this.resizeObserver?.disconnect();
    this.window = this.bar.element.ownerDocument.defaultView;
    this.barWidth = 0;
    this.resizeObserver = new this.window.ResizeObserver((entries, observer) => {
      if (this.disposed || observer !== this.resizeObserver) return;
      const bar = entries.find((entry) => entry.target === this.bar.element);
      if (bar) this.updateWidth(bar.contentRect.width);
      this.scheduleOccupancyUpdate();
    });
    this.resizeObserver.observe(this.bar.element);
    for (const tab of this.bar.tabs) this.resizeObserver.observe(tab.element);
    this.scheduleOccupancyUpdate();
  }

  updateWidth(width) {
    // Keep the last measured width across display:none. A smaller dock can
    // clip a previously visible tab even when the active item never changed.
    if (width <= 0) return;
    const previous = this.barWidth;
    this.barWidth = width;
    const tab = this.bar.activeTab?.element;
    if (!tab) return;
    if (this.pendingReveal) return this.flushReveal();
    if (width >= previous) return;
    // Opening a dock can shrink the strip after activation has already
    // revealed the tab. Only correct clipping caused by this resize. Keep
    // the user's position if they were looking at other tabs.
    const strip = this.bar.element;
    const bounds = strip.getBoundingClientRect();
    const rect = tab.getBoundingClientRect();
    const rtl = this.window.getComputedStyle(strip).direction === "rtl";
    const clipped = rtl ? bounds.left - rect.left : rect.right - bounds.right;
    if (clipped > 1 && clipped <= previous - width + 1) {
      tab.scrollIntoView(tabScrollOptions);
    }
  }

  revealActiveTab() {
    this.pendingReveal = true;
    this.flushReveal();
    // A strip can be mounted or hidden and shown in the same frame without
    // a size notification. Retry once, then let ResizeObserver handle show.
    if (this.pendingReveal) this.scheduleOccupancyUpdate();
  }

  flushReveal() {
    const tab = this.bar.activeTab?.element;
    if (tab && (!tab.isConnected || !tab.checkVisibility())) return;
    this.pendingReveal = false;
    tab?.scrollIntoView(tabScrollOptions);
  }

  observe(tab) {
    this.resizeObserver.observe(tab.element);
    this.scheduleOccupancyUpdate();
  }

  unobserve(tab) {
    this.resizeObserver.unobserve(tab.element);
    this.scheduleOccupancyUpdate();
  }

  scheduleOccupancyUpdate() {
    this.frame.schedule(this.window, this.measureOccupancy);
  }

  updateOccupancy() {
    if (this.pendingReveal) this.flushReveal();
    const lastTab = this.bar.tabs.at(-1)?.element;
    const barRect = lastTab && this.bar.element.getBoundingClientRect();
    let occupied = false;
    if (barRect?.width > 0) {
      const tabRect = lastTab.getBoundingClientRect();
      const rtl = this.window.getComputedStyle(this.bar.element).direction === "rtl";
      const style = this.window.getComputedStyle(lastTab);
      const margin = Number.parseFloat(rtl ? style.marginLeft : style.marginRight) || 0;
      occupied = rtl
        ? tabRect.left - margin <= barRect.left + 1
        : tabRect.right + margin >= barRect.right - 1;
    }
    this.bar.element.classList.toggle("is-fully-occupied", occupied);
    return occupied;
  }

  lockWidths() {
    if (this.bar.iconsOnly) return;
    const widths = this.bar.tabs.map((tab) => tab.element.getBoundingClientRect().width);
    this.widthsLocked = true;
    this.bar.tabs.forEach((tab, index) => {
      tab.element.style.maxWidth = `${widths[index].toFixed(2)}px`;
    });
  }

  resetWidths() {
    if (!this.widthsLocked) return;
    this.widthsLocked = false;
    for (const tab of this.bar.tabs) tab.element.style.maxWidth = "";
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.frame.dispose();
    this.resizeObserver.disconnect();
    this.resetWidths();
  }
}

class TabBarInteraction {
  constructor(bar, transferScope) {
    this.bar = bar;
    this.transferScope = transferScope;
    this.subscriptions = new CompositeDisposable();
    this.wheelDelta = 0;
    this.dropIndex = null;
    const listen = (name, handler, options) => {
      const callback = handler.bind(this);
      bar.element.addEventListener(name, callback, options);
      this.subscriptions.add(
        new Disposable(() => bar.element.removeEventListener(name, callback, options)),
      );
    };
    listen("mouseenter", () => bar.layout.lockWidths());
    listen("mouseleave", () => {
      this.wheelDelta = 0;
      bar.layout.resetWidths();
    });
    listen("wheel", this.onWheel, { passive: true });
    listen("mousedown", this.onMouseDown);
    listen("click", this.onClick);
    listen("auxclick", this.onClick);
    listen("dblclick", this.onDoubleClick);
    listen("dragstart", this.onDragStart);
    listen("dragend", this.onDragEnd);
    listen("dragleave", (event) => {
      if (!bar.element.contains(event.relatedTarget)) bar.layout.resetWidths();
    });
    this.subscriptions.add(
      lumine.config.observe("tabs.tabScrolling", (value) => {
        this.scrolling = value === "platform" ? process.platform === "linux" : value;
        this.wheelDelta = 0;
      }),
      lumine.config.observe("tabs.tabScrollingThreshold", (value) => {
        this.scrollingThreshold = Math.max(1, value);
        this.wheelDelta = 0;
      }),
      lumine.workspaceDrops.addTarget(
        bar.element,
        {
          surface: "tab-bar",
          getPane: () => bar.pane,
          dropElement: bar.element,
          getIndex: (event) => this.getDropIndex(event),
          onDragEnter: (context) => this.updateDropTarget(context),
          onDragOver: (context) => this.updateDropTarget(context),
          onDragLeave: () => this.clearInsertionTarget(),
          onDropFinished: () => this.clearInsertionTarget(),
        },
        { priority: 100 },
      ),
    );
  }

  onMouseDown(event) {
    const { bar } = this;
    const tab = bar.tabForElement(event.target);
    const context =
      event.button === 2 || (event.button === 0 && event.ctrlKey && process.platform === "darwin");
    this.tabFocusToRestore = null;
    if (!bar.pane.isDestroyed()) {
      // Select before focus publishes the pane, so observers see only the
      // chosen item rather than its previously selected item first.
      if (tab && event.button === 0 && !context && !event.target.closest(".close-icon")) {
        const view = bar.paneElement.getActiveView();
        const focused = bar.element.ownerDocument.activeElement;
        if (bar.pane.getActiveItem() === tab.item && focused !== view && view?.contains(focused)) {
          // Native mousedown focuses the draggable bar after this handler.
          // Retain the panel's current control until the click completes.
          this.tabFocusToRestore = { tab, element: focused };
        }
        bar.pane.activateItem(tab.item, { activatePane: true });
      } else {
        bar.pane.activate();
      }
    }
    if (context) {
      bar.layout.resetWidths();
      this.setContextTab(tab);
    }
    if (tab && (context || event.button === 1)) event.preventDefault();
  }

  onClick(event) {
    const { bar } = this;
    const focusToRestore = this.tabFocusToRestore;
    this.tabFocusToRestore = null;
    const tab = bar.tabForElement(event.target);
    if (!tab) return;
    event.preventDefault();
    if (
      event.button === 2 ||
      (event.button === 0 && event.ctrlKey && process.platform === "darwin")
    )
      return;
    if (event.button === 0 && !event.target.closest(".close-icon")) {
      bar.pane.activateItem(tab.item);
      const view = bar.paneElement.getActiveView();
      const document = bar.element.ownerDocument;
      if (
        focusToRestore?.tab === tab &&
        focusToRestore.element.isConnected &&
        view?.contains(focusToRestore.element)
      ) {
        focusToRestore.element.focus({ preventScroll: true });
      }
      // Keep a control that already owns focus. Focusing the root again can
      // reset an input or a panel's remembered selection.
      if (view?.contains(document.activeElement) && document.activeElement !== view) return;
      // Panel models can name a more useful target than their DOM root, such
      // as a navigation list or a terminal input. A root focused by mousedown
      // must still reach that delegate on release.
      if (tab.item !== view && typeof tab.item.focus === "function") tab.item.focus();
      // Chromium can focus the draggable bar after mousedown. Reach the view
      // directly rather than relying on another native pane focus event.
      if (!view?.contains(document.activeElement)) bar.paneElement.focusActiveView();
    } else if (event.button === 1) {
      void bar.closeTab(tab);
    }
  }

  onDoubleClick(event) {
    if (
      event.button !== 0 ||
      (event.ctrlKey && process.platform === "darwin") ||
      event.target.closest(".close-icon")
    )
      return;
    const tab = this.bar.tabForElement(event.target);
    if (tab) {
      this.bar.pane.activateItem(tab.item);
      this.bar.pane.togglePendingItem();
    } else if (event.target === this.bar.element) {
      lumine.commands.dispatch(this.bar.element, "application:new-file");
      event.preventDefault();
    }
  }

  onWheel(event) {
    // Let Chromium pan the tab strip, including diagonal trackpad gestures
    // with a small vertical component. Only vertical input switches tabs.
    if (
      !this.scrolling ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      !event.deltaY ||
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
    ) {
      this.wheelDelta = 0;
      return;
    }
    const scale =
      event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? this.bar.element.clientHeight : 1;
    const delta = event.deltaY * scale;
    // Use event times so delayed delivery cannot merge independent gestures.
    const elapsed = event.timeStamp - this.lastWheelTime;
    if (elapsed < 0 || elapsed >= WHEEL_GAP_MS) this.wheelDelta = 0;
    this.lastWheelTime = event.timeStamp;
    // A complete detent in the opposite direction must still switch tabs.
    this.wheelDelta = Math.abs(delta) >= this.scrollingThreshold ? delta : this.wheelDelta + delta;
    if (this.wheelDelta >= this.scrollingThreshold) {
      this.wheelDelta = 0;
      this.bar.pane.activateNextItem();
    } else if (this.wheelDelta <= -this.scrollingThreshold) {
      this.wheelDelta = 0;
      this.bar.pane.activatePreviousItem();
    }
  }

  setContextTab(tab) {
    this.contextTab?.element.classList.remove("right-clicked");
    this.contextTab = tab;
    tab?.element.classList.add("right-clicked");
  }

  onDragStart(...args) {
    this.tabFocusToRestore = null;
    return require("./tab-action-runtime.js").onDragStart.apply(this, args);
  }
  onDragEnd() {
    this.tabFocusToRestore = null;
    // Core's session TTL handles abandoned drags; dragend can arrive before
    // a destination window acknowledges a successful transfer.
    this.bar.layout.resetWidths();
    this.bar.hoverTracker?.clearBar(this.bar);
    this.draggedTab?.element.classList.remove("is-dragging");
    this.draggedTab = null;
    this.clearInsertionTarget();
  }

  removeTab(tab) {
    if (this.tabFocusToRestore?.tab === tab) this.tabFocusToRestore = null;
    if (this.placeholder) this.clearInsertionTarget();
    this.bar.hoverTracker?.clearBar(this.bar);
    if (tab === this.draggedTab) this.onDragEnd();
    if (tab === this.contextTab) this.setContextTab(undefined);
  }

  updateDropTarget(...args) {
    return require("./tab-action-runtime.js").updateDropTarget.apply(this, args);
  }

  getDropIndex(...args) {
    return require("./tab-action-runtime.js").getDropIndex.apply(this, args);
  }
  clearInsertionTarget() {
    this.dropIndex = null;
    this.dropTarget?.element.classList.remove("is-drop-target", "drop-target-is-after");
    this.dropTarget = null;
    if (this.placeholder) this.bar.element.removeAttribute("data-show-drop-marker");
    this.placeholder?.remove();
    this.placeholder = null;
  }

  dispose() {
    this.subscriptions.dispose();
    this.onDragEnd();
    this.setContextTab(undefined);
  }
}

class TabBarView {
  constructor(pane, location, transferScope) {
    this.pane = pane;
    this.location = location;
    this.transferScope = transferScope;
    this.paneElement = pane.getElement();
    this.element = this.paneElement.ownerDocument.createElement("ul");
    this.element.setAttribute("data-scrollbar", "none");
    this.element.classList.add("list-inline", "tab-bar", "inset-panel");
    this.element.setAttribute("is", "lumine-tabs");
    this.element.setAttribute("tabindex", -1);
    this.element.setAttribute("location", location);
    this.tabs = [];
    this.tabsByItem = new Map();
    this.tabsByElement = new WeakMap();
    this.titleManager = new TabTitleManager();
    this.iconsOnly = false;
    if (["left", "right", "bottom"].includes(location)) {
      this.closeButton = this.paneElement.ownerDocument.createElement("button");
      this.closeButton.type = "button";
      this.closeButton.classList.add("dock-tab-close", "native-key-bindings");
      this.closeButton.setAttribute("aria-label", "Close Active Tab");
      this.closeButton.title = "Close Active Tab";
      const closeIcon = this.paneElement.ownerDocument.createElement("span");
      closeIcon.classList.add("close-icon");
      closeIcon.setAttribute("aria-hidden", "true");
      this.closeButton.appendChild(closeIcon);
      this.closeButton.hidden = true;
      this.closeButton.disabled = true;
      this.closeButton.onmousedown = (event) => {
        // Keep the item's focus until its normal close/save flow takes over.
        if (event.button === 0) event.preventDefault();
      };
      this.closeButton.onclick = (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        void this.closeActiveTab();
      };
      // Pane overlays follow item-views; the tab list stays a pure drag surface.
      this.paneElement.appendChild(this.closeButton);
    }
    this.layout = new TabBarLayout(this);
    this.interaction = new TabBarInteraction(this, transferScope);
    this.bindHoverWindow();
    this.subscriptions = new CompositeDisposable(
      this.layout,
      this.interaction,
      new Disposable(() => {
        this.hoverSubscription?.dispose();
        this.hoverSubscription = null;
        this.hoverTracker = null;
      }),
      // These events belong to the pane. Resolve the one affected tab
      // instead of dispatching each preview change to every open item.
      pane.onItemDidTerminatePendingState((item) => this.tabsByItem.get(item)?.clearPending()),
      pane.onItemDidBecomePendingState((item) => this.tabsByItem.get(item)?.setPending()),
      lumine.config.observe("tabs.showIcons", (value) => {
        this.showIcons = value;
        if (!this.iconsOnly) {
          for (const tab of this.tabs) tab.updateIconVisibility(value);
        }
      }),
      lumine.config.observe("tabs.alwaysShowTabBar", (value) => {
        this.alwaysShowTabBar = value;
        this.updateTabBarVisibility();
      }),
    );
    if (this.closeButton) {
      this.subscriptions.add(
        lumine.config.observe("tabs.dockTabsMode", (mode) => this.updateTabPresentation(mode)),
        lumine.workspaceDrops.addTarget(this.closeButton, {
          getPane: () => this.pane,
          canDrop: () => false,
        }),
      );
    }

    for (const item of pane.getItems()) this.addTabForItem(item, undefined, { restoring: true });
    this.titleManager.finishRestore();
    this.subscriptions.add(
      pane.onDidDestroy(() => this.destroy()),
      pane.onDidAddItem(({ item, index, moved, transferred }) =>
        this.addTabForItem(item, index, { moved: moved || transferred }),
      ),
      pane.onDidMoveItem(({ item, newIndex }) => this.moveItemTabToIndex(item, newIndex)),
      pane.onDidRemoveItem(({ item }) => this.removeTabForItem(item)),
      pane.onDidChangeActiveItem(() => this.updateActiveTab()),
      pane.onDidChangeWindow(() => {
        this.interaction.wheelDelta = 0;
        this.interaction.onDragEnd();
        this.bindHoverWindow();
        this.layout.bindWindow();
      }),
    );
    this.updateActiveTab();
  }

  bindHoverWindow() {
    this.hoverSubscription?.dispose();
    const document = this.element.ownerDocument;
    let tracker = hoverTrackers.get(document);
    if (!tracker) {
      tracker = new TabHoverTracker(document);
      hoverTrackers.set(document, tracker);
    }
    this.hoverTracker = tracker;
    this.hoverSubscription = tracker.add(this);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.subscriptions.dispose();
    for (const tab of this.tabs) tab.destroy();
    this.tabs.length = 0;
    this.titleManager.groups.clear();
    this.tabsByItem.clear();
    this.tabsByElement = new WeakMap();
    this.activeTab = null;
    this.closeButton?.remove();
    this.element.remove();
  }

  addTabForItem(item, index, { moved = false, restoring = false } = {}) {
    const tab = new TabView({
      item,
      pane: this.pane,
      location: this.location,
      showIcons: this.showIcons,
      iconsOnly: this.iconsOnly,
      didChangeTitle: (changed) => {
        if (this.tabsByItem.get(item) === changed)
          this.titleManager.update(changed, item.getTitle());
      },
      didClickCloseIcon: () => this.closeTab(tab),
    });
    this.tabsByItem.set(item, tab);
    this.tabsByElement.set(tab.element, tab);
    if (moved) tab.terminatePendingState();
    this.titleManager.update(tab, tab.shortTitle, { restoring });
    this.insertTabAtIndex(tab, index);
    if (!restoring && !moved && lumine.config.get("tabs.addNewTabsAtEnd")) {
      this.pane.moveItem(item, this.pane.getItems().length - 1);
    }
  }

  moveItemTabToIndex(item, index) {
    const tab = this.tabsByItem.get(item);
    if (!tab) return;
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    this.insertTabAtIndex(tab, index);
    if (tab === this.activeTab) this.layout.revealActiveTab();
    lumine.commands.invalidateAvailability();
  }

  insertTabAtIndex(tab, index = this.tabs.length) {
    if (this.interaction.placeholder) this.interaction.clearInsertionTarget();
    this.element.insertBefore(tab.element, this.tabs[index]?.element ?? null);
    this.tabs.splice(index, 0, tab);
    this.layout.observe(tab);
    this.updateTabBarVisibility();
  }

  removeTabForItem(item) {
    const tab = this.tabsByItem.get(item);
    if (!tab) return;
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    this.tabsByItem.delete(item);
    this.interaction.removeTab(tab);
    this.tabsByElement.delete(tab.element);
    this.layout.unobserve(tab);
    if (tab === this.activeTab) this.activeTab = null;
    tab.destroy();
    this.titleManager.remove(tab);
    this.updateTabBarVisibility();
  }

  updateTabBarVisibility() {
    this.element.classList.toggle("hidden", !this.alwaysShowTabBar && this.tabs.length <= 1);
    this.updateCloseButton();
  }

  updateTabPresentation(mode = lumine.config.get("tabs.dockTabsMode")) {
    const iconsOnly = Boolean(this.closeButton) && mode === "icons";
    if (this.iconsOnly === iconsOnly) return;
    this.iconsOnly = iconsOnly;
    // A width lock or drag marker measured against title tabs is stale after
    // switching presentation, even if the pointer has not left the bar yet.
    this.layout.resetWidths();
    this.interaction.clearInsertionTarget();
    this.element.classList.toggle("icons-only", this.iconsOnly);
    for (const tab of this.tabs) tab.setIconsOnly(this.iconsOnly, this.showIcons);
    this.updateCloseButton();
    this.layout.scheduleOccupancyUpdate();
    this.layout.revealActiveTab();
  }

  getTabs() {
    return this.tabs.slice();
  }

  tabAtIndex(index) {
    return this.tabs[index];
  }

  tabForItem(item) {
    return this.tabsByItem.get(item);
  }

  tabForElement(element) {
    return this.tabsByElement.get(element?.closest?.(".tab"));
  }

  getActiveTab() {
    return this.tabForItem(this.pane.getActiveItem());
  }

  updateActiveTab() {
    const tab = this.getActiveTab();
    this.updateCloseButton(tab);
    if (tab === this.activeTab) return;
    this.interaction.wheelDelta = 0;
    this.activeTab?.element.classList.remove("active");
    this.activeTab = tab ?? null;
    tab?.element.classList.add("active");
    this.layout.revealActiveTab();
  }

  updateCloseButton(tab) {
    if (!this.closeButton) return;
    tab ??= this.getActiveTab();
    const hidden =
      !this.iconsOnly || this.tabs.length === 0 || this.element.classList.contains("hidden");
    const disabled =
      !tab ||
      Boolean(this.closingActiveTab) ||
      Boolean(tab.item.isDestroyed?.()) ||
      Boolean(tab.item.isPermanentDockItem?.());
    // Reassigning an unchanged boolean attribute still emits a mutation just
    // before revealing the new tab forces Chromium to resolve its styles.
    if (this.closeButton.hidden !== hidden) this.closeButton.hidden = hidden;
    if (this.closeButton.disabled !== disabled) this.closeButton.disabled = disabled;
  }

  async closeActiveTab() {
    if (this.destroyed) return false;
    this.updateCloseButton();
    if (!this.closeButton || this.closeButton.hidden || this.closeButton.disabled) return false;
    const tab = this.getActiveTab();
    this.closingActiveTab = true;
    this.updateCloseButton();
    try {
      return await this.closeTab(tab);
    } catch (error) {
      require("./tab-action-runtime.js").report(error);
      return false;
    } finally {
      this.closingActiveTab = false;
      if (!this.destroyed) this.updateCloseButton();
    }
  }

  closeTab(...args) {
    return require("./tab-action-runtime.js").closeTab.apply(this, args);
  }

  closeTabs(...args) {
    return require("./tab-action-runtime.js").closeTabs.apply(this, args);
  }

  closeOtherTabs(...args) {
    return require("./tab-action-runtime.js").closeOtherTabs.apply(this, args);
  }

  closeTabsToRight(...args) {
    return require("./tab-action-runtime.js").closeTabsToRight.apply(this, args);
  }

  closeTabsToLeft(...args) {
    return require("./tab-action-runtime.js").closeTabsToLeft.apply(this, args);
  }

  closeSavedTabs(...args) {
    return require("./tab-action-runtime.js").closeSavedTabs.apply(this, args);
  }

  closeAllTabs(...args) {
    return require("./tab-action-runtime.js").closeAllTabs.apply(this, args);
  }

  openInNewWindow(...args) {
    return require("./tab-action-runtime.js").openInNewWindow.apply(this, args);
  }

  splitTab(...args) {
    return require("./tab-action-runtime.js").splitTab.apply(this, args);
  }
}

module.exports = TabBarView;
Object.assign(TabBarView, { TabTitleManager, TabBarLayout, TabBarInteraction });
