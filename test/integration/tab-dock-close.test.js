const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");

function isCloseTo(actual, expected, precision = 2) {
  if (actual === null || expected === null) throw new TypeError("Expected numbers");
  if (Math.abs(expected) === Infinity) return actual === expected;
  const scale = 10 ** (precision + 1);
  return Math.round(Math.abs(expected - actual) * scale) <= (10 ** -precision / 2) * scale;
}
const path = require("path");
const { buildDragEvent, buildDragEvents } = require("../../spec/event-helpers.js");

describe("the compact dock tab close button", () => {
  let main, resources, releaseClose;

  const docks = () => ({
    left: lumine.workspace.getLeftDock(),
    right: lumine.workspace.getRightDock(),
    bottom: lumine.workspace.getBottomDock(),
  });

  const buttonFor = (pane) => pane.getElement().querySelector(":scope > .dock-tab-close");
  const isVisible = (button) => Boolean(button?.getBoundingClientRect().height);

  function addItem(pane, title, { permanent = false } = {}) {
    const item = {
      element: document.createElement("div"),
      canCopy: () => false,
      getAllowedLocations: () => ["center", "left", "right", "bottom"],
      getTitle: () => title,
      getIconName: () => "tools",
      isPermanentDockItem: () => permanent,
    };
    pane.addItem(item, { index: pane.getItems().length });
    return item;
  }

  beforeEach(async () => {
    resources = [];
    releaseClose = null;
    main = (await lumine.packages.activatePackage(path.join(__dirname, "../.."))).mainModule;
    const workspace = lumine.workspace.getElement();
    Object.assign(workspace.style, { width: "900px", height: "500px" });
    workspace.style.setProperty("--ui-tab-height", "32px");
    globalThis.attachToDOM(workspace);
    lumine.workspace.getLeftDock().show();
  });

  afterEach(() => {
    releaseClose?.();
    lumine.workspaceDrops.clearActiveClaim();
    for (const resource of resources.reverse()) resource.dispose();
  });

  it("shows one accessible close button only in compact dock tab bars", () => {
    const centerPane = lumine.workspace.getCenter().getActivePane();
    addItem(centerPane, "Document");
    const dockPanes = Object.values(docks()).map((dock) => {
      const pane = dock.getActivePane();
      addItem(pane, "Dock view");
      dock.show();
      assert.equal(isVisible(buttonFor(pane)), false);
      return pane;
    });

    lumine.config.set("tabs.dockTabsMode", "icons");

    for (const pane of dockPanes) {
      const button = buttonFor(pane);
      assert.equal(pane.getElement().querySelectorAll(".dock-tab-close").length, 1);
      assert.equal(button.tagName, "BUTTON");
      assert.equal(button.getAttribute("aria-label"), "Close Active Tab");
      assert.equal(button.title, "Close Active Tab");
      assert.equal(button.hidden, false);
      assert.equal(isVisible(button), true);
      assert.equal(button.disabled, false);
    }
    assert.equal(isVisible(buttonFor(centerPane)), false);

    lumine.config.set("tabs.dockTabsMode", "titles");
    for (const pane of dockPanes) assert.equal(isVisible(buttonFor(pane)), false);
  });

  it("reveals the close action for keyboard focus while preserving the hover-only idle state", async () => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    const pane = lumine.workspace.getLeftDock().getActivePane();
    addItem(pane, "Dock view");
    const bar = main.tabBarViews.get(pane);
    const button = buttonFor(pane);
    const closeIcon = button.querySelector(":scope > .close-icon");
    bar.element.style.pointerEvents = "none";
    button.style.pointerEvents = "none";
    assert.equal(button.matches(":hover"), false);
    assert.equal(bar.element.matches(":hover"), false);
    assert.equal(getComputedStyle(closeIcon).opacity, "0");

    button.focus();
    await waitForFrames(() => getComputedStyle(closeIcon).opacity === "1");

    assert.equal(document.activeElement, button);
    assert.equal(getComputedStyle(closeIcon).opacity, "1");
  });

  it("closes its own active dock item while another pane has focus", async () => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    const pane = lumine.workspace.getLeftDock().getActivePane();
    const first = addItem(pane, "First view");
    const active = addItem(pane, "Active view");
    pane.activateItem(active);
    const centerPane = lumine.workspace.getCenter().getActivePane();
    const documentItem = addItem(centerPane, "Document");
    centerPane.activate();
    const button = buttonFor(pane);

    button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    button.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
    button.click();
    await flushMicrotasks();

    assert.deepEqual(pane.getItems(), [first]);
    assert.deepEqual(centerPane.getItems(), [documentItem]);
    assert.equal(main.tabBarViews.get(pane).tabForItem(active), undefined);
    assert.equal(button.disabled, false);
  });

  it("updates enabled state for permanent, removed and newly active items", () => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    const pane = lumine.workspace.getLeftDock().getActivePane();
    const button = buttonFor(pane);
    assert.equal(button.disabled, true);
    const permanent = addItem(pane, "Permanent view", { permanent: true });
    pane.activateItem(permanent);
    assert.equal(button.disabled, true);
    const closable = addItem(pane, "Closable view");
    pane.activateItem(closable);
    assert.equal(button.disabled, false);

    pane.removeItem(closable);
    assert.equal(button.disabled, true);
    pane.removeItem(permanent);
    assert.equal(button.disabled, true);
    const replacement = addItem(pane, "Replacement view");
    pane.activateItem(replacement);
    assert.equal(button.disabled, false);
  });

  it("only mutates the shared close control when its state changes", (t) => {
    const pane = lumine.workspace.getLeftDock().getActivePane();
    const first = addItem(pane, "First");
    const second = addItem(pane, "Second");
    const fixed = addItem(pane, "Permanent", { permanent: true });
    const other = addItem(pane, "Other permanent", { permanent: true });
    const button = buttonFor(pane);
    const observer = new MutationObserver(() => {});
    t.after(() => observer.disconnect());
    observer.observe(button, { attributes: true, attributeFilter: ["hidden", "disabled"] });
    const mutations = () => observer.takeRecords().map((entry) => entry.attributeName);

    for (const mode of ["titles", "icons"]) {
      lumine.config.set("tabs.dockTabsMode", mode);
      pane.activateItem(first);
      mutations();
      pane.activateItem(second);
      pane.activateItem(first);
      assert.deepEqual(mutations(), []);
      pane.activateItem(fixed);
      pane.activateItem(other);
      assert.deepEqual(mutations(), ["disabled"]);
      assert.equal(button.hidden, mode === "titles");
      assert.equal(button.disabled, true);
    }
  });

  it("keeps the active item and re-enables closing when a close is refused", async () => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    const pane = lumine.workspace.getLeftDock().getActivePane();
    const item = addItem(pane, "Refused close");
    const requested = [];
    resources.push(
      lumine.workspace.onWillDestroyPaneItem(({ item: closing, prevent }) => {
        requested.push(closing);
        if (closing === item) prevent();
      }),
    );
    const button = buttonFor(pane);

    button.click();
    await flushMicrotasks();

    assert.deepEqual(requested, [item]);
    assert.deepEqual(pane.getItems(), [item]);
    assert.equal(pane.getActiveItem(), item);
    assert.equal(button.disabled, false);
  });

  it("allows only one close while an asynchronous close decision is pending", async () => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    const pane = lumine.workspace.getLeftDock().getActivePane();
    const first = addItem(pane, "First view");
    const second = addItem(pane, "Second view");
    pane.activateItem(first);
    const pending = new Promise((resolve) => (releaseClose = resolve));
    const requested = [];
    resources.push(
      pane.onWillDestroyItem(({ item }) => {
        requested.push(item);
        if (item === first) return pending;
      }),
    );
    const button = buttonFor(pane);
    button.click();
    await flushMicrotasks();
    assert.equal(button.disabled, true);
    pane.activateItem(second);
    button.click();
    button.click();
    assert.deepEqual(requested, [first]);

    releaseClose();
    await flushMicrotasks();

    assert.deepEqual(pane.getItems(), [second]);
    assert.deepEqual(requested, [first]);
    assert.equal(button.disabled, false);
  });

  it("ignores middle-clicks and excludes the button from tab dragging and drop targets", async (t) => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    const pane = lumine.workspace.getLeftDock().getActivePane();
    const first = addItem(pane, "First view");
    const second = addItem(pane, "Second view");
    const bar = main.tabBarViews.get(pane);
    const button = buttonFor(pane);
    assert.equal(button.draggable, false);
    assert.equal(button.closest(".tab"), null);
    const close = t.mock.method(bar, "closeTab");
    button.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    await flushMicrotasks();
    assert.equal(close.mock.callCount(), 0);
    const [buttonDrag] = buildDragEvents(button, button);
    button.dispatchEvent(buttonDrag);
    assert.equal(lumine.workspaceDrops.inspect(buttonDrag.dataTransfer), null);

    const source = bar.tabForItem(first).itemTitle;
    const [dragStart] = buildDragEvents(source, button);
    source.dispatchEvent(dragStart);
    const descriptor = lumine.workspaceDrops.read(dragStart.dataTransfer);
    resources.push({ dispose: () => main.transferScope.release(descriptor.token) });
    const bounds = button.getBoundingClientRect();
    const coordinates = {
      clientX: bounds.left + bounds.width / 2,
      clientY: bounds.top + bounds.height / 2,
    };
    const dragOver = buildDragEvent("dragover", button, dragStart.dataTransfer, coordinates);
    const drop = buildDragEvent("drop", button, dragStart.dataTransfer, coordinates);
    button.dispatchEvent(dragOver);
    button.dispatchEvent(drop);
    await flushMicrotasks();
    source.dispatchEvent(buildDragEvent("dragend", source, dragStart.dataTransfer));

    assert.equal(bar.element.querySelector(".placeholder"), null);
    assert.deepEqual(pane.getItems(), [first, second]);
    assert.equal(lumine.workspaceDrops.getSession(descriptor.token)?.item, first);
    assert.equal(close.mock.callCount(), 0);
  });

  it("keeps the close button at the right edge when the icons overflow and scroll", async () => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    const pane = lumine.workspace.getLeftDock().getActivePane();
    for (let index = 0; index < 8; index++) addItem(pane, `View ${index}`);
    const bar = main.tabBarViews.get(pane);
    Object.assign(pane.getElement().style, {
      position: "fixed",
      left: "20px",
      top: "40px",
      width: "160px",
      height: "200px",
      zIndex: "100000",
    });
    await waitForFrames(() => true);
    const button = buttonFor(pane);
    const closeIcon = button.querySelector(":scope > .close-icon");
    button.focus();
    await waitForFrames(() => getComputedStyle(closeIcon).opacity === "1");
    const initial = button.getBoundingClientRect();
    const barBounds = bar.element.getBoundingClientRect();
    const paneBounds = pane.getElement().getBoundingClientRect();
    assert.ok(bar.element.scrollWidth > bar.element.clientWidth);
    assert.ok(initial.width > 0);
    assert.ok(initial.right <= paneBounds.right);
    assert.ok(paneBounds.right - initial.right <= 10);
    assert.ok(initial.left >= barBounds.right);

    bar.element.scrollLeft = bar.element.scrollWidth;
    await waitForFrames(() => true);

    const scrolled = button.getBoundingClientRect();
    assert.ok(isCloseTo(scrolled.right, initial.right, 0));
    assert.ok(isCloseTo(scrolled.left, initial.left, 0));
    const hit = document.elementFromPoint(
      scrolled.left + scrolled.width / 2,
      scrolled.top + scrolled.height / 2,
    );
    assert.equal(button.contains(hit), true);
  });
});
