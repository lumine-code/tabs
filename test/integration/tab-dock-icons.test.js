const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");

function isCloseTo(actual, expected, precision = 2) {
  if (actual === null || expected === null) throw new TypeError("Expected numbers");
  if (Math.abs(expected) === Infinity) return actual === expected;
  const scale = 10 ** (precision + 1);
  return Math.round(Math.abs(expected - actual) * scale) <= (10 ** -precision / 2) * scale;
}
const fs = require("fs");
const path = require("path");
const { Emitter, Icon } = require("lumine");
const { buildDragEvent, buildDragEvents } = require("../../spec/event-helpers.js");

describe("dock tab icon presentation", () => {
  let main, resources;

  const paneFor = (location) =>
    ({
      center: lumine.workspace.getCenter(),
      left: lumine.workspace.getLeftDock(),
      right: lumine.workspace.getRightDock(),
      bottom: lumine.workspace.getBottomDock(),
    })[location].getActivePane();

  function createItem(title, options = {}) {
    const emitter = new Emitter();
    resources.push(emitter);
    return {
      element: document.createElement("div"),
      title,
      iconName: options.iconName,
      filePath: options.filePath,
      fileState: "unmodified",
      canCopy: () => false,
      getAllowedLocations: () => ["center", "left", "right", "bottom"],
      getTitle() {
        return this.title;
      },
      getLongTitle() {
        return options.parent ? `${options.parent}/${this.title}` : this.title;
      },
      getIconName() {
        return this.iconName;
      },
      getPath() {
        return this.filePath;
      },
      getFileState() {
        return this.fileState;
      },
      isPermanentDockItem: () => Boolean(options.permanent),
      onDidChangeTitle: (callback) => emitter.on("title", callback),
      onDidChangeIcon: (callback) => emitter.on("icon", callback),
      onDidChangeFileState: (callback) => emitter.on("file-state", callback),
      rename(value) {
        this.title = value;
        emitter.emit("title", value);
      },
      setIconName(value) {
        this.iconName = value;
        emitter.emit("icon", value);
      },
      setFileState(value) {
        this.fileState = value;
        emitter.emit("file-state", value);
      },
    };
  }

  function addItem(location, title, options) {
    const pane = paneFor(location);
    const item = createItem(title, options);
    pane.addItem(item);
    const bar = main.tabBarViews.get(pane);
    return { pane, item, bar, tab: bar.tabForItem(item) };
  }

  function mouse(target, type, button = 0) {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button }));
  }

  beforeEach(async () => {
    resources = [];
    main = (await lumine.packages.activatePackage(path.join(__dirname, "../.."))).mainModule;
    const workspace = lumine.workspace.getElement();
    Object.assign(workspace.style, { width: "900px", height: "500px" });
    workspace.style.setProperty("--ui-tab-height", "32px");
    workspace.style.setProperty("--ui-icon-size", "16px");
    workspace.style.setProperty("--ui-icon-spacing", "6px");
    globalThis.attachToDOM(workspace);
  });

  afterEach(() => {
    lumine.workspaceDrops.clearActiveClaim();
    for (const resource of resources.reverse()) resource.dispose();
  });

  it("keeps titles by default and changes every dock live without changing center tabs", () => {
    assert.equal(lumine.config.get("tabs.dockTabsMode"), "titles");
    const filePath = path.join(__dirname, "../../spec", "fixtures", "sample.js");
    const center = addItem("center", "sample.js", { filePath });
    const dockTabs = ["left", "right", "bottom"].map((location) =>
      addItem(location, `${location} view`, { iconName: "tools" }),
    );
    for (const { bar, tab, item } of [center, ...dockTabs]) {
      assert.equal(bar.element.classList.contains("icons-only"), false);
      assert.equal(tab.itemTitle.querySelector(".tab-label").textContent, item.getTitle());
      assert.equal(tab.element.getAttribute("aria-label"), item.getTitle());
    }
    assert.equal(center.tab.element.title, filePath);

    lumine.config.set("tabs.dockTabsMode", "icons");

    for (const { bar, tab, item } of dockTabs) {
      assert.equal(bar.element.classList.contains("icons-only"), true);
      assert.equal(tab.element.title, item.getTitle());
    }
    assert.equal(center.bar.element.classList.contains("icons-only"), false);
    assert.equal(center.tab.element.title, filePath);

    lumine.config.set("tabs.dockTabsMode", "titles");
    for (const { bar, tab } of dockTabs) {
      assert.equal(bar.element.classList.contains("icons-only"), false);
      assert.equal(tab.element.hasAttribute("title"), false);
    }
  });

  it("applies the selected presentation to new panes and items moved across locations", () => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    const source = addItem("left", "Left view", { iconName: "tools" });
    const splitItem = createItem("Split view", { iconName: "tools" });
    const splitPane = source.pane.splitDown({ items: [splitItem] });
    const splitBar = main.tabBarViews.get(splitPane);
    assert.equal(splitBar.element.classList.contains("icons-only"), true);
    assert.equal(splitBar.tabForItem(splitItem).element.title, "Split view");

    const moved = addItem("center", "Movable view", { iconName: "tools" });
    const rightPane = paneFor("right");
    moved.pane.moveItemToPane(moved.item, rightPane);
    const dockTab = main.tabBarViews.get(rightPane).tabForItem(moved.item);
    assert.equal(main.tabBarViews.get(rightPane).element.classList.contains("icons-only"), true);
    assert.equal(dockTab.element.title, "Movable view");
    assert.equal(moved.bar.tabForItem(moved.item), undefined);

    rightPane.moveItemToPane(moved.item, moved.pane);
    const centerTab = main.tabBarViews.get(moved.pane).tabForItem(moved.item);
    assert.equal(main.tabBarViews.get(moved.pane).element.classList.contains("icons-only"), false);
    assert.equal(centerTab.element.hasAttribute("title"), false);
    assert.equal(centerTab.element.getAttribute("aria-label"), "Movable view");
  });

  it("uses fixed compact widths without measuring and locking every dock tab on hover", (t) => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    const { tab, bar } = addItem("left", "Tool");
    const read = t.mock.method(tab.element, "getBoundingClientRect");
    bar.element.dispatchEvent(new MouseEvent("mouseenter"));
    assert.equal(read.mock.callCount(), 0);
    assert.equal(tab.element.style.maxWidth, "");
  });

  for (const [location, kind, descriptor, glyphSelector] of [
    ["left", "font icon host", null, null],
    [
      "right",
      "nested SVG path",
      () => Icon.svg('<path d="M0 0h16v16H0z"/>', { viewBox: "0 0 16 16" }),
      ".icon-glyph path",
    ],
    ["bottom", "letter glyph", () => Icon.letter("R"), ".icon-letter-glyph"],
  ]) {
    it(`reorders ${location} dock tabs by dragging their ${kind} through the registered drop target`, async (t) => {
      lumine.config.set("tabs.dockTabsMode", "icons");
      if (descriptor) {
        resources.push(
          lumine.packages.serviceHub.provide("icons.provider", "1.0.0", {
            iconFor: descriptor,
          }),
        );
      }
      const first = addItem(location, "First view", { iconName: "tools" });
      const second = addItem(location, "Second view", { iconName: "tools" });
      second.pane.activateItem(second.item);
      const third = addItem(location, "Third view", { iconName: "tools" });
      const { pane, bar } = first;
      assert.deepEqual(pane.getItems(), [first.item, second.item, third.item]);
      lumine.workspace[`get${location[0].toUpperCase()}${location.slice(1)}Dock`]().show();
      Object.assign(bar.element.style, {
        position: "fixed",
        left: "20px",
        top: "40px",
        width: "320px",
        display: "flex",
      });
      await waitForFrames(() => third.tab.element.getBoundingClientRect().width >= 32);
      for (const { tab } of [first, second, third]) {
        assert.equal(getComputedStyle(tab.itemTitle.querySelector(".tab-label")).display, "none");
      }
      const performDrop = t.mock.method(main.transferScope, "performDrop");

      async function drag(source, target, after, expectedItems) {
        const sourceTarget = glyphSelector
          ? source.tab.itemTitle.querySelector(glyphSelector)
          : source.tab.itemTitle;
        const dropTarget = glyphSelector
          ? target.tab.itemTitle.querySelector(glyphSelector)
          : target.tab.itemTitle;
        assert.notEqual(sourceTarget, null);
        assert.notEqual(dropTarget, null);
        const [dragStart] = buildDragEvents(sourceTarget, dropTarget);
        sourceTarget.dispatchEvent(dragStart);
        const offer = lumine.workspaceDrops.inspect(dragStart.dataTransfer);
        const serialized = JSON.parse(dragStart.dataTransfer.getData(offer.type));
        const payload = lumine.workspaceDrops.read(dragStart.dataTransfer);
        assert.deepEqual(serialized, payload);
        assert.equal(payload.kind, "pane-item");
        assert.equal(payload.effect, "move");
        assert.deepEqual(payload.source, {
          windowId: lumine.window.getId(),
          paneId: pane.id,
          onlyItem: false,
        });
        assert.ok(payload.allowedLocations.includes(location));
        const session = lumine.workspaceDrops.getSession(payload.token);
        assert.equal(session.item, source.item);
        assert.equal(session.pane, pane);
        assert.equal(session.scope, main.transferScope);
        resources.push({ dispose: () => main.transferScope.release(payload.token) });

        const bounds = target.tab.element.getBoundingClientRect();
        const coordinates = {
          clientX: bounds.left + bounds.width * (after ? 0.65 : 0.35),
          clientY: bounds.top + bounds.height / 2,
        };
        const iconBounds = dropTarget.getBoundingClientRect();
        assert.ok(coordinates.clientX >= iconBounds.left);
        assert.ok(coordinates.clientX <= iconBounds.right);
        assert.ok(coordinates.clientY >= iconBounds.top);
        assert.ok(coordinates.clientY <= iconBounds.bottom);
        const dragOver = buildDragEvent(
          "dragover",
          dropTarget,
          dragStart.dataTransfer,
          coordinates,
        );
        dropTarget.dispatchEvent(dragOver);
        assert.equal(dragOver.defaultPrevented, true);
        assert.equal(dragOver.dataTransfer.dropEffect, "move");
        assert.notEqual(bar.element.querySelector(".placeholder"), null);
        const drop = buildDragEvent("drop", dropTarget, dragStart.dataTransfer, coordinates);
        dropTarget.dispatchEvent(drop);
        await flushMicrotasks();
        sourceTarget.dispatchEvent(buildDragEvent("dragend", sourceTarget, dragStart.dataTransfer));
        assert.equal(drop.defaultPrevented, true);
        assert.equal(lumine.workspaceDrops.getSession(payload.token), undefined);
        assert.equal(bar.element.querySelector(".placeholder"), null);
        assert.deepEqual(pane.getItems(), expectedItems);
        assert.deepEqual(
          bar.tabs.map((tab) => tab.item),
          expectedItems,
        );
        assert.deepEqual(
          Array.from(bar.element.querySelectorAll(":scope > .tab"), (tab) => tab.item),
          expectedItems,
        );
        assert.equal(pane.getActiveItem(), source.item);
        assert.equal(bar.tabForItem(source.item), source.tab);
        assert.equal(source.tab.element.classList.contains("is-dragging"), false);
      }

      await drag(first, third, true, [second.item, third.item, first.item]);
      await drag(first, second, false, [first.item, second.item, third.item]);
      assert.equal(performDrop.mock.callCount(), 2);
    });
  }

  it("keeps dock icons visible when icons are disabled and follows live icon changes", () => {
    lumine.config.set("tabs.showIcons", false);
    lumine.config.set("tabs.dockTabsMode", "icons");
    const dock = addItem("bottom", "Output", { iconName: "tools" });
    const center = addItem("center", "Document", { iconName: "tools" });
    assert.equal(dock.tab.itemTitle.classList.contains("hide-icon"), false);
    assert.equal(center.tab.itemTitle.classList.contains("hide-icon"), true);

    dock.item.setIconName("flame");
    assert.equal(dock.tab.itemTitle.classList.contains("icon-flame"), true);
    assert.equal(dock.tab.itemTitle.classList.contains("icon-tools"), false);
    assert.equal(dock.tab.itemTitle.classList.contains("hide-icon"), false);

    lumine.config.set("tabs.dockTabsMode", "titles");
    assert.equal(dock.tab.itemTitle.classList.contains("hide-icon"), true);
    lumine.config.set("tabs.showIcons", true);
    assert.equal(dock.tab.itemTitle.classList.contains("hide-icon"), false);
  });

  for (const [kind, descriptor, glyphSelector] of [
    ["SVG", () => Icon.svg('<path d="M0 0h16v16H0z"/>', { viewBox: "0 0 16 16" }), ".icon-glyph"],
    ["letter", () => Icon.letter("R"), ".icon-letter-glyph"],
  ]) {
    it(`keeps duplicate and renamed titles identifiable without discarding a ${kind} icon`, () => {
      lumine.config.set("tabs.dockTabsMode", "icons");
      resources.push(
        lumine.packages.serviceHub.provide("icons.provider", "1.0.0", {
          iconFor: descriptor,
        }),
      );
      const filePath = path.join(__dirname, "../../spec", "fixtures", "sample.js");
      const first = addItem("right", "Results", { parent: "first", filePath });
      const second = addItem("right", "Results", { parent: "second" });
      const glyph = first.tab.itemTitle.querySelector(glyphSelector);
      assert.notEqual(glyph, null);
      assert.equal(first.tab.element.title, `first/Results\n${filePath}`);
      assert.equal(second.tab.element.title, "second/Results");
      assert.equal(first.tab.element.getAttribute("aria-label"), "first/Results");

      second.item.rename("Diagnostics");

      assert.equal(first.tab.element.title, `Results\n${filePath}`);
      assert.equal(first.tab.element.getAttribute("aria-label"), "Results");
      assert.equal(first.tab.itemTitle.querySelector(".tab-label").textContent, "Results");
      assert.equal(first.tab.itemTitle.querySelector(glyphSelector), glyph);
      assert.equal(second.tab.element.title, "Diagnostics");
      assert.equal(second.tab.element.getAttribute("aria-label"), "Diagnostics");
    });
  }

  it("renders a fallback for unnamed icons and retains file-state markers on hover", () => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    lumine.config.set("tabs.showIcons", false);
    const { item, tab } = addItem("bottom", "Unnamed view");
    assert.equal(tab.itemTitle.classList.contains("icon"), false);
    const fallback = getComputedStyle(tab.itemTitle, "::before");
    assert.ok(!["none", "normal", '""'].includes(fallback.content));
    assert.notEqual(fallback.display, "none");
    assert.equal(getComputedStyle(tab.itemTitle.querySelector(".tab-label")).display, "none");
    assert.equal(getComputedStyle(tab.element.querySelector(".close-icon")).display, "none");

    for (const state of ["modified", "conflicted", "removed"]) {
      item.setFileState(state);
      tab.element.classList.add("is-hovered");
      assert.notEqual(getComputedStyle(tab.statusIcon).display, "none");
      assert.equal(getComputedStyle(tab.statusIcon).visibility, "visible");
      tab.element.classList.remove("is-hovered");
    }
  });

  it("keeps compact widths under each One theme sizing policy and restores title widths", async () => {
    const themePath = lumine.packages.resolvePackagePath("one-theme");
    for (const file of ["styles/ui/main.css", "styles/one-ui/config.css"]) {
      resources.push(
        lumine.styles.addStyleSheet(fs.readFileSync(path.join(themePath, file), "utf8"), {
          priority: 1000,
        }),
      );
    }
    const first = addItem("left", "First long tool title", { iconName: "tools" });
    const second = addItem("left", "Second long tool title", { iconName: "tools" });
    lumine.workspace.getLeftDock().show();
    Object.assign(first.bar.element.style, {
      position: "fixed",
      left: "20px",
      top: "40px",
      width: "400px",
      display: "flex",
    });
    await waitForFrames(() => first.tab.element.getBoundingClientRect().width > 60);
    first.bar.layout.lockWidths();
    lumine.config.set("tabs.dockTabsMode", "icons");
    const workspace = lumine.workspace.getElement();
    for (const sizing of ["even", "maximum", "minimum"]) {
      workspace.setAttribute("ui-tabsizing", sizing);
      first.pane.activateItem(first.item);
      await waitForFrames(() => true);
      const width = first.tab.element.getBoundingClientRect().width;
      assert.ok(width >= 32);
      assert.ok(width < 60);
      assert.ok(isCloseTo(second.tab.element.getBoundingClientRect().width, width, 0));
      assert.equal(getComputedStyle(first.tab.element, "::before").display, "none");
      assert.equal(getComputedStyle(first.tab.itemTitle).marginTop, "0px");
      assert.equal(getComputedStyle(first.tab.itemTitle).marginBottom, "0px");
      assert.equal(getComputedStyle(first.tab.itemTitle).borderRadius, "0px");
      assert.ok(
        isCloseTo(
          first.tab.itemTitle.getBoundingClientRect().height,
          first.tab.element.getBoundingClientRect().height,
          0,
        ),
      );
      first.pane.activateItem(second.item);
      assert.ok(isCloseTo(second.tab.element.getBoundingClientRect().width, width, 0));
    }
    lumine.config.set("tabs.dockTabsMode", "titles");
    await waitForFrames(() => first.tab.element.getBoundingClientRect().width > 60);
    assert.ok(first.tab.element.getBoundingClientRect().width > 60);
    assert.notEqual(
      getComputedStyle(first.tab.itemTitle.querySelector(".tab-label")).display,
      "none",
    );
  });

  it("activates icon tabs and closes them through middle-click or their context command", async () => {
    lumine.config.set("tabs.dockTabsMode", "icons");
    const permanent = addItem("bottom", "Permanent view", { iconName: "tools", permanent: true });
    const middle = addItem("bottom", "Closable view", { iconName: "tools" });
    const context = addItem("bottom", "Another view", { iconName: "tools" });
    lumine.workspace.getBottomDock().show();
    permanent.pane.activateItem(permanent.item);

    mouse(middle.tab.itemTitle, "mousedown");
    mouse(middle.tab.itemTitle, "mouseup");
    mouse(middle.tab.itemTitle, "click");
    assert.equal(middle.pane.getActiveItem(), middle.item);

    mouse(middle.tab.itemTitle, "auxclick", 1);
    await flushMicrotasks();
    assert.ok(!middle.pane.getItems().includes(middle.item));
    assert.ok(permanent.pane.getItems().includes(permanent.item));
    assert.equal(lumine.commands.canDispatch(permanent.tab.itemTitle, "tabs:close-tab"), false);

    const rows = lumine.contextMenu.templateForElement(context.tab.itemTitle);
    assert.equal(rows.find((row) => row.label === "Close Tab")?.command, "tabs:close-tab");
    await lumine.commands.dispatch(context.tab.itemTitle, "tabs:close-tab");
    await flushMicrotasks();
    assert.deepEqual(context.pane.getItems(), [permanent.item]);
  });
});
