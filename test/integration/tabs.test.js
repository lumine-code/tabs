const { describe, beforeEach, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");

function isCloseTo(actual, expected, precision = 2) {
  if (actual === null || expected === null) throw new TypeError("Expected numbers");
  if (Math.abs(expected) === Infinity) return actual === expected;
  const scale = 10 ** (precision + 1);
  return Math.round(Math.abs(expected - actual) * scale) <= (10 ** -precision / 2) * scale;
}
const _ = require("@lumine-code/underscore-plus");
const fs = require("fs");
const path = require("path");
const temp = require("@lumine-code/fs-temp");
const TabBarView = require("../../lib/tab-bar-view");
const TabCommands = require("../../lib/tab-commands");
let {
  triggerMouseEvent,
  triggerClickEvent,
  buildDragEvents,
  buildDragEvent,
  buildWheelEvent,
  buildWheelPlusShiftEvent,
} = require("../../spec/event-helpers.js");

describe("Tabs package main", () => {
  let centerElement = null;

  beforeEach(async () => {
    centerElement = lumine.workspace.getCenter().paneContainer.getElement();

    await lumine.workspace.open("sample.js");

    await lumine.packages.activatePackage("tabs");
  });

  describe(".activate()", () =>
    it("appends a tab bar all existing and new panes", () => {
      globalThis.attachToDOM(centerElement);
      assert.equal(centerElement.querySelectorAll(".pane").length, 1);
      assert.equal(centerElement.querySelectorAll(".pane > .tab-bar").length, 1);

      const pane = lumine.workspace.getActivePane();
      pane.splitRight();

      assert.equal(centerElement.querySelectorAll(".pane").length, 2);
      const tabBars = centerElement.querySelectorAll(".pane > .tab-bar");
      assert.equal(tabBars.length, 2);
      assert.equal(tabBars[1].getAttribute("location"), "center");
    }));

  describe(".deactivate()", () =>
    it("removes all tab bar views and stops adding them to new panes", async () => {
      const pane = lumine.workspace.getActivePane();
      pane.splitRight();
      globalThis.attachToDOM(centerElement);
      assert.equal(centerElement.querySelectorAll(".pane").length, 2);
      assert.equal(centerElement.querySelectorAll(".pane > .tab-bar").length, 2);

      await Promise.resolve(lumine.packages.deactivatePackage("tabs")); // Wrapped so works with Promise & non-Promise deactivate

      assert.equal(centerElement.querySelectorAll(".pane").length, 2);
      assert.ok(centerElement.querySelectorAll(".pane > .tab-bar").length === 0);

      pane.splitRight();
      assert.equal(centerElement.querySelectorAll(".pane").length, 3);
      assert.ok(centerElement.querySelectorAll(".pane > .tab-bar").length === 0);
    }));

  describe("the tab bar's context menu", () => {
    let tabBarElement = null;

    const labelsFor = (target) =>
      lumine.contextMenu.templateForElement(target).map((item) => item.label);

    beforeEach(() => {
      globalThis.attachToDOM(centerElement);
      tabBarElement = centerElement.querySelector(".pane > .tab-bar");
    });

    it("offers the pane-wide items on the bar's empty space", () => {
      const labels = labelsFor(tabBarElement);
      assert.ok(labels.includes("Reopen Closed Tab"));
      assert.ok(labels.includes("Close Unmodified Tabs in Pane"));
      assert.ok(labels.includes("Close All Tabs in Pane"));
      assert.ok(labels.includes("Close Pane"));
      // Nothing out there names a tab, so the tab's own items stay out.
      assert.ok(!labels.includes("Close Tab"));
      assert.ok(!labels.includes("Split Up"));
    });

    it("offers the tab's own items on a tab, with one Close Pane after the tab actions", () => {
      const labels = labelsFor(tabBarElement.querySelector(".tab"));
      assert.ok(labels.includes("Close Tab"));
      assert.ok(labels.includes("Close All Tabs in Pane"));
      // The four splits are core's own rows, written flat rather than nested.
      assert.deepEqual(labels.slice(labels.indexOf("Split Up"), labels.indexOf("Split Up") + 4), [
        "Split Up",
        "Split Down",
        "Split Left",
        "Split Right",
      ]);
      assert.ok(labels.includes("Detach Tab"));
      assert.ok(labels.indexOf("Close Pane") > labels.indexOf("Detach Pane"));
      // The tab declares Close Pane and the bar's copy is gated out, so the
      // single row is not the label collision `merge` would have hidden.
      assert.equal(labels.filter((label) => label === "Close Pane").length, 1);
    });

    it("places dock actions after Close Pane on dock tabs and the bar", async () => {
      const centerTab = tabBarElement.querySelector(".tab");
      const dock = lumine.workspace.getLeftDock();
      const dockItem = {
        getAllowedLocations: () => ["left"],
        element: document.createElement("div"),
        getTitle() {
          return "Dock Item";
        },
      };
      dock.getActivePane().addItem(dockItem);
      const dockTab = dock.getElement().querySelector(".tab");

      assert.ok(!labelsFor(centerTab).includes("Hide Dock"));
      assert.ok(labelsFor(dockTab).includes("Hide Dock"));
      const shrink = "Close Pane and Shrink Dock";
      assert.ok(!labelsFor(centerTab).includes(shrink));
      for (const target of [dockTab, dockTab.closest(".tab-bar")]) {
        const labels = labelsFor(target);
        assert.equal(labels.filter((label) => label === shrink).length, 1);
        assert.equal(labels.indexOf(shrink), labels.indexOf("Close Pane") + 1);
        assert.equal(
          lumine.contextMenu.templateForElement(target).find((row) => row.label === shrink).command,
          "dock:close-pane-and-shrink",
        );
      }

      globalThis.attachToDOM(lumine.workspace.getElement());
      dock.show();
      await lumine.commands.dispatch(dockTab, "dock:hide");
      assert.equal(dock.isVisible(), false);
    });
  });
});

describe("TabBarView", () => {
  let editor2, commands;
  let [deserializerDisposable, item1, item2, editor1, pane, tabBar, transferScope] = Array.from([]);

  class TestView {
    getAllowedLocations() {
      return ["center", "left", "right", "bottom"];
    }
    static deserialize({ title, longTitle, iconName }) {
      return new TestView(title, longTitle, iconName);
    }
    constructor(title, longTitle, iconName, pathURI, isPermanentDockItem) {
      this.title = title;
      this.longTitle = longTitle;
      this.iconName = iconName;
      this.pathURI = pathURI;
      this._isPermanentDockItem = isPermanentDockItem;
      this.element = document.createElement("div");
      this.element.textContent = this.title;
      if (isPermanentDockItem != null) {
        this.isPermanentDockItem = () => isPermanentDockItem;
      }
    }
    getTitle() {
      return this.title;
    }
    getLongTitle() {
      return this.longTitle;
    }
    getURI() {
      return this.pathURI;
    }
    getIconName() {
      return this.iconName;
    }
    serialize() {
      return {
        deserializer: "TestView",
        title: this.title,
        longTitle: this.longTitle,
        iconName: this.iconName,
      };
    }
    copy() {
      return new TestView(this.title, this.longTitle, this.iconName);
    }
    onDidChangeTitle(callback) {
      if (this.titleCallbacks == null) {
        this.titleCallbacks = [];
      }
      this.titleCallbacks.push(callback);
      return { dispose: () => _.remove(this.titleCallbacks, callback) };
    }
    emitTitleChanged() {
      return Array.from(this.titleCallbacks != null ? this.titleCallbacks : []).map((callback) =>
        callback(),
      );
    }
    onDidChangeIcon(callback) {
      if (this.iconCallbacks == null) {
        this.iconCallbacks = [];
      }
      this.iconCallbacks.push(callback);
      return { dispose: () => _.remove(this.iconCallbacks, callback) };
    }
    emitIconChanged() {
      return Array.from(this.iconCallbacks != null ? this.iconCallbacks : []).map((callback) =>
        callback(),
      );
    }
    getFileState() {
      return this.fileState ?? "unmodified";
    }
    onDidChangeFileState(callback) {
      if (this.fileStateCallbacks == null) {
        this.fileStateCallbacks = [];
      }
      this.fileStateCallbacks.push(callback);
      return { dispose: () => _.remove(this.fileStateCallbacks, callback) };
    }
    emitFileStateChanged(fileState) {
      this.fileState = fileState;
      return Array.from(this.fileStateCallbacks ?? []).map((callback) => callback(fileState));
    }
  }

  beforeEach(async () => {
    deserializerDisposable = lumine.deserializers.add(TestView);
    item1 = new TestView("Item 1", undefined, "squirrel", "sample.js");
    item2 = new TestView("Item 2");

    await lumine.workspace.open("sample.js");

    editor1 = lumine.workspace.getActiveTextEditor();
    pane = lumine.workspace.getActivePane();
    pane.addItem(item1, { index: 0 });
    pane.addItem(item2, { index: 2 });
    pane.activateItem(item2);
    transferScope = lumine.paneItemTransfers.createScope();
    tabBar = new TabBarView(pane, "center", transferScope);
    commands = new TabCommands(new Map([[pane, tabBar]]));
    globalThis.attachToDOM(lumine.workspace.getElement());
  });

  afterEach(() => {
    commands.dispose();
    tabBar.destroy();
    transferScope.dispose();
    deserializerDisposable.dispose();
  });

  describe("when tabs reach the end of the bar", () => {
    it("exposes whether the full bar is occupied", (testContext) => {
      const lastTab = tabBar.getTabs()[tabBar.getTabs().length - 1].element;
      const returnValue = {
        width: 300,
        right: 300,
      };
      testContext.mock.method(tabBar.element, "getBoundingClientRect", () => returnValue);
      const lastTabRect = testContext.mock.method(
        lastTab,
        "getBoundingClientRect",
        ((value) => () => {
          return value;
        })({
          right: 240,
        }),
      );

      assert.equal(tabBar.layout.updateOccupancy(), false);
      assert.equal(tabBar.element.classList.contains("is-fully-occupied"), false);

      lastTabRect.mock.mockImplementation(
        ((value) => () => {
          return value;
        })({ right: 300 }),
      );
      assert.equal(tabBar.layout.updateOccupancy(), true);
      assert.equal(tabBar.element.classList.contains("is-fully-occupied"), true);
    });
  });

  describe("when an item's file state changes", () => {
    it("exposes exactly one mutually exclusive state on the item's tab", () => {
      const tab = tabBar.tabAtIndex(0);
      assert.equal(tab.item, item1);
      assert.equal(tab.element.dataset.fileState, "unmodified");

      for (const fileState of ["modified", "conflicted", "removed", "unmodified"]) {
        item1.emitFileStateChanged(fileState);
        assert.equal(tab.element.dataset.fileState, fileState);
      }
    });
  });

  describe("when the mouse is moved over the tab bar", () =>
    it("fixes the width on every tab", () => {
      globalThis.attachToDOM(tabBar.element);

      triggerMouseEvent("mouseenter", tabBar.element);

      const initialWidth1 = tabBar.tabAtIndex(0).element.getBoundingClientRect().width.toFixed(0);
      const initialWidth2 = tabBar.tabAtIndex(2).element.getBoundingClientRect().width.toFixed(0);

      // Minor OS differences cause fractional-pixel differences so ignore fractional part
      assert.equal(
        parseFloat(tabBar.tabAtIndex(0).element.style.maxWidth.replace("px", "")).toFixed(0),
        initialWidth1,
      );
      assert.equal(
        parseFloat(tabBar.tabAtIndex(2).element.style.maxWidth.replace("px", "")).toFixed(0),
        initialWidth2,
      );
    }));

  describe("when the mouse is moved away from the tab bar", () =>
    it("resets the width on every tab", () => {
      globalThis.attachToDOM(tabBar.element);

      triggerMouseEvent("mouseenter", tabBar.element);
      triggerMouseEvent("mouseleave", tabBar.element);

      assert.equal(tabBar.tabAtIndex(0).element.style.maxWidth, "");
      assert.equal(tabBar.tabAtIndex(1).element.style.maxWidth, "");
    }));

  it("keeps widths stable while closing hovered tabs and fills the bar immediately on mouseleave", async () => {
    const sheet = lumine.styles.addStyleSheet(
      fs.readFileSync(path.join(__dirname, "../../styles/main.css"), "utf8"),
      { priority: 1000 },
    );
    try {
      tabBar.element.style.width = "300px";
      globalThis.attachToDOM(tabBar.element);
      const tabs = tabBar.getTabs();
      const widths = tabs.map((tab) => tab.element.getBoundingClientRect().width);
      triggerMouseEvent("mouseenter", tabBar.element);
      for (const tab of tabs) {
        for (const animation of tab.element.getAnimations()) animation.finish();
      }

      await tabBar.closeTab(tabs[0]);

      const remaining = tabBar.getTabs();
      for (const [index, tab] of remaining.entries()) {
        assert.ok(isCloseTo(tab.element.getBoundingClientRect().width, widths[index + 1], 1));
      }

      triggerMouseEvent("mouseleave", tabBar.element);

      const occupiedWidth = remaining.reduce(
        (sum, tab) => sum + tab.element.getBoundingClientRect().width,
        0,
      );
      assert.ok(isCloseTo(occupiedWidth, tabBar.element.getBoundingClientRect().width, 1));
    } finally {
      sheet.dispose();
    }
  });

  describe("when a drag leave event moves the mouse from the tab bar", () =>
    it("resets the width on every tab", () => {
      globalThis.attachToDOM(tabBar.element);

      triggerMouseEvent("mouseenter", tabBar.element);
      triggerMouseEvent("dragleave", tabBar.element);

      assert.equal(tabBar.tabAtIndex(0).element.style.maxWidth, "");
      assert.equal(tabBar.tabAtIndex(1).element.style.maxWidth, "");
    }));

  describe("when a tab drag ends without leaving the bar", () =>
    it("resets the width on every tab", () => {
      globalThis.attachToDOM(tabBar.element);
      const dragged = tabBar.tabAtIndex(0).element;
      const [dragStartEvent] = buildDragEvents(dragged, tabBar.element);

      triggerMouseEvent("mouseenter", tabBar.element);
      dragged.dispatchEvent(dragStartEvent);
      dragged.dispatchEvent(buildDragEvent("dragend", dragged, dragStartEvent.dataTransfer));

      assert.equal(tabBar.tabAtIndex(0).element.style.maxWidth, "");
      assert.equal(tabBar.tabAtIndex(1).element.style.maxWidth, "");
    }));

  describe(".initialize(pane)", () => {
    it("creates a tab for each item on the tab bar's parent pane", () => {
      assert.equal(pane.getItems().length, 3);
      assert.equal(tabBar.element.querySelectorAll(".tab").length, 3);

      assert.equal(
        tabBar.element.querySelectorAll(".tab")[0].querySelector(".title").textContent,
        item1.getTitle(),
      );
      assert.equal(
        tabBar.element.querySelectorAll(".tab")[0].querySelector(".title").dataset.name,
        undefined,
      );
      assert.equal(
        tabBar.element.querySelectorAll(".tab")[0].querySelector(".title").dataset.path,
        undefined,
      );
      assert.equal(tabBar.element.querySelectorAll(".tab")[0].dataset.type, "TestView");

      assert.equal(
        tabBar.element.querySelectorAll(".tab")[1].querySelector(".title").textContent,
        editor1.getTitle(),
      );
      assert.equal(
        tabBar.element.querySelectorAll(".tab")[1].querySelector(".title").dataset.name,
        path.basename(editor1.getPath()),
      );
      assert.equal(
        tabBar.element.querySelectorAll(".tab")[1].querySelector(".title").dataset.path,
        editor1.getPath(),
      );
      assert.equal(tabBar.element.querySelectorAll(".tab")[1].dataset.type, "TextEditor");

      assert.equal(
        tabBar.element.querySelectorAll(".tab")[2].querySelector(".title").textContent,
        item2.getTitle(),
      );
      assert.equal(
        tabBar.element.querySelectorAll(".tab")[2].querySelector(".title").dataset.name,
        undefined,
      );
      assert.equal(
        tabBar.element.querySelectorAll(".tab")[2].querySelector(".title").dataset.path,
        undefined,
      );
      assert.equal(tabBar.element.querySelectorAll(".tab")[0].dataset.type, "TestView");
    });

    it("highlights the tab for the active pane item", () =>
      assert.ok(tabBar.element.querySelectorAll(".tab")[2].classList.contains("active")));

    it("emits a warning when ::onDid... functions are not valid Disposables", (testContext) => {
      class BadView {
        canCopy() {
          return false;
        }
        constructor() {
          this.element = document.createElement("div");
        }
        getTitle() {
          return "Anything";
        }
        onDidChangeTitle() {}
        onDidChangeIcon() {}
        onDidChangeFileState() {}
        onDidSave() {}
        onDidChangePath() {}
      }

      const warnings = [];
      testContext.mock.method(console, "warn", (message, object) =>
        warnings.push({ message, object }),
      );

      const badItem = new BadView("Item 3");
      pane.addItem(badItem);

      const messages = warnings.map(({ message }) => message);
      for (const hook of [
        "onDidChangeTitle",
        "onDidChangePath",
        "onDidChangeIcon",
        "onDidChangeFileState",
        "onDidSave",
      ])
        assert.equal(
          messages.some((message) => message.includes(hook)),
          true,
        );
      assert.equal(
        warnings.every(({ object }) => object === badItem),
        true,
      );
    });
  });

  describe("when the active pane item changes", () =>
    it("highlights the tab for the new active pane item", () => {
      pane.activateItem(item1);
      assert.equal(tabBar.element.querySelectorAll(".active").length, 1);
      assert.ok(tabBar.element.querySelectorAll(".tab")[0].classList.contains("active"));

      pane.activateItem(item2);
      assert.equal(tabBar.element.querySelectorAll(".active").length, 1);
      assert.ok(tabBar.element.querySelectorAll(".tab")[2].classList.contains("active"));
    }));

  describe("when a new item is added to the pane", () => {
    it("sets modified on a new tab whose item is initially modified", async () => {
      const editor2 = await lumine.workspace.createItemForURI("sample.txt");

      editor2.insertText("x");
      pane.activateItem(editor2);
      assert.equal(tabBar.tabForItem(editor2).element.dataset.fileState, "modified");
    });

    describe("when addNewTabsAtEnd is set to true in package settings", () => {
      it("adds a tab for the new item at the end of the tab bar", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", true);
        const item3 = new TestView("Item 3");
        pane.activateItem(item3);
        assert.equal(tabBar.element.querySelectorAll(".tab").length, 4);
        assert.match(
          tabBar.tabAtIndex(3).element.querySelector(".title").textContent,
          new RegExp("Item 3"),
        );
      });

      it("puts the new tab at the last index of the pane's items", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", true);
        const item3 = new TestView("Item 3");
        // activate item1 so default is to add immediately after
        pane.activateItem(item1);
        pane.activateItem(item3);
        assert.deepEqual(pane.getItems()[pane.getItems().length - 1], item3);
      });
    });

    describe("when addNewTabsAtEnd is set to false in package settings", () =>
      it("adds a tab for the new item at the same index as the item in the pane", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", false);
        pane.activateItem(item1);
        const item3 = new TestView("Item 3");
        pane.activateItem(item3);
        assert.equal(tabBar.element.querySelectorAll(".tab").length, 4);
        assert.match(
          tabBar.tabAtIndex(1).element.querySelector(".title").textContent,
          new RegExp("Item 3"),
        );
      }));
  });

  describe("when an item is removed from the pane", () => {
    it("removes the item's tab from the tab bar", () => {
      pane.destroyItem(item2);
      assert.equal(tabBar.getTabs().length, 2);
      assert.doesNotMatch(tabBar.element.textContent, new RegExp("Item 2"));
    });

    it("releases the remaining widths when the dragged tab moves to another pane", () => {
      globalThis.attachToDOM(tabBar.element);
      const movedTab = tabBar.tabForItem(item1).element;
      const [dragStartEvent] = buildDragEvents(movedTab, tabBar.element);
      const targetPane = pane.splitRight();

      triggerMouseEvent("mouseenter", tabBar.element);
      movedTab.dispatchEvent(dragStartEvent);
      pane.moveItemToPane(item1, targetPane, 0);

      assert.equal(tabBar.tabAtIndex(0).element.style.maxWidth, "");
      assert.equal(tabBar.tabAtIndex(1).element.style.maxWidth, "");
    });

    it("updates the titles of the remaining tabs", () => {
      assert.match(tabBar.tabForItem(item2).element.textContent, new RegExp("Item 2"));
      item2.longTitle = "2";
      const item2a = new TestView("Item 2");
      item2a.longTitle = "2a";
      pane.activateItem(item2a);
      assert.match(tabBar.tabForItem(item2).element.textContent, new RegExp("2"));
      assert.match(tabBar.tabForItem(item2a).element.textContent, new RegExp("2a"));
      pane.destroyItem(item2a);
      assert.match(tabBar.tabForItem(item2).element.textContent, new RegExp("Item 2"));
    });
  });

  describe("when a tab is clicked", () => {
    it("shows the associated item on the pane and focuses the pane", (testContext) => {
      testContext.mock.method(pane, "activate", () => {});

      let { mousedown, click } = triggerClickEvent(tabBar.tabAtIndex(0).element, { button: 0 });
      assert.equal(pane.getActiveItem(), pane.getItems()[0]);
      // allows dragging
      assert.equal(mousedown.defaultPrevented, false);
      assert.equal(click.defaultPrevented, true);

      ({ mousedown, click } = triggerClickEvent(tabBar.tabAtIndex(2).element, { button: 0 }));
      assert.equal(pane.getActiveItem(), pane.getItems()[2]);
      // allows dragging
      assert.equal(mousedown.defaultPrevented, false);
      assert.equal(click.defaultPrevented, true);
      assert.equal(pane.activate.mock.callCount(), 2);
    });

    it("focuses the pane item when the active tab is clicked", () => {
      const paneElement = pane.getElement();
      paneElement.insertBefore(tabBar.element, paneElement.firstChild);
      globalThis.attachToDOM(paneElement);
      pane.activateItem(editor1);

      tabBar.element.focus();
      assert.equal(document.activeElement, tabBar.element);

      triggerClickEvent(tabBar.tabForItem(editor1).element, { button: 0 });

      assert.equal(lumine.views.getView(editor1).contains(document.activeElement), true);
    });

    it("can reorder tabs while the pane item has focus", () => {
      const paneElement = pane.getElement();
      paneElement.insertBefore(tabBar.element, paneElement.firstChild);
      globalThis.attachToDOM(lumine.workspace.getElement());
      pane.activateItem(editor1);
      pane.activate();

      const editorElement = lumine.views.getView(editor1);
      editorElement.focus();
      const press = (key) =>
        lumine.keymaps.handleKeyboardEvent(
          lumine.keymaps.constructor.buildKeydownEvent(key, {
            ctrl: true,
            shift: true,
            target: document.activeElement,
          }),
        );

      press("pageup");
      assert.deepEqual(pane.getItems(), [editor1, item1, item2]);

      press("pagedown");
      assert.deepEqual(pane.getItems(), [item1, editor1, item2]);
    });

    it("closes the tab when middle clicked", () => {
      const { click } = triggerClickEvent(tabBar.tabForItem(editor1).element, { button: 1 });

      assert.equal(pane.getItems().length, 2);
      assert.equal(pane.getItems().indexOf(editor1), -1);
      assert.ok(editor1.isDestroyed());
      assert.equal(tabBar.getTabs().length, 2);
      assert.doesNotMatch(tabBar.element.textContent, new RegExp("sample.js"));

      assert.equal(click.defaultPrevented, true);
    });

    it("doesn't switch tab when right clicked", (testContext) => {
      testContext.mock.method(pane, "activate", () => {});

      const { mousedown } = triggerClickEvent(tabBar.tabAtIndex(0).element, { button: 2 });
      assert.notEqual(pane.getActiveItem(), pane.getItems()[0]);
      assert.equal(mousedown.defaultPrevented, true);

      // We don't switch tabs, but the pane should still be activated
      // because of the mouse click
      assert.ok(pane.activate.mock.callCount() > 0);
    });

    for (const platform of ["win32", "linux", "darwin"]) {
      it(`treats Ctrl-click as contextual only on macOS (${platform})`, () => {
        const descriptor = Object.getOwnPropertyDescriptor(process, "platform");
        Object.defineProperty(process, "platform", { ...descriptor, value: platform });
        try {
          const { mousedown } = triggerClickEvent(tabBar.tabAtIndex(0).element, {
            button: 0,
            ctrlKey: true,
          });
          assert.equal(pane.getActiveItem() === pane.getItems()[0], platform !== "darwin");
          if (platform === "darwin") assert.equal(mousedown.defaultPrevented, true);
          else assert.equal(mousedown.defaultPrevented, false);
        } finally {
          Object.defineProperty(process, "platform", descriptor);
        }
      });
    }
  });

  describe("when a tab's close icon is clicked", () =>
    it("destroys the tab's item on the pane", () => {
      tabBar.tabForItem(editor1).element.querySelector(".close-icon").click();
      assert.equal(pane.getItems().length, 2);
      assert.equal(pane.getItems().indexOf(editor1), -1);
      assert.ok(editor1.isDestroyed());
      assert.equal(tabBar.getTabs().length, 2);
      assert.doesNotMatch(tabBar.element.textContent, new RegExp("sample.js"));
    }));

  describe("when an item is activated", () => {
    let [item3] = Array.from([]);
    beforeEach(() => {
      item3 = new TestView("Item 3");
      pane.activateItem(item3);

      // Set up styles so the tab bar has a scrollbar
      tabBar.element.style.display = "flex";
      tabBar.element.style.overflowX = "scroll";
      tabBar.element.style.margin = "0";

      const container = document.createElement("div");
      container.style.width = "150px";
      container.appendChild(tabBar.element);
      globalThis.attachToDOM(container);

      // Pin the tab widths so that which tabs are visible does not depend on
      // the platform's font metrics: three 45px tabs fit the 150px container,
      // the fourth overflows.
      const style = document.createElement("style");
      style.textContent = ".tab-bar .tab { width: 45px; flex: none; }";
      globalThis.attachToDOM(style);

      // Expect there to be content to scroll
      assert.ok(tabBar.element.scrollWidth > tabBar.element.clientWidth);
    });

    it("does not scroll to the item when it is visible", () => {
      pane.activateItem(item1);
      assert.ok(tabBar.element.scrollLeft === 0);

      pane.activateItem(editor1);
      assert.ok(tabBar.element.scrollLeft === 0);

      pane.activateItem(item2);
      assert.ok(tabBar.element.scrollLeft === 0);

      pane.activateItem(item3);
      assert.ok(!(tabBar.element.scrollLeft === 0));
    });

    it("scrolls to the item when it isn't completely visible", () => {
      tabBar.element.scrollLeft = 5;
      assert.equal(tabBar.element.scrollLeft, 5); // This can be 0 if there is no horizontal scrollbar

      pane.activateItem(item1);
      assert.ok(tabBar.element.scrollLeft === 0);

      pane.activateItem(item3);
      assert.equal(
        tabBar.element.scrollLeft,
        tabBar.element.scrollWidth - tabBar.element.clientWidth,
      );
    });
  });

  describe("when a tab item's title changes", () =>
    it("updates the title of the item's tab", () => {
      editor1.buffer.setPath("/this/is-a/test.txt");
      assert.match(tabBar.tabForItem(editor1).element.textContent, new RegExp("test.txt"));
    }));

  describe("when two tabs have the same title", () =>
    it("displays the long title on the tab if it's available from the item", () => {
      item1.title = "Old Man";
      item1.longTitle = "Grumpy Old Man";
      item1.emitTitleChanged();
      item2.title = "Old Man";
      item2.longTitle = "Jolly Old Man";
      item2.emitTitleChanged();

      assert.match(tabBar.tabForItem(item1).element.textContent, new RegExp("Grumpy Old Man"));
      assert.match(tabBar.tabForItem(item2).element.textContent, new RegExp("Jolly Old Man"));

      item2.longTitle = undefined;
      item2.emitTitleChanged();

      assert.match(tabBar.tabForItem(item1).element.textContent, new RegExp("Grumpy Old Man"));
      assert.match(tabBar.tabForItem(item2).element.textContent, new RegExp("Old Man"));
    }));

  describe("the close button", () => {
    it("is present in the center, regardless of the value returned by isPermanentDockItem()", () => {
      const item3 = new TestView("Item 3", undefined, "squirrel", "sample.js");
      assert.equal(item3.isPermanentDockItem, undefined);
      const item4 = new TestView("Item 4", undefined, "squirrel", "sample.js", true);
      assert.equal(typeof item4.isPermanentDockItem, "function");
      const item5 = new TestView("Item 5", undefined, "squirrel", "sample.js", false);
      assert.equal(typeof item5.isPermanentDockItem, "function");
      pane.activateItem(item3);
      pane.activateItem(item4);
      pane.activateItem(item5);
      const tabs = tabBar.element.querySelectorAll(".tab");
      assert.notDeepEqual(tabs[2].querySelector(".close-icon"), null);
      assert.notDeepEqual(tabs[3].querySelector(".close-icon"), null);
      assert.notDeepEqual(tabs[4].querySelector(".close-icon"), null);
    });

    if (lumine.workspace.getRightDock == null) {
      return;
    }
    describe("in docks", () => {
      beforeEach(() => {
        pane = lumine.workspace.getRightDock().getActivePane();
        tabBar = new TabBarView(pane, "right", transferScope);
      });

      it("isn't shown if the method returns true", () => {
        item1 = new TestView("Item 1", undefined, "squirrel", "sample.js", true);
        assert.equal(typeof item1.isPermanentDockItem, "function");
        pane.activateItem(item1);
        const tab = tabBar.element.querySelector(".tab");
        assert.deepEqual(tab.querySelector(".close-icon"), null);
      });

      it("is shown if the method returns false", () => {
        item1 = new TestView("Item 1", undefined, "squirrel", "sample.js", false);
        assert.equal(typeof item1.isPermanentDockItem, "function");
        pane.activateItem(item1);
        const tab = tabBar.element.querySelector(".tab");
        assert.notEqual(tab.querySelector(".close-icon"), undefined);
      });

      it("is shown if the method doesn't exist", () => {
        item1 = new TestView("Item 1", undefined, "squirrel", "sample.js");
        assert.equal(item1.isPermanentDockItem, undefined);
        pane.activateItem(item1);
        const tab = tabBar.element.querySelector(".tab");
        assert.notDeepEqual(tab.querySelector(".close-icon"), null);
      });
    });
  });

  describe("when an item has an icon defined", () => {
    it("displays the icon on the tab", () => {
      assert.ok(
        tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon"),
      );
      assert.ok(
        tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon-squirrel"),
      );
    });

    it("falls back to the item's path if its named icon is removed", () => {
      item1.getIconName = null;
      item1.emitIconChanged();
      assert.ok(
        tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon-file-text"),
      );
      assert.ok(
        !tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon-squirrel"),
      );
    });

    it("updates the icon on the tab if the icon is changed", () => {
      item1.getIconName = () => "zap";
      item1.emitIconChanged();
      assert.ok(
        tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon"),
      );
      assert.ok(
        tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon-zap"),
      );
    });

    describe("when showIcon is set to true in package settings", () => {
      beforeEach(async (testContext) => {
        testContext.mock.method(tabBar.tabForItem(item1), "updateIconVisibility");

        lumine.config.set("tabs.showIcons", true);

        await conditionPromise(
          () => tabBar.tabForItem(item1).updateIconVisibility.mock.callCount() > 0,
        );

        tabBar.tabForItem(item1).updateIconVisibility.mock.resetCalls();
      });

      it("doesn't hide the icon", () =>
        assert.ok(
          !tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("hide-icon"),
        ));

      it("hides the icon from the tab when showIcon is changed to false", async () => {
        lumine.config.set("tabs.showIcons", false);

        await conditionPromise(
          () => tabBar.tabForItem(item1).updateIconVisibility.mock.callCount() > 0,
        );

        assert.ok(
          tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("hide-icon"),
        );
      });
    });

    describe("when showIcon is set to false in package settings", () => {
      beforeEach(async (testContext) => {
        testContext.mock.method(tabBar.tabForItem(item1), "updateIconVisibility");

        lumine.config.set("tabs.showIcons", false);

        await conditionPromise(
          () => tabBar.tabForItem(item1).updateIconVisibility.mock.callCount() > 0,
        );

        tabBar.tabForItem(item1).updateIconVisibility.mock.resetCalls();
      });

      it("hides the icon", () =>
        assert.ok(
          tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("hide-icon"),
        ));

      it("shows the icon on the tab when showIcon is changed to true", async () => {
        lumine.config.set("tabs.showIcons", true);

        await conditionPromise(
          () => tabBar.tabForItem(item1).updateIconVisibility.mock.callCount() > 0,
        );

        assert.ok(
          !tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("hide-icon"),
        );
      });
    });
  });

  describe("when the item doesn't have an icon defined", () => {
    it("doesn't display an icon on the tab", () => {
      assert.ok(
        !tabBar.element
          .querySelectorAll(".tab")[2]
          .querySelector(".title")
          .classList.contains("icon"),
      );
      assert.ok(
        !tabBar.element
          .querySelectorAll(".tab")[2]
          .querySelector(".title")
          .classList.contains("icon-squirrel"),
      );
    });

    it("shows the icon on the tab if an icon is defined", () => {
      item2.getIconName = () => "squirrel";
      item2.emitIconChanged();
      assert.ok(
        tabBar.element
          .querySelectorAll(".tab")[2]
          .querySelector(".title")
          .classList.contains("icon"),
      );
      assert.ok(
        tabBar.element
          .querySelectorAll(".tab")[2]
          .querySelector(".title")
          .classList.contains("icon-squirrel"),
      );
    });
  });

  describe("when a tab item's file state changes", () =>
    it("updates the tab's data-file-state attribute", async () => {
      const tab = tabBar.tabForItem(editor1);
      assert.equal(editor1.getFileState(), "unmodified");
      assert.equal(tab.element.dataset.fileState, "unmodified");

      editor1.insertText("x");
      await conditionPromise(() => tab.element.dataset.fileState === "modified", "modified tab");
      assert.equal(editor1.getFileState(), "modified");
      assert.equal(tab.element.dataset.fileState, "modified");

      editor1.undo();
      await conditionPromise(() => tab.element.dataset.fileState === "unmodified", "restored tab");
      assert.equal(editor1.getFileState(), "unmodified");
      assert.equal(tab.element.dataset.fileState, "unmodified");
    }));

  describe("when a pane item moves to a new index", () => {
    // behavior is independent of addNewTabs config
    describe("when addNewTabsAtEnd is set to true in package settings", () =>
      it("updates the order of the tabs to match the new item order", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", true);
        assert.deepEqual(
          tabBar.getTabs().map((tab) => tab.element.textContent),
          ["Item 1", "sample.js", "Item 2"],
        );
        pane.moveItem(item2, 1);
        assert.deepEqual(
          tabBar.getTabs().map((tab) => tab.element.textContent),
          ["Item 1", "Item 2", "sample.js"],
        );
        pane.moveItem(editor1, 0);
        assert.deepEqual(
          tabBar.getTabs().map((tab) => tab.element.textContent),
          ["sample.js", "Item 1", "Item 2"],
        );
        pane.moveItem(item1, 2);
        assert.deepEqual(
          tabBar.getTabs().map((tab) => tab.element.textContent),
          ["sample.js", "Item 2", "Item 1"],
        );
      }));

    describe("when addNewTabsAtEnd is set to false in package settings", () =>
      it("updates the order of the tabs to match the new item order", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", false);
        assert.deepEqual(
          tabBar.getTabs().map((tab) => tab.element.textContent),
          ["Item 1", "sample.js", "Item 2"],
        );
        pane.moveItem(item2, 1);
        assert.deepEqual(
          tabBar.getTabs().map((tab) => tab.element.textContent),
          ["Item 1", "Item 2", "sample.js"],
        );
        pane.moveItem(editor1, 0);
        assert.deepEqual(
          tabBar.getTabs().map((tab) => tab.element.textContent),
          ["sample.js", "Item 1", "Item 2"],
        );
        pane.moveItem(item1, 2);
        assert.deepEqual(
          tabBar.getTabs().map((tab) => tab.element.textContent),
          ["sample.js", "Item 2", "Item 1"],
        );
      }));
  });

  describe("context menu commands", () => {
    beforeEach(() => {
      const paneElement = pane.getElement();
      return paneElement.insertBefore(tabBar.element, paneElement.firstChild);
    });

    describe("when tabs:close-tab is fired", () =>
      it("closes the active tab", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:close-tab",
        );
        await flushMicrotasks();
        assert.equal(pane.getItems().length, 2);
        assert.equal(pane.getItems().indexOf(item2), -1);
        assert.equal(tabBar.getTabs().length, 2);
        assert.doesNotMatch(tabBar.element.textContent, new RegExp("Item 2"));
      }));

    describe("when the bar's empty space was right-clicked last", () =>
      it("uses the active tab when a tab command is dispatched on empty bar space", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        triggerClickEvent(tabBar.element, { button: 2 });

        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:close-tab",
        );
        await flushMicrotasks();
        assert.equal(pane.getItems().length, 2);
      }));

    describe("when tabs:close-other-tabs is fired", () =>
      it("closes all other tabs except the active tab", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:close-other-tabs",
        );
        await flushMicrotasks();
        assert.equal(pane.getItems().length, 1);
        assert.equal(tabBar.getTabs().length, 1);
        assert.doesNotMatch(tabBar.element.textContent, new RegExp("sample.js"));
        assert.match(tabBar.element.textContent, new RegExp("Item 2"));
      }));

    describe("when tabs:close-tabs-to-right is fired", () =>
      it("closes only the tabs to the right of the active tab", async () => {
        pane.activateItem(editor1);
        triggerClickEvent(tabBar.tabForItem(editor1).element, { button: 2 });
        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:close-tabs-to-right",
        );
        await flushMicrotasks();
        assert.equal(pane.getItems().length, 2);
        assert.equal(tabBar.getTabs().length, 2);
        assert.doesNotMatch(tabBar.element.textContent, new RegExp("Item 2"));
        assert.match(tabBar.element.textContent, new RegExp("Item 1"));
      }));

    describe("when tabs:close-tabs-to-left is fired", () =>
      it("closes only the tabs to the left of the active tab", async () => {
        pane.activateItem(editor1);
        triggerClickEvent(tabBar.tabForItem(editor1).element, { button: 2 });
        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:close-tabs-to-left",
        );
        await flushMicrotasks();
        assert.equal(pane.getItems().length, 2);
        assert.equal(tabBar.getTabs().length, 2);
        assert.match(tabBar.element.textContent, new RegExp("Item 2"));
        assert.doesNotMatch(tabBar.element.textContent, new RegExp("Item 1"));
      }));

    describe("when tabs:close-all-tabs is fired", () =>
      it("closes all the tabs", async () => {
        assert.ok(pane.getItems().length > 0);
        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:close-all-tabs",
        );
        await flushMicrotasks();
        assert.ok(pane.getItems().length === 0);
      }));

    describe("when tabs:close-saved-tabs is fired", () =>
      it("closes all the saved tabs", async () => {
        item1.fileState = "conflicted";
        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:close-saved-tabs",
        );
        await flushMicrotasks();
        assert.equal(pane.getItems().length, 1);
        assert.equal(pane.getItems()[0], item1);
      }));

    describe("when tabs:split-up is fired", () =>
      it("splits the selected tab up", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        assert.equal(lumine.workspace.getCenter().getPanes().length, 1);

        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:split-up",
        );
        await flushMicrotasks();
        assert.equal(lumine.workspace.getCenter().getPanes().length, 2);
        assert.equal(lumine.workspace.getCenter().getPanes()[1], pane);
        assert.equal(
          lumine.workspace.getCenter().getPanes()[0].getItems()[0].getTitle(),
          item2.getTitle(),
        );
      }));

    describe("when tabs:split-down is fired", () =>
      it("splits the selected tab down", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        assert.equal(lumine.workspace.getCenter().getPanes().length, 1);

        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:split-down",
        );
        await flushMicrotasks();
        assert.equal(lumine.workspace.getCenter().getPanes().length, 2);
        assert.equal(lumine.workspace.getCenter().getPanes()[0], pane);
        assert.equal(
          lumine.workspace.getCenter().getPanes()[1].getItems()[0].getTitle(),
          item2.getTitle(),
        );
      }));

    describe("when tabs:split-left is fired", () =>
      it("splits the selected tab to the left", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        assert.equal(lumine.workspace.getCenter().getPanes().length, 1);

        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:split-left",
        );
        await flushMicrotasks();
        assert.equal(lumine.workspace.getCenter().getPanes().length, 2);
        assert.equal(lumine.workspace.getCenter().getPanes()[1], pane);
        assert.equal(
          lumine.workspace.getCenter().getPanes()[0].getItems()[0].getTitle(),
          item2.getTitle(),
        );
      }));

    describe("when tabs:split-right is fired", () =>
      it("splits the selected tab to the right", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        assert.equal(lumine.workspace.getCenter().getPanes().length, 1);

        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:split-right",
        );
        await flushMicrotasks();
        assert.equal(lumine.workspace.getCenter().getPanes().length, 2);
        assert.equal(lumine.workspace.getCenter().getPanes()[0], pane);
        assert.equal(
          lumine.workspace.getCenter().getPanes()[1].getItems()[0].getTitle(),
          item2.getTitle(),
        );
      }));

    describe("when tabs:open-in-new-window is fired", () => {
      beforeEach((testContext) =>
        testContext.mock.method(
          transferScope,
          "openInNewWindow",
          ((value) => () => {
            return Promise.resolve(value);
          })({}),
        ),
      );

      it("passes the context target to the shared transfer scope without closing it first", () => {
        lumine.commands.dispatch(tabBar.tabForItem(item1).element, "tabs:open-in-new-window");
        assert.deepEqual(
          transferScope.openInNewWindow.mock.calls.map((call) => call.arguments),
          [[pane, item1]],
        );
        assert.equal(pane.getItems().length, 3);
      });

      it("resets the width on every tab before transferring", () => {
        triggerMouseEvent("mouseenter", tabBar.element);
        lumine.commands.dispatch(tabBar.tabForItem(item1).element, "tabs:open-in-new-window");
        assert.equal(tabBar.tabAtIndex(0).element.style.maxWidth, "");
        assert.equal(tabBar.tabAtIndex(1).element.style.maxWidth, "");
      });

      it("uses the active tab when dispatched from the palette", () => {
        item2.pathURI = "fixture://active-transferable-item";
        lumine.commands.dispatch(pane.getElement(), "tabs:open-in-new-window");
        assert.deepEqual(
          transferScope.openInNewWindow.mock.calls.map((call) => call.arguments),
          [[pane, item2]],
        );
      });
    });
  });

  describe("command palette commands", () => {
    let paneElement = null;

    beforeEach(() => (paneElement = pane.getElement()));

    describe("when tabs:close-tab is fired", () => {
      it("closes the active tab", async () => {
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        assert.equal(pane.getItems().length, 2);
        assert.equal(pane.getItems().indexOf(item2), -1);
        assert.equal(tabBar.getTabs().length, 2);
        assert.doesNotMatch(tabBar.element.textContent, new RegExp("Item 2"));
      });

      it("does nothing if no tabs are open", async () => {
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        assert.ok(pane.getItems().length === 0);
        assert.ok(tabBar.getTabs().length === 0);
      });
    });

    describe("when tabs:close-other-tabs is fired", () =>
      it("closes all other tabs except the active tab", async () => {
        lumine.commands.dispatch(paneElement, "tabs:close-other-tabs");
        await flushMicrotasks();
        assert.equal(pane.getItems().length, 1);
        assert.equal(tabBar.getTabs().length, 1);
        assert.doesNotMatch(tabBar.element.textContent, new RegExp("sample.js"));
        assert.match(tabBar.element.textContent, new RegExp("Item 2"));
      }));

    describe("when tabs:close-tabs-to-right is fired", () =>
      it("closes only the tabs to the right of the active tab", async () => {
        pane.activateItem(editor1);
        lumine.commands.dispatch(paneElement, "tabs:close-tabs-to-right");
        await flushMicrotasks();
        assert.equal(pane.getItems().length, 2);
        assert.equal(tabBar.getTabs().length, 2);
        assert.doesNotMatch(tabBar.element.textContent, new RegExp("Item 2"));
        assert.match(tabBar.element.textContent, new RegExp("Item 1"));
      }));

    describe("when tabs:close-all-tabs is fired", () =>
      it("closes all the tabs", async () => {
        assert.ok(pane.getItems().length > 0);
        lumine.commands.dispatch(paneElement, "tabs:close-all-tabs");
        await flushMicrotasks();
        assert.ok(pane.getItems().length === 0);
      }));

    describe("when tabs:close-saved-tabs is fired", () =>
      it("closes all the saved tabs", async () => {
        item1.fileState = "removed";
        lumine.commands.dispatch(paneElement, "tabs:close-saved-tabs");
        await flushMicrotasks();
        assert.equal(pane.getItems().length, 1);
        assert.equal(pane.getItems()[0], item1);
      }));

    describe("when pane:close is fired", () =>
      it("destroys all the tabs within the pane", async (testContext) => {
        const pane2 = (
          await lumine.workspace.copyPaneItem(pane.getActiveItem(), {
            sourcePane: pane,
            splitDirection: "down",
          })
        ).pane;
        const tabBar2 = new TabBarView(pane2, "center", transferScope);
        const tab2 = tabBar2.tabAtIndex(0);
        testContext.mock.method(tab2, "destroy", () => {});

        await Promise.resolve(pane2.close());
        assert.ok(tab2.destroy.mock.callCount() > 0);
      }));
  });

  describe("when the tab bar is double clicked", () =>
    it("opens a new empty editor", (testContext) => {
      const newFileHandler = testContext.mock.fn();
      lumine.commands.add(tabBar.element, "application:new-file", newFileHandler);

      triggerMouseEvent("dblclick", tabBar.getTabs()[0].element);
      assert.ok(newFileHandler.mock.callCount() === 0);

      triggerMouseEvent("dblclick", tabBar.element);
      assert.equal(newFileHandler.mock.callCount(), 1);
    }));

  describe("when the tab bar is right-clicked", () => {
    it("releases widths that a native context menu could otherwise strand", () => {
      globalThis.attachToDOM(tabBar.element);
      triggerMouseEvent("mouseenter", tabBar.element);
      assert.notEqual(tabBar.tabAtIndex(0).element.style.maxWidth, "");

      triggerClickEvent(tabBar.tabAtIndex(0).element, { button: 2 });

      assert.equal(tabBar.tabAtIndex(0).element.style.maxWidth, "");
      assert.equal(tabBar.tabAtIndex(1).element.style.maxWidth, "");
    });

    it("adds the right-clicked class when right-clicked", () => {
      triggerClickEvent(tabBar.tabAtIndex(0).element, { button: 2 });
      assert.equal(tabBar.tabAtIndex(0).element.classList.contains("right-clicked"), true);
      triggerClickEvent(tabBar.tabAtIndex(2).element, { button: 2 });
      assert.equal(tabBar.tabAtIndex(2).element.classList.contains("right-clicked"), true);
      assert.equal(tabBar.tabAtIndex(0).element.classList.contains("right-clicked"), false);
    });

    it("forgets the right-clicked tab when the bar's empty space is right-clicked", () => {
      triggerClickEvent(tabBar.tabAtIndex(0).element, { button: 2 });
      assert.equal(tabBar.interaction.contextTab, tabBar.tabAtIndex(0));

      triggerClickEvent(tabBar.element, { button: 2 });
      assert.equal(tabBar.interaction.contextTab, undefined);
      assert.equal(tabBar.tabAtIndex(0).element.classList.contains("right-clicked"), false);
    });
  });

  describe("when the mouse wheel is used on the tab bar", () => {
    describe("when tabScrolling is true in package settings", () => {
      beforeEach(() => {
        lumine.config.set("tabs.tabScrolling", true);
        return lumine.config.set("tabs.tabScrollingThreshold", 120);
      });

      describe("when the mouse wheel scrolls up", () => {
        it("changes the active tab to the previous tab", () => {
          assert.equal(pane.getActiveItem(), item2);
          tabBar.element.dispatchEvent(buildWheelEvent(120));
          assert.equal(pane.getActiveItem(), editor1);
        });

        it("changes the active tab to the previous tab only after the wheelDelta crosses the threshold", () => {
          assert.equal(pane.getActiveItem(), item2);
          tabBar.element.dispatchEvent(buildWheelEvent(50));
          assert.equal(pane.getActiveItem(), item2);
          tabBar.element.dispatchEvent(buildWheelEvent(50));
          assert.equal(pane.getActiveItem(), item2);
          tabBar.element.dispatchEvent(buildWheelEvent(50));
          assert.equal(pane.getActiveItem(), editor1);
        });
      });

      describe("when the mouse wheel scrolls down", () =>
        it("changes the active tab to the previous tab", () => {
          assert.equal(pane.getActiveItem(), item2);
          tabBar.element.dispatchEvent(buildWheelEvent(-120));
          assert.equal(pane.getActiveItem(), item1);
        }));

      describe("when the mouse wheel scrolls up and shift key is pressed", () =>
        it("does not change the active tab", () => {
          assert.equal(pane.getActiveItem(), item2);
          tabBar.element.dispatchEvent(buildWheelPlusShiftEvent(120));
          assert.equal(pane.getActiveItem(), item2);
        }));

      describe("when the mouse wheel scrolls down and shift key is pressed", () =>
        it("does not change the active tab", () => {
          assert.equal(pane.getActiveItem(), item2);
          tabBar.element.dispatchEvent(buildWheelPlusShiftEvent(-120));
          assert.equal(pane.getActiveItem(), item2);
        }));

      describe("when the tabScrolling is changed to false", () =>
        it("does not change the active tab when scrolling", () => {
          lumine.config.set("tabs.tabScrolling", false);

          assert.equal(pane.getActiveItem(), item2);
          tabBar.element.dispatchEvent(buildWheelEvent(120));
          assert.equal(pane.getActiveItem(), item2);
        }));
    });

    describe("when tabScrolling is false in package settings", () => {
      beforeEach(() => lumine.config.set("tabs.tabScrolling", false));

      describe("when the mouse wheel scrolls up one unit", () =>
        it("does not change the active tab", () => {
          assert.equal(pane.getActiveItem(), item2);
          tabBar.element.dispatchEvent(buildWheelEvent(120));
          assert.equal(pane.getActiveItem(), item2);
        }));

      describe("when the mouse wheel scrolls down one unit", () =>
        it("does not change the active tab", () => {
          assert.equal(pane.getActiveItem(), item2);
          tabBar.element.dispatchEvent(buildWheelEvent(-120));
          assert.equal(pane.getActiveItem(), item2);
        }));
    });
  });

  describe("when alwaysShowTabBar is true in package settings", () => {
    beforeEach(() => lumine.config.set("tabs.alwaysShowTabBar", true));

    describe("when more than one tab is open", () =>
      it("shows the tab bar", () => {
        assert.equal(pane.getItems().length, 3);
        assert.ok(!tabBar.element.classList.contains("hidden"));
      }));

    describe("when only one tab is open", () =>
      it("shows the tab bar", async () => {
        assert.equal(pane.getItems().length, 3);

        await pane.destroyItem(item1);

        await pane.destroyItem(item2);

        assert.equal(pane.getItems().length, 1);
        assert.ok(!tabBar.element.classList.contains("hidden"));
      }));
  });

  describe("when alwaysShowTabBar is false in package settings", () => {
    beforeEach(() => lumine.config.set("tabs.alwaysShowTabBar", false));

    describe("when more than one tab is open", () =>
      it("shows the tab bar", () => {
        assert.equal(pane.getItems().length, 3);
        assert.ok(!tabBar.element.classList.contains("hidden"));
      }));

    describe("when only one tab is open", () =>
      it("hides the tab bar", async () => {
        assert.equal(pane.getItems().length, 3);

        await pane.destroyItem(item1);

        await pane.destroyItem(item2);

        assert.equal(pane.getItems().length, 1);
        assert.ok(tabBar.element.classList.contains("hidden"));
      }));

    describe("when there are multiple panes", () =>
      it("hides each tab bar separately", async () => {
        const item3 = new TestView("Item 3");
        const item4 = new TestView("Item 4");
        const pane2 = pane.splitRight({ items: [item3, item4] });
        const tabBar2 = new TabBarView(pane2, "center", transferScope);

        assert.ok(!tabBar.element.classList.contains("hidden"));
        assert.ok(!tabBar2.element.classList.contains("hidden"));

        await pane2.destroyItem(item3);

        assert.equal(pane2.getItems().length, 1);

        assert.ok(!tabBar.element.classList.contains("hidden"));
        assert.ok(tabBar2.element.classList.contains("hidden"));
      }));
  });

  if (
    lumine.workspace.buildTextEditor().isPending != null ||
    lumine.workspace.getActivePane().getActiveItem != null
  ) {
    const isPending = function (item) {
      if (item.isPending != null) {
        return item.isPending();
      } else {
        return lumine.workspace.getActivePane().getPendingItem() === item;
      }
    };

    describe("when tab's pane item is pending", () => {
      beforeEach(() => pane.destroyItems());

      describe("when double-clicking a tab", () => {
        it("toggles a permanent tab to pending and back", async () => {
          const editor = await lumine.workspace.open("sample.txt");
          const tab = tabBar.tabForItem(editor);

          triggerMouseEvent("dblclick", tab.itemTitle);
          assert.equal(pane.getPendingItem(), editor);
          assert.ok(tab.element.classList.contains("pending-tab"));
          assert.ok(tab.itemTitle.classList.contains("temp"));

          triggerMouseEvent("dblclick", tab.itemTitle);
          assert.equal(pane.getPendingItem(), null);
          assert.ok(!tab.element.classList.contains("pending-tab"));
          assert.ok(!tab.itemTitle.classList.contains("temp"));
        });

        it("makes the clicked tab pending and keeps the previous preview open", async () => {
          const editor = await lumine.workspace.open("sample.txt");
          const previous = await lumine.workspace.open("sample2.txt", { pending: true });

          triggerMouseEvent("dblclick", tabBar.tabForItem(editor).element);

          assert.equal(pane.getActiveItem(), editor);
          assert.equal(pane.getPendingItem(), editor);
          assert.equal(previous.isDestroyed(), false);
          assert.ok(!tabBar.tabForItem(previous).element.classList.contains("pending-tab"));
          assert.ok(!tabBar.tabForItem(previous).itemTitle.classList.contains("temp"));
        });

        it("replaces a tab made pending when the next preview is opened", async () => {
          const editor = await lumine.workspace.open("sample.txt");
          triggerMouseEvent("dblclick", tabBar.tabForItem(editor).element);

          const next = await lumine.workspace.open("sample2.txt", { pending: true });

          assert.equal(editor.isDestroyed(), true);
          assert.equal(tabBar.tabForItem(editor), undefined);
          assert.equal(pane.getPendingItem(), next);
        });

        it("clears pending on edits even after the item has terminated pending before", async () => {
          const editor = await lumine.workspace.open("sample.txt", { pending: true });
          const tab = tabBar.tabForItem(editor);
          editor.terminatePendingState();
          triggerMouseEvent("dblclick", tab.element);
          assert.equal(pane.getPendingItem(), editor);

          editor.insertText("x");

          assert.equal(pane.getPendingItem(), null);
          assert.ok(!tab.element.classList.contains("pending-tab"));
          assert.ok(!tab.itemTitle.classList.contains("temp"));
        });

        it("ignores the close icon and context or non-primary double clicks", async () => {
          const editor = await lumine.workspace.open("sample.txt");
          const tab = tabBar.tabForItem(editor);

          triggerMouseEvent("dblclick", tab.element.querySelector(".close-icon"));
          if (process.platform === "darwin")
            triggerMouseEvent("dblclick", tab.element, { button: 0, ctrlKey: true });
          triggerMouseEvent("dblclick", tab.element, { button: 1 });
          triggerMouseEvent("dblclick", tab.element, { button: 2 });

          assert.equal(pane.getPendingItem(), null);
          assert.equal(editor.isDestroyed(), false);
        });
      });

      describe("when opening a new tab", () =>
        it("adds tab with class 'temp'", async () => {
          editor1 = null;
          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor1 = o;

          pane.activateItem(editor1);
          assert.equal(tabBar.element.querySelectorAll(".tab .temp").length, 1);
          assert.ok(
            tabBar.element
              .querySelectorAll(".tab")[0]
              .querySelector(".title")
              .classList.contains("temp"),
          );
        }));

      describe("when pane:toggle-pending-item is triggered on the pane", () =>
        it("toggles the active tab's pending state", async () => {
          editor1 = null;
          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor1 = o;

          pane.activateItem(editor1);
          assert.equal(isPending(editor1), true);
          lumine.commands.dispatch(
            lumine.workspace.getActivePane().getElement(),
            "pane:toggle-pending-item",
          );
          assert.equal(isPending(editor1), false);
          assert.ok(!tabBar.tabForItem(editor1).element.classList.contains("pending-tab"));

          lumine.commands.dispatch(pane.getElement(), "pane:toggle-pending-item");
          assert.equal(isPending(editor1), true);
          assert.ok(tabBar.tabForItem(editor1).element.classList.contains("pending-tab"));
        }));

      describe("when there is a temp tab already", () => {
        it("it will replace an existing temporary tab", async () => {
          editor1 = null;
          let editor2 = null;

          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor1 = o;
          await lumine.workspace.open("sample2.txt", { pending: true }).then((o) => (editor2 = o));

          assert.equal(editor1.isDestroyed(), true);
          assert.equal(tabBar.tabForItem(editor1), undefined);
          assert.ok(
            tabBar.tabForItem(editor2).element.querySelector(".title").classList.contains("temp"),
          );
        });

        it("makes the tab permanent when double-clicking the tab", async () => {
          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor2 = o;

          pane.activateItem(editor2);
          assert.ok(
            tabBar.tabForItem(editor2).element.querySelector(".title").classList.contains("temp"),
          );
          triggerMouseEvent("dblclick", tabBar.tabForItem(editor2).element, { button: 0 });
          assert.ok(
            !tabBar.tabForItem(editor2).element.querySelector(".title").classList.contains("temp"),
          );
        });
      });

      describe("when editing a file in pending state", () =>
        it("makes the item and tab permanent", async () => {
          editor1 = null;
          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor1 = o;
          pane.activateItem(editor1);
          editor1.insertText("x");
          await conditionPromise(
            () =>
              !tabBar
                .tabForItem(editor1)
                .element.querySelector(".title")
                .classList.contains("temp"),
            "permanent tab",
          );

          assert.ok(
            !tabBar.tabForItem(editor1).element.querySelector(".title").classList.contains("temp"),
          );
        }));

      describe("when saving a file", () =>
        it("makes the tab permanent", async () => {
          editor1 = null;
          const o = await lumine.workspace.open(path.join(temp.mkdirSync("tabs-"), "sample.txt"), {
            pending: true,
          });
          editor1 = o;
          pane.activateItem(editor1);
          await editor1.save();

          assert.ok(
            !tabBar.tabForItem(editor1).element.querySelector(".title").classList.contains("temp"),
          );
        }));

      describe("when splitting a pending tab", () => {
        editor1 = null;
        beforeEach(async () => {
          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor1 = o;
        });

        it("makes the tab permanent in the new pane", async () => {
          pane.activateItem(editor1);
          const pane2 = (
            await lumine.workspace.copyPaneItem(pane.getActiveItem(), {
              sourcePane: pane,
              splitDirection: "right",
            })
          ).pane;
          const tabBar2 = new TabBarView(pane2, "center", transferScope);
          const newEditor = pane2.getActiveItem();
          assert.equal(isPending(newEditor), false);
          assert.ok(
            !tabBar2
              .tabForItem(newEditor)
              .element.querySelector(".title")
              .classList.contains("temp"),
          );
        });

        it("keeps the pending tab in the old pane", () => {
          assert.equal(isPending(editor1), true);
          assert.ok(
            tabBar.tabForItem(editor1).element.querySelector(".title").classList.contains("temp"),
          );
        });
      });

      describe("when dragging a pending tab to a different pane", () =>
        it("makes the tab permanent in the other pane", async () => {
          editor1 = null;
          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor1 = o;

          pane.activateItem(editor1);
          const pane2 = pane.splitRight();

          const tabBar2 = new TabBarView(pane2, "center", transferScope);
          pane.moveItemToPane(editor1, pane2, 0);
          pane2.activateItem(editor1);

          assert.ok(
            !tabBar2
              .tabForItem(pane2.getActiveItem())
              .element.querySelector(".title")
              .classList.contains("temp"),
          );
        }));
    });
  }

  describe("integration with version control systems", () => {
    let [repository, tab, tab1] = Array.from([]);

    const createFileTab = () => {
      const item = new TestView("[c] main_exp.dat");
      item.getPath = () => path.join(lumine.project.getPaths()[0], item.getTitle());
      pane.addItem(item);
      return tabBar.tabForItem(item);
    };

    beforeEach(async (testContext) => {
      const tabsPackage = await lumine.packages.loadPackage("tabs");
      tabsPackage.activateStylesheets();
      globalThis.attachToDOM(tabBar.element);
      tab = tabBar.tabForItem(editor1);
      testContext.mock.method(tab, "setupVcsStatus");
      testContext.mock.method(tab, "updateVcsStatus");

      tab1 = tabBar.tabForItem(item1);
      tab1.path = "/some/path/outside/the/repository";
      testContext.mock.method(tab1, "updateVcsStatus");

      // Mock the repository
      repository = {
        getWorkingDirectory: testContext.mock.fn(),
        isPathIgnoredCached: testContext.mock.fn(),
        getPathStatusSummary: testContext.mock.fn(),
        getStatusSnapshot: testContext.mock.fn(),
        ensureStatusSnapshot: testContext.mock.fn(),
      };
      repository.getWorkingDirectory.mock.mockImplementation(
        ((value) => () => {
          return value;
        })(lumine.project.getPaths()[0]),
      );
      const returnValue = { initialized: true };
      repository.getStatusSnapshot.mock.mockImplementation(() => returnValue);
      const response = { initialized: true };
      repository.ensureStatusSnapshot.mock.mockImplementation(async () => response);
      repository.onDidDestroy = () => ({ dispose() {} });
      testContext.mock.method(lumine.repositories, "retain", () => ({ dispose() {} }));
      repository.onDidChangeStatusSnapshot = function (callback) {
        if (this.changeStatusSnapshotCallbacks == null) {
          this.changeStatusSnapshotCallbacks = [];
        }
        this.changeStatusSnapshotCallbacks.push(callback);
        return { dispose: () => _.remove(this.changeStatusSnapshotCallbacks, callback) };
      };
      repository.emitDidChangeStatusSnapshot = function (snapshot = {}) {
        return Array.from(
          this.changeStatusSnapshotCallbacks != null ? this.changeStatusSnapshotCallbacks : [],
        ).map((callback) => callback(snapshot));
      };

      // Mock the repository registry to pretend we are working within a repository.
      testContext.mock.method(lumine.repositories, "getForPath", (filePath) =>
        filePath === tab1.path ? null : repository,
      );
      testContext.mock.method(lumine.repositories, "resolveForPath", (filePath) =>
        Promise.resolve(filePath === tab1.path ? null : repository),
      );

      // Re-resolve against the mocked registry (the tabs were constructed
      // against the real one).
      tab.setupVcsStatus();

      await conditionPromise(
        () =>
          (repository.changeStatusSnapshotCallbacks != null
            ? repository.changeStatusSnapshotCallbacks.length
            : undefined) > 0,
      );
      await conditionPromise(() => tab.updateVcsStatus.mock.callCount() > 1);
    });

    afterEach(() => {
      // The outer suite resets the project before the test mocks are restored. Its
      // repository registry must see real repositories during that teardown.
      lumine.repositories.getForPath.mock.restore();
      lumine.repositories.resolveForPath.mock.restore();
    });

    describe("when working inside a VCS repository", () => {
      it("colors an ignored tab before inserting it into the tab bar", (testContext) => {
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        const item = new TestView("Ignored Item");
        item.getPath = () => path.join(lumine.project.getPaths()[0], "ignored.txt");
        const originalInsert = tabBar.insertTabAtIndex.bind(tabBar);
        testContext.mock.method(tabBar, "insertTabAtIndex", (newTab, index) => {
          assert.equal(newTab.element.isConnected, false);
          assert.ok(newTab.itemTitle.classList.contains("status-ignored"));
          return originalInsert(newTab, index);
        });

        pane.addItem(item);

        assert.ok(tabBar.insertTabAtIndex.mock.callCount() > 0);
        assert.equal(repository.ensureStatusSnapshot.mock.callCount(), 0);
      });

      it("keeps the title visible while discovering its repository and first snapshot", async () => {
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        const returnValue = { initialized: false };
        repository.getStatusSnapshot.mock.mockImplementation(() => returnValue);
        let resolveRepository, resolveSnapshot;
        const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);
        repository.ensureStatusSnapshot.mock.mockImplementation(
          ((value) => () => {
            return value;
          })(new Promise((resolve) => (resolveSnapshot = resolve))),
        );
        const newTab = createFileTab();
        const setup = newTab.setupVcsStatus();
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        assert.ok(newTab.itemTitle.offsetWidth > 0);

        resolveRepository(repository);
        await flushMicrotasks();
        assert.ok(repository.ensureStatusSnapshot.mock.callCount() > 0);
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");

        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        repository.getStatusSnapshot.mock.mockImplementation(
          ((value) => () => {
            return value;
          })({ initialized: true }),
        );
        resolveSnapshot();
        await setup;

        assert.ok(newTab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
      });

      it("shows a non-Git title immediately while discovery is still pending", async () => {
        const filePath = path.join(temp.mkdirSync("tabs-outside-git-"), "[c] main_exp.dat");
        fs.writeFileSync(filePath, "sample text");
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        let resolveRepository;
        const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);

        const editor = await lumine.workspace.open(filePath);
        const newTab = tabBar.tabForItem(editor);
        const setup = newTab.setupVcsStatus();

        assert.equal(newTab.itemTitle.textContent, "[c] main_exp.dat");
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        await new Promise(requestAnimationFrame);
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");

        resolveRepository(null);
        await setup;
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        assert.ok(!newTab.itemTitle.classList.contains("status-ignored"));
      });

      it("keeps an ordinary title when discovery finds no repository", async () => {
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        lumine.repositories.resolveForPath.mock.mockImplementation(async () => null);

        const newTab = createFileTab();
        await newTab.setupVcsStatus();

        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        assert.ok(!newTab.itemTitle.classList.contains("status-ignored"));
      });

      it("keeps a non-Git title visible through repeated registry discoveries", async () => {
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        lumine.repositories.resolveForPath.mock.mockImplementation(async () => null);
        const newTab = createFileTab();
        await newTab.setupVcsStatus();

        for (let i = 0; i < 3; i++) {
          let resolveRepository;
          const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
          lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);
          lumine.repositories.emitter.emit("did-change", {});

          assert.equal(newTab.itemTitle.textContent, "[c] main_exp.dat");
          assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
          resolveRepository(null);
          await flushMicrotasks();
          assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        }
      });

      it("keeps the last Git color while resolving the same path again", async () => {
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        tab.updateVcsStatus(repository);
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        let resolveRepository;
        const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);

        const setup = tab.setupVcsStatus();

        assert.ok(tab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(tab.itemTitle).visibility, "visible");
        resolveRepository(null);
        await setup;
        assert.ok(!tab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(tab.itemTitle).visibility, "visible");
      });

      it("keeps an unsaved title visible when its first path is resolved", async () => {
        assert.equal(getComputedStyle(tab1.itemTitle).visibility, "visible");
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        let resolveRepository;
        const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);

        const setup = tab1.setupVcsStatus();

        assert.equal(getComputedStyle(tab1.itemTitle).visibility, "visible");
        resolveRepository(null);
        await setup;
        assert.equal(getComputedStyle(tab1.itemTitle).visibility, "visible");
      });

      it("does not apply a Git color from an obsolete startup lookup", async () => {
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        let resolveFirst, resolveCurrent;
        const pendingResult = new Promise((resolve) => (resolveFirst = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);
        const newTab = createFileTab();
        lumine.repositories.resolveForPath.mock.mockImplementation(
          ((value) => () => {
            return value;
          })(new Promise((resolve) => (resolveCurrent = resolve))),
        );
        const setup = newTab.setupVcsStatus();

        resolveFirst(repository);
        await flushMicrotasks();
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        assert.ok(!newTab.itemTitle.classList.contains("status-ignored"));
        assert.equal(newTab.repoSubscriptions, undefined);
        resolveCurrent(null);
        await setup;
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
      });

      it("keeps the title visible if the first snapshot fails", async (testContext) => {
        const returnValue = { initialized: false };
        repository.getStatusSnapshot.mock.mockImplementation(() => returnValue);
        const error = new Error("Git unavailable");
        repository.ensureStatusSnapshot.mock.mockImplementation(
          ((value) => () => {
            return Promise.reject(value);
          })(error),
        );
        testContext.mock.method(console, "error", () => {});

        const newTab = createFileTab();
        await newTab.setupVcsStatus();

        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        assert.ok(
          console.error.mock.calls.some((call) =>
            isDeepStrictEqual(call.arguments, ["Unable to load tab Git status", error]),
          ),
        );

        repository.getStatusSnapshot.mock.mockImplementation(
          ((value) => () => {
            return value;
          })({ initialized: true }),
        );
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        repository.emitDidChangeStatusSnapshot();
        await conditionPromise(() => newTab.itemTitle.classList.contains("status-ignored"));

        repository.getStatusSnapshot.mock.mockImplementation(
          ((value) => () => {
            return value;
          })({ initialized: false }),
        );
        const retry = newTab.setupVcsStatus();
        assert.ok(newTab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        await retry;
        assert.ok(newTab.itemTitle.classList.contains("status-ignored"));
      });

      it("discards an old snapshot when the item's path changes", async () => {
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        tab.updateVcsStatus(repository);
        const returnValue = { initialized: false };
        repository.getStatusSnapshot.mock.mockImplementation(() => returnValue);
        let resolveSnapshot;
        const pendingResult = new Promise((resolve) => (resolveSnapshot = resolve));
        repository.ensureStatusSnapshot.mock.mockImplementation(() => pendingResult);
        const oldSetup = tab.setupVcsStatus();
        await flushMicrotasks();
        tab.path = tab1.path;
        const setup = tab.setupVcsStatus();
        assert.ok(!tab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(tab.itemTitle).visibility, "visible");
        await setup;

        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        resolveSnapshot();
        await oldSetup;

        assert.ok(!tab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(tab.itemTitle).visibility, "visible");
        assert.equal(tab.repoSubscriptions, null);
      });

      it("discards repository discovery after the tab is destroyed", async () => {
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        let resolveRepository;
        const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);
        const setup = tab.setupVcsStatus();
        tab.destroy();

        resolveRepository(repository);
        await setup;

        assert.equal(repository.ensureStatusSnapshot.mock.callCount(), 0);
        assert.equal(tab.repoSubscriptions, null);
      });

      it("adds custom style for new items", () => {
        const returnValue = {
          source: "cache",
          conflicted: false,
          modified: false,
          added: true,
        };
        repository.getPathStatusSummary.mock.mockImplementation(() => returnValue);
        tab.updateVcsStatus(repository);
        assert.ok(
          tabBar.element
            .querySelectorAll(".tab")[1]
            .querySelector(".title")
            .classList.contains("status-added"),
        );
      });

      it("adds custom style for modified items", () => {
        const returnValue = {
          source: "cache",
          conflicted: false,
          modified: true,
          added: false,
        };
        repository.getPathStatusSummary.mock.mockImplementation(() => returnValue);
        tab.updateVcsStatus(repository);
        assert.ok(
          tabBar.element
            .querySelectorAll(".tab")[1]
            .querySelector(".title")
            .classList.contains("status-modified"),
        );
      });

      it("adds custom style for conflicted items", () => {
        const returnValue = {
          source: "snapshot",
          conflicted: true,
          modified: false,
          added: false,
        };
        repository.getPathStatusSummary.mock.mockImplementation(() => returnValue);
        tab.updateVcsStatus(repository);
        assert.ok(
          tabBar.element
            .querySelectorAll(".tab")[1]
            .querySelector(".title")
            .classList.contains("status-conflicted"),
        );
      });

      it("adds custom style for ignored items", () => {
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        tab.updateVcsStatus(repository);
        assert.ok(
          tabBar.element
            .querySelectorAll(".tab")[1]
            .querySelector(".title")
            .classList.contains("status-ignored"),
        );
      });

      it("does not add any styles for items not in the repository", () => {
        assert.ok(
          !tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("status-added"),
        );
        assert.ok(
          !tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("status-modified"),
        );
        assert.ok(
          !tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("status-ignored"),
        );
      });
    });

    describe("when changes in item statuses are notified", () => {
      it("updates status for items in the repository without synchronous fan-out", async () => {
        tab.updateVcsStatus.mock.resetCalls();
        repository.emitDidChangeStatusSnapshot();
        assert.deepEqual(tab.updateVcsStatus.mock.callCount(), 0);
        await conditionPromise(() => tab.updateVcsStatus.mock.callCount() > 0);
        assert.deepEqual(tab.updateVcsStatus.mock.callCount(), 1);
      });

      it("updates the status of an item if it has changed", async () => {
        assert.ok(
          !tabBar.element
            .querySelectorAll(".tab")[1]
            .querySelector(".title")
            .classList.contains("status-modified"),
        );
        const returnValue = {
          source: "cache",
          conflicted: false,
          modified: true,
          added: false,
        };
        repository.getPathStatusSummary.mock.mockImplementation(() => returnValue);
        const updateCount = tab.updateVcsStatus.mock.callCount();
        repository.emitDidChangeStatusSnapshot();
        await conditionPromise(() => tab.updateVcsStatus.mock.callCount() > updateCount);
        assert.ok(
          tabBar.element
            .querySelectorAll(".tab")[1]
            .querySelector(".title")
            .classList.contains("status-modified"),
        );
      });

      it("does not update status for items not in the repository", () => {
        tab1.updateVcsStatus.mock.resetCalls();
        repository.emitDidChangeStatusSnapshot();
        assert.deepEqual(tab1.updateVcsStatus.mock.callCount(), 0);
      });
    });

    describe("when an item is saved", () => {
      it("does not update VCS subscription if the item's path remains the same", () => {
        tab.setupVcsStatus.mock.resetCalls();
        tab.item.buffer.emitter.emit("did-save", { path: tab.path });
        assert.ok(tab.setupVcsStatus.mock.callCount() === 0);
      });

      it("updates VCS subscription if the item's path has changed", () => {
        tab.setupVcsStatus.mock.resetCalls();
        tab.item.buffer.emitter.emit("did-save", { path: "/some/other/path" });
        assert.equal(tab.setupVcsStatus.mock.callCount(), 1);
      });
    });

    if (lumine.workspace.getLeftDock != null) {
      describe("a pane in the dock", () => {
        beforeEach(async () => {
          await lumine.packages.activatePackage("tabs");
        });
        afterEach(() => lumine.packages.deactivatePackage("tabs"));
        it("gets decorated with tabs", () => {
          const dock = lumine.workspace.getLeftDock();
          const dockElement = dock.getElement();
          const item = new TestView("Dock Item 1");
          assert.ok(dockElement.querySelectorAll(".tab").length === 0);
          pane = dock.getActivePane();
          pane.activateItem(item);
          assert.equal(dockElement.querySelectorAll(".tab").length, 1);
          pane.destroyItem(item);
          assert.ok(dockElement.querySelectorAll(".tab").length === 0);
        });
      });
    }
  });
});
