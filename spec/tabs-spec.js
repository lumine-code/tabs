const _ = require("@lumine-code/underscore-plus");
const fs = require("fs");
const path = require("path");
const temp = require("@lumine-code/fs-temp");
const TabBarView = require("../lib/tab-bar-view");
const TabCommands = require("../lib/tab-commands");
let {
  triggerMouseEvent,
  triggerClickEvent,
  buildDragEvents,
  buildDragEvent,
  buildWheelEvent,
  buildWheelPlusShiftEvent,
} = require("./event-helpers.js");

describe("Tabs package main", () => {
  let centerElement = null;

  beforeEach(async () => {
    centerElement = lumine.workspace.getCenter().paneContainer.getElement();

    await lumine.workspace.open("sample.js");

    await lumine.packages.activatePackage("tabs");
  });

  describe(".activate()", () =>
    it("appends a tab bar all existing and new panes", () => {
      jasmine.attachToDOM(centerElement);
      expect(centerElement.querySelectorAll(".pane").length).toBe(1);
      expect(centerElement.querySelectorAll(".pane > .tab-bar").length).toBe(1);

      const pane = lumine.workspace.getActivePane();
      pane.splitRight();

      expect(centerElement.querySelectorAll(".pane").length).toBe(2);
      const tabBars = centerElement.querySelectorAll(".pane > .tab-bar");
      expect(tabBars.length).toBe(2);
      expect(tabBars[1].getAttribute("location")).toBe("center");
    }));

  describe(".deactivate()", () =>
    it("removes all tab bar views and stops adding them to new panes", async () => {
      const pane = lumine.workspace.getActivePane();
      pane.splitRight();
      jasmine.attachToDOM(centerElement);
      expect(centerElement.querySelectorAll(".pane").length).toBe(2);
      expect(centerElement.querySelectorAll(".pane > .tab-bar").length).toBe(2);

      await Promise.resolve(lumine.packages.deactivatePackage("tabs")); // Wrapped so works with Promise & non-Promise deactivate

      expect(centerElement.querySelectorAll(".pane").length).toBe(2);
      expect(centerElement.querySelectorAll(".pane > .tab-bar").length).toBe(0);

      pane.splitRight();
      expect(centerElement.querySelectorAll(".pane").length).toBe(3);
      expect(centerElement.querySelectorAll(".pane > .tab-bar").length).toBe(0);
    }));

  describe("the tab bar's context menu", () => {
    let tabBarElement = null;

    const labelsFor = (target) =>
      lumine.contextMenu.templateForElement(target).map((item) => item.label);

    beforeEach(() => {
      jasmine.attachToDOM(centerElement);
      tabBarElement = centerElement.querySelector(".pane > .tab-bar");
    });

    it("offers the pane-wide items on the bar's empty space", () => {
      const labels = labelsFor(tabBarElement);
      expect(labels).toContain("Reopen Closed Tab");
      expect(labels).toContain("Close Unmodified Tabs in Pane");
      expect(labels).toContain("Close All Tabs in Pane");
      expect(labels).toContain("Close Pane");
      // Nothing out there names a tab, so the tab's own items stay out.
      expect(labels).not.toContain("Close Tab");
      expect(labels).not.toContain("Split Up");
    });

    it("offers the tab's own items on a tab, with one Close Pane after the tab actions", () => {
      const labels = labelsFor(tabBarElement.querySelector(".tab"));
      expect(labels).toContain("Close Tab");
      expect(labels).toContain("Close All Tabs in Pane");
      // The four splits are core's own rows, written flat rather than nested.
      expect(labels.slice(labels.indexOf("Split Up"), labels.indexOf("Split Up") + 4)).toEqual([
        "Split Up",
        "Split Down",
        "Split Left",
        "Split Right",
      ]);
      expect(labels).toContain("Detach Tab");
      expect(labels.indexOf("Close Pane")).toBeGreaterThan(labels.indexOf("Detach Pane"));
      // The tab declares Close Pane and the bar's copy is gated out, so the
      // single row is not the label collision `merge` would have hidden.
      expect(labels.filter((label) => label === "Close Pane").length).toBe(1);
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

      expect(labelsFor(centerTab)).not.toContain("Hide Dock");
      expect(labelsFor(dockTab)).toContain("Hide Dock");
      const shrink = "Close Pane and Shrink Dock";
      expect(labelsFor(centerTab)).not.toContain(shrink);
      for (const target of [dockTab, dockTab.closest(".tab-bar")]) {
        const labels = labelsFor(target);
        expect(labels.filter((label) => label === shrink)).toHaveLength(1);
        expect(labels.indexOf(shrink)).toBe(labels.indexOf("Close Pane") + 1);
        expect(
          lumine.contextMenu.templateForElement(target).find((row) => row.label === shrink).command,
        ).toBe("dock:close-pane-and-shrink");
      }

      jasmine.attachToDOM(lumine.workspace.getElement());
      dock.show();
      await lumine.commands.dispatch(dockTab, "dock:hide");
      expect(dock.isVisible()).toBe(false);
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
    jasmine.attachToDOM(lumine.workspace.getElement());
  });

  afterEach(() => {
    commands.dispose();
    tabBar.destroy();
    transferScope.dispose();
    deserializerDisposable.dispose();
  });

  describe("when tabs reach the end of the bar", () => {
    it("exposes whether the full bar is occupied", () => {
      const lastTab = tabBar.getTabs()[tabBar.getTabs().length - 1].element;
      spyOn(tabBar.element, "getBoundingClientRect").and.returnValue({
        width: 300,
        right: 300,
      });
      const lastTabRect = spyOn(lastTab, "getBoundingClientRect").and.returnValue({
        right: 240,
      });

      expect(tabBar.layout.updateOccupancy()).toBe(false);
      expect(tabBar.element.classList.contains("is-fully-occupied")).toBe(false);

      lastTabRect.and.returnValue({ right: 300 });
      expect(tabBar.layout.updateOccupancy()).toBe(true);
      expect(tabBar.element.classList.contains("is-fully-occupied")).toBe(true);
    });
  });

  describe("when an item's file state changes", () => {
    it("exposes exactly one mutually exclusive state on the item's tab", () => {
      const tab = tabBar.tabAtIndex(0);
      expect(tab.item).toBe(item1);
      expect(tab.element.dataset.fileState).toBe("unmodified");

      for (const fileState of ["modified", "conflicted", "removed", "unmodified"]) {
        item1.emitFileStateChanged(fileState);
        expect(tab.element.dataset.fileState).toBe(fileState);
      }
    });
  });

  describe("when the mouse is moved over the tab bar", () =>
    it("fixes the width on every tab", () => {
      jasmine.attachToDOM(tabBar.element);

      triggerMouseEvent("mouseenter", tabBar.element);

      const initialWidth1 = tabBar.tabAtIndex(0).element.getBoundingClientRect().width.toFixed(0);
      const initialWidth2 = tabBar.tabAtIndex(2).element.getBoundingClientRect().width.toFixed(0);

      // Minor OS differences cause fractional-pixel differences so ignore fractional part
      expect(
        parseFloat(tabBar.tabAtIndex(0).element.style.maxWidth.replace("px", "")).toFixed(0),
      ).toBe(initialWidth1);
      expect(
        parseFloat(tabBar.tabAtIndex(2).element.style.maxWidth.replace("px", "")).toFixed(0),
      ).toBe(initialWidth2);
    }));

  describe("when the mouse is moved away from the tab bar", () =>
    it("resets the width on every tab", () => {
      jasmine.attachToDOM(tabBar.element);

      triggerMouseEvent("mouseenter", tabBar.element);
      triggerMouseEvent("mouseleave", tabBar.element);

      expect(tabBar.tabAtIndex(0).element.style.maxWidth).toBe("");
      expect(tabBar.tabAtIndex(1).element.style.maxWidth).toBe("");
    }));

  it("keeps widths stable while closing hovered tabs and fills the bar immediately on mouseleave", async () => {
    const sheet = lumine.styles.addStyleSheet(
      fs.readFileSync(path.join(__dirname, "../styles/main.css"), "utf8"),
      { priority: 1000 },
    );
    try {
      tabBar.element.style.width = "300px";
      jasmine.attachToDOM(tabBar.element);
      const tabs = tabBar.getTabs();
      const widths = tabs.map((tab) => tab.element.getBoundingClientRect().width);
      triggerMouseEvent("mouseenter", tabBar.element);
      for (const tab of tabs) {
        for (const animation of tab.element.getAnimations()) animation.finish();
      }

      await tabBar.closeTab(tabs[0]);

      const remaining = tabBar.getTabs();
      for (const [index, tab] of remaining.entries()) {
        expect(tab.element.getBoundingClientRect().width).toBeCloseTo(widths[index + 1], 1);
      }

      triggerMouseEvent("mouseleave", tabBar.element);

      const occupiedWidth = remaining.reduce(
        (sum, tab) => sum + tab.element.getBoundingClientRect().width,
        0,
      );
      expect(occupiedWidth).toBeCloseTo(tabBar.element.getBoundingClientRect().width, 1);
    } finally {
      sheet.dispose();
    }
  });

  describe("when a drag leave event moves the mouse from the tab bar", () =>
    it("resets the width on every tab", () => {
      jasmine.attachToDOM(tabBar.element);

      triggerMouseEvent("mouseenter", tabBar.element);
      triggerMouseEvent("dragleave", tabBar.element);

      expect(tabBar.tabAtIndex(0).element.style.maxWidth).toBe("");
      expect(tabBar.tabAtIndex(1).element.style.maxWidth).toBe("");
    }));

  describe("when a tab drag ends without leaving the bar", () =>
    it("resets the width on every tab", () => {
      jasmine.attachToDOM(tabBar.element);
      const dragged = tabBar.tabAtIndex(0).element;
      const [dragStartEvent] = buildDragEvents(dragged, tabBar.element);

      triggerMouseEvent("mouseenter", tabBar.element);
      dragged.dispatchEvent(dragStartEvent);
      dragged.dispatchEvent(buildDragEvent("dragend", dragged, dragStartEvent.dataTransfer));

      expect(tabBar.tabAtIndex(0).element.style.maxWidth).toBe("");
      expect(tabBar.tabAtIndex(1).element.style.maxWidth).toBe("");
    }));

  describe(".initialize(pane)", () => {
    it("creates a tab for each item on the tab bar's parent pane", () => {
      expect(pane.getItems().length).toBe(3);
      expect(tabBar.element.querySelectorAll(".tab").length).toBe(3);

      expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title").textContent).toBe(
        item1.getTitle(),
      );
      expect(
        tabBar.element.querySelectorAll(".tab")[0].querySelector(".title").dataset.name,
      ).toBeUndefined();
      expect(
        tabBar.element.querySelectorAll(".tab")[0].querySelector(".title").dataset.path,
      ).toBeUndefined();
      expect(tabBar.element.querySelectorAll(".tab")[0].dataset.type).toBe("TestView");

      expect(tabBar.element.querySelectorAll(".tab")[1].querySelector(".title").textContent).toBe(
        editor1.getTitle(),
      );
      expect(tabBar.element.querySelectorAll(".tab")[1].querySelector(".title").dataset.name).toBe(
        path.basename(editor1.getPath()),
      );
      expect(tabBar.element.querySelectorAll(".tab")[1].querySelector(".title").dataset.path).toBe(
        editor1.getPath(),
      );
      expect(tabBar.element.querySelectorAll(".tab")[1].dataset.type).toBe("TextEditor");

      expect(tabBar.element.querySelectorAll(".tab")[2].querySelector(".title").textContent).toBe(
        item2.getTitle(),
      );
      expect(
        tabBar.element.querySelectorAll(".tab")[2].querySelector(".title").dataset.name,
      ).toBeUndefined();
      expect(
        tabBar.element.querySelectorAll(".tab")[2].querySelector(".title").dataset.path,
      ).toBeUndefined();
      expect(tabBar.element.querySelectorAll(".tab")[0].dataset.type).toBe("TestView");
    });

    it("highlights the tab for the active pane item", () =>
      expect(tabBar.element.querySelectorAll(".tab")[2]).toHaveClass("active"));

    it("emits a warning when ::onDid... functions are not valid Disposables", () => {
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
      spyOn(console, "warn").and.callFake((message, object) => warnings.push({ message, object }));

      const badItem = new BadView("Item 3");
      pane.addItem(badItem);

      const messages = warnings.map(({ message }) => message);
      expect(messages).toEqual(
        jasmine.arrayContaining([
          jasmine.stringContaining("onDidChangeTitle"),
          jasmine.stringContaining("onDidChangePath"),
          jasmine.stringContaining("onDidChangeIcon"),
          jasmine.stringContaining("onDidChangeFileState"),
          jasmine.stringContaining("onDidSave"),
        ]),
      );
      expect(warnings.every(({ object }) => object === badItem)).toBe(true);
    });
  });

  describe("when the active pane item changes", () =>
    it("highlights the tab for the new active pane item", () => {
      pane.activateItem(item1);
      expect(tabBar.element.querySelectorAll(".active").length).toBe(1);
      expect(tabBar.element.querySelectorAll(".tab")[0]).toHaveClass("active");

      pane.activateItem(item2);
      expect(tabBar.element.querySelectorAll(".active").length).toBe(1);
      expect(tabBar.element.querySelectorAll(".tab")[2]).toHaveClass("active");
    }));

  describe("when a new item is added to the pane", () => {
    it("sets modified on a new tab whose item is initially modified", async () => {
      const editor2 = await lumine.workspace.createItemForURI("sample.txt");

      editor2.insertText("x");
      pane.activateItem(editor2);
      expect(tabBar.tabForItem(editor2).element.dataset.fileState).toBe("modified");
    });

    describe("when addNewTabsAtEnd is set to true in package settings", () => {
      it("adds a tab for the new item at the end of the tab bar", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", true);
        const item3 = new TestView("Item 3");
        pane.activateItem(item3);
        expect(tabBar.element.querySelectorAll(".tab").length).toBe(4);
        expect(tabBar.tabAtIndex(3).element.querySelector(".title").textContent).toMatch("Item 3");
      });

      it("puts the new tab at the last index of the pane's items", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", true);
        const item3 = new TestView("Item 3");
        // activate item1 so default is to add immediately after
        pane.activateItem(item1);
        pane.activateItem(item3);
        expect(pane.getItems()[pane.getItems().length - 1]).toEqual(item3);
      });
    });

    describe("when addNewTabsAtEnd is set to false in package settings", () =>
      it("adds a tab for the new item at the same index as the item in the pane", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", false);
        pane.activateItem(item1);
        const item3 = new TestView("Item 3");
        pane.activateItem(item3);
        expect(tabBar.element.querySelectorAll(".tab").length).toBe(4);
        expect(tabBar.tabAtIndex(1).element.querySelector(".title").textContent).toMatch("Item 3");
      }));
  });

  describe("when an item is removed from the pane", () => {
    it("removes the item's tab from the tab bar", () => {
      pane.destroyItem(item2);
      expect(tabBar.getTabs().length).toBe(2);
      expect(tabBar.element.textContent).not.toMatch("Item 2");
    });

    it("releases the remaining widths when the dragged tab moves to another pane", () => {
      jasmine.attachToDOM(tabBar.element);
      const movedTab = tabBar.tabForItem(item1).element;
      const [dragStartEvent] = buildDragEvents(movedTab, tabBar.element);
      const targetPane = pane.splitRight();

      triggerMouseEvent("mouseenter", tabBar.element);
      movedTab.dispatchEvent(dragStartEvent);
      pane.moveItemToPane(item1, targetPane, 0);

      expect(tabBar.tabAtIndex(0).element.style.maxWidth).toBe("");
      expect(tabBar.tabAtIndex(1).element.style.maxWidth).toBe("");
    });

    it("updates the titles of the remaining tabs", () => {
      expect(tabBar.tabForItem(item2).element.textContent).toMatch("Item 2");
      item2.longTitle = "2";
      const item2a = new TestView("Item 2");
      item2a.longTitle = "2a";
      pane.activateItem(item2a);
      expect(tabBar.tabForItem(item2).element.textContent).toMatch("2");
      expect(tabBar.tabForItem(item2a).element.textContent).toMatch("2a");
      pane.destroyItem(item2a);
      expect(tabBar.tabForItem(item2).element.textContent).toMatch("Item 2");
    });
  });

  describe("when a tab is clicked", () => {
    it("shows the associated item on the pane and focuses the pane", () => {
      spyOn(pane, "activate");

      let { mousedown, click } = triggerClickEvent(tabBar.tabAtIndex(0).element, { button: 0 });
      expect(pane.getActiveItem()).toBe(pane.getItems()[0]);
      // allows dragging
      expect(mousedown.preventDefault).not.toHaveBeenCalled();
      expect(click.preventDefault).toHaveBeenCalled();

      ({ mousedown, click } = triggerClickEvent(tabBar.tabAtIndex(2).element, { button: 0 }));
      expect(pane.getActiveItem()).toBe(pane.getItems()[2]);
      // allows dragging
      expect(mousedown.preventDefault).not.toHaveBeenCalled();
      expect(click.preventDefault).toHaveBeenCalled();
      expect(pane.activate.calls.count()).toBe(2);
    });

    it("focuses the pane item when the active tab is clicked", () => {
      const paneElement = pane.getElement();
      paneElement.insertBefore(tabBar.element, paneElement.firstChild);
      jasmine.attachToDOM(paneElement);
      pane.activateItem(editor1);

      tabBar.element.focus();
      expect(document.activeElement).toBe(tabBar.element);

      triggerClickEvent(tabBar.tabForItem(editor1).element, { button: 0 });

      expect(lumine.views.getView(editor1).contains(document.activeElement)).toBe(true);
    });

    it("can reorder tabs while the pane item has focus", () => {
      const paneElement = pane.getElement();
      paneElement.insertBefore(tabBar.element, paneElement.firstChild);
      jasmine.attachToDOM(lumine.workspace.getElement());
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
      expect(pane.getItems()).toEqual([editor1, item1, item2]);

      press("pagedown");
      expect(pane.getItems()).toEqual([item1, editor1, item2]);
    });

    it("closes the tab when middle clicked", () => {
      const { click } = triggerClickEvent(tabBar.tabForItem(editor1).element, { button: 1 });

      expect(pane.getItems().length).toBe(2);
      expect(pane.getItems().indexOf(editor1)).toBe(-1);
      expect(editor1.isDestroyed()).toBeTruthy();
      expect(tabBar.getTabs().length).toBe(2);
      expect(tabBar.element.textContent).not.toMatch("sample.js");

      expect(click.preventDefault).toHaveBeenCalled();
    });

    it("doesn't switch tab when right clicked", () => {
      spyOn(pane, "activate");

      const { mousedown } = triggerClickEvent(tabBar.tabAtIndex(0).element, { button: 2 });
      expect(pane.getActiveItem()).not.toBe(pane.getItems()[0]);
      expect(mousedown.preventDefault).toHaveBeenCalled();

      // We don't switch tabs, but the pane should still be activated
      // because of the mouse click
      expect(pane.activate).toHaveBeenCalled();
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
          expect(pane.getActiveItem() === pane.getItems()[0]).toBe(platform !== "darwin");
          if (platform === "darwin") expect(mousedown.preventDefault).toHaveBeenCalled();
          else expect(mousedown.preventDefault).not.toHaveBeenCalled();
        } finally {
          Object.defineProperty(process, "platform", descriptor);
        }
      });
    }
  });

  describe("when a tab's close icon is clicked", () =>
    it("destroys the tab's item on the pane", () => {
      tabBar.tabForItem(editor1).element.querySelector(".close-icon").click();
      expect(pane.getItems().length).toBe(2);
      expect(pane.getItems().indexOf(editor1)).toBe(-1);
      expect(editor1.isDestroyed()).toBeTruthy();
      expect(tabBar.getTabs().length).toBe(2);
      expect(tabBar.element.textContent).not.toMatch("sample.js");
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
      jasmine.attachToDOM(container);

      // Pin the tab widths so that which tabs are visible does not depend on
      // the platform's font metrics: three 45px tabs fit the 150px container,
      // the fourth overflows.
      const style = document.createElement("style");
      style.textContent = ".tab-bar .tab { width: 45px; flex: none; }";
      jasmine.attachToDOM(style);

      // Expect there to be content to scroll
      expect(tabBar.element.scrollWidth).toBeGreaterThan(tabBar.element.clientWidth);
    });

    it("does not scroll to the item when it is visible", () => {
      pane.activateItem(item1);
      expect(tabBar.element.scrollLeft).toBe(0);

      pane.activateItem(editor1);
      expect(tabBar.element.scrollLeft).toBe(0);

      pane.activateItem(item2);
      expect(tabBar.element.scrollLeft).toBe(0);

      pane.activateItem(item3);
      expect(tabBar.element.scrollLeft).not.toBe(0);
    });

    it("scrolls to the item when it isn't completely visible", () => {
      tabBar.element.scrollLeft = 5;
      expect(tabBar.element.scrollLeft).toBe(5); // This can be 0 if there is no horizontal scrollbar

      pane.activateItem(item1);
      expect(tabBar.element.scrollLeft).toBe(0);

      pane.activateItem(item3);
      expect(tabBar.element.scrollLeft).toBe(
        tabBar.element.scrollWidth - tabBar.element.clientWidth,
      );
    });
  });

  describe("when a tab item's title changes", () =>
    it("updates the title of the item's tab", () => {
      editor1.buffer.setPath("/this/is-a/test.txt");
      expect(tabBar.tabForItem(editor1).element.textContent).toMatch("test.txt");
    }));

  describe("when two tabs have the same title", () =>
    it("displays the long title on the tab if it's available from the item", () => {
      item1.title = "Old Man";
      item1.longTitle = "Grumpy Old Man";
      item1.emitTitleChanged();
      item2.title = "Old Man";
      item2.longTitle = "Jolly Old Man";
      item2.emitTitleChanged();

      expect(tabBar.tabForItem(item1).element.textContent).toMatch("Grumpy Old Man");
      expect(tabBar.tabForItem(item2).element.textContent).toMatch("Jolly Old Man");

      item2.longTitle = undefined;
      item2.emitTitleChanged();

      expect(tabBar.tabForItem(item1).element.textContent).toMatch("Grumpy Old Man");
      expect(tabBar.tabForItem(item2).element.textContent).toMatch("Old Man");
    }));

  describe("the close button", () => {
    it("is present in the center, regardless of the value returned by isPermanentDockItem()", () => {
      const item3 = new TestView("Item 3", undefined, "squirrel", "sample.js");
      expect(item3.isPermanentDockItem).toBeUndefined();
      const item4 = new TestView("Item 4", undefined, "squirrel", "sample.js", true);
      expect(typeof item4.isPermanentDockItem).toBe("function");
      const item5 = new TestView("Item 5", undefined, "squirrel", "sample.js", false);
      expect(typeof item5.isPermanentDockItem).toBe("function");
      pane.activateItem(item3);
      pane.activateItem(item4);
      pane.activateItem(item5);
      const tabs = tabBar.element.querySelectorAll(".tab");
      expect(tabs[2].querySelector(".close-icon")).not.toEqual(null);
      expect(tabs[3].querySelector(".close-icon")).not.toEqual(null);
      expect(tabs[4].querySelector(".close-icon")).not.toEqual(null);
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
        expect(typeof item1.isPermanentDockItem).toBe("function");
        pane.activateItem(item1);
        const tab = tabBar.element.querySelector(".tab");
        expect(tab.querySelector(".close-icon")).toEqual(null);
      });

      it("is shown if the method returns false", () => {
        item1 = new TestView("Item 1", undefined, "squirrel", "sample.js", false);
        expect(typeof item1.isPermanentDockItem).toBe("function");
        pane.activateItem(item1);
        const tab = tabBar.element.querySelector(".tab");
        expect(tab.querySelector(".close-icon")).not.toBeUndefined();
      });

      it("is shown if the method doesn't exist", () => {
        item1 = new TestView("Item 1", undefined, "squirrel", "sample.js");
        expect(item1.isPermanentDockItem).toBeUndefined();
        pane.activateItem(item1);
        const tab = tabBar.element.querySelector(".tab");
        expect(tab.querySelector(".close-icon")).not.toEqual(null);
      });
    });
  });

  describe("when an item has an icon defined", () => {
    it("displays the icon on the tab", () => {
      expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).toHaveClass(
        "icon",
      );
      expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).toHaveClass(
        "icon-squirrel",
      );
    });

    it("falls back to the item's path if its named icon is removed", () => {
      item1.getIconName = null;
      item1.emitIconChanged();
      expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).toHaveClass(
        "icon-file-text",
      );
      expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).not.toHaveClass(
        "icon-squirrel",
      );
    });

    it("updates the icon on the tab if the icon is changed", () => {
      item1.getIconName = () => "zap";
      item1.emitIconChanged();
      expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).toHaveClass(
        "icon",
      );
      expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).toHaveClass(
        "icon-zap",
      );
    });

    describe("when showIcon is set to true in package settings", () => {
      beforeEach(async () => {
        spyOn(tabBar.tabForItem(item1), "updateIconVisibility").and.callThrough();

        lumine.config.set("tabs.showIcons", true);

        await conditionPromise(
          () => tabBar.tabForItem(item1).updateIconVisibility.calls.count() > 0,
        );

        tabBar.tabForItem(item1).updateIconVisibility.calls.reset();
      });

      it("doesn't hide the icon", () =>
        expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).not.toHaveClass(
          "hide-icon",
        ));

      it("hides the icon from the tab when showIcon is changed to false", async () => {
        lumine.config.set("tabs.showIcons", false);

        await conditionPromise(
          () => tabBar.tabForItem(item1).updateIconVisibility.calls.count() > 0,
        );

        expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).toHaveClass(
          "hide-icon",
        );
      });
    });

    describe("when showIcon is set to false in package settings", () => {
      beforeEach(async () => {
        spyOn(tabBar.tabForItem(item1), "updateIconVisibility").and.callThrough();

        lumine.config.set("tabs.showIcons", false);

        await conditionPromise(
          () => tabBar.tabForItem(item1).updateIconVisibility.calls.count() > 0,
        );

        tabBar.tabForItem(item1).updateIconVisibility.calls.reset();
      });

      it("hides the icon", () =>
        expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).toHaveClass(
          "hide-icon",
        ));

      it("shows the icon on the tab when showIcon is changed to true", async () => {
        lumine.config.set("tabs.showIcons", true);

        await conditionPromise(
          () => tabBar.tabForItem(item1).updateIconVisibility.calls.count() > 0,
        );

        expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).not.toHaveClass(
          "hide-icon",
        );
      });
    });
  });

  describe("when the item doesn't have an icon defined", () => {
    it("doesn't display an icon on the tab", () => {
      expect(tabBar.element.querySelectorAll(".tab")[2].querySelector(".title")).not.toHaveClass(
        "icon",
      );
      expect(tabBar.element.querySelectorAll(".tab")[2].querySelector(".title")).not.toHaveClass(
        "icon-squirrel",
      );
    });

    it("shows the icon on the tab if an icon is defined", () => {
      item2.getIconName = () => "squirrel";
      item2.emitIconChanged();
      expect(tabBar.element.querySelectorAll(".tab")[2].querySelector(".title")).toHaveClass(
        "icon",
      );
      expect(tabBar.element.querySelectorAll(".tab")[2].querySelector(".title")).toHaveClass(
        "icon-squirrel",
      );
    });
  });

  describe("when a tab item's file state changes", () =>
    it("updates the tab's data-file-state attribute", () => {
      const tab = tabBar.tabForItem(editor1);
      expect(editor1.getFileState()).toBe("unmodified");
      expect(tab.element.dataset.fileState).toBe("unmodified");

      editor1.insertText("x");
      advanceClock(editor1.buffer.stoppedChangingDelay);
      expect(editor1.getFileState()).toBe("modified");
      expect(tab.element.dataset.fileState).toBe("modified");

      editor1.undo();
      advanceClock(editor1.buffer.stoppedChangingDelay);
      expect(editor1.getFileState()).toBe("unmodified");
      expect(tab.element.dataset.fileState).toBe("unmodified");
    }));

  describe("when a pane item moves to a new index", () => {
    // behavior is independent of addNewTabs config
    describe("when addNewTabsAtEnd is set to true in package settings", () =>
      it("updates the order of the tabs to match the new item order", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", true);
        expect(tabBar.getTabs().map((tab) => tab.element.textContent)).toEqual([
          "Item 1",
          "sample.js",
          "Item 2",
        ]);
        pane.moveItem(item2, 1);
        expect(tabBar.getTabs().map((tab) => tab.element.textContent)).toEqual([
          "Item 1",
          "Item 2",
          "sample.js",
        ]);
        pane.moveItem(editor1, 0);
        expect(tabBar.getTabs().map((tab) => tab.element.textContent)).toEqual([
          "sample.js",
          "Item 1",
          "Item 2",
        ]);
        pane.moveItem(item1, 2);
        expect(tabBar.getTabs().map((tab) => tab.element.textContent)).toEqual([
          "sample.js",
          "Item 2",
          "Item 1",
        ]);
      }));

    describe("when addNewTabsAtEnd is set to false in package settings", () =>
      it("updates the order of the tabs to match the new item order", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", false);
        expect(tabBar.getTabs().map((tab) => tab.element.textContent)).toEqual([
          "Item 1",
          "sample.js",
          "Item 2",
        ]);
        pane.moveItem(item2, 1);
        expect(tabBar.getTabs().map((tab) => tab.element.textContent)).toEqual([
          "Item 1",
          "Item 2",
          "sample.js",
        ]);
        pane.moveItem(editor1, 0);
        expect(tabBar.getTabs().map((tab) => tab.element.textContent)).toEqual([
          "sample.js",
          "Item 1",
          "Item 2",
        ]);
        pane.moveItem(item1, 2);
        expect(tabBar.getTabs().map((tab) => tab.element.textContent)).toEqual([
          "sample.js",
          "Item 2",
          "Item 1",
        ]);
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
        expect(pane.getItems().length).toBe(2);
        expect(pane.getItems().indexOf(item2)).toBe(-1);
        expect(tabBar.getTabs().length).toBe(2);
        expect(tabBar.element.textContent).not.toMatch("Item 2");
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
        expect(pane.getItems().length).toBe(2);
      }));

    describe("when tabs:close-other-tabs is fired", () =>
      it("closes all other tabs except the active tab", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:close-other-tabs",
        );
        await flushMicrotasks();
        expect(pane.getItems().length).toBe(1);
        expect(tabBar.getTabs().length).toBe(1);
        expect(tabBar.element.textContent).not.toMatch("sample.js");
        expect(tabBar.element.textContent).toMatch("Item 2");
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
        expect(pane.getItems().length).toBe(2);
        expect(tabBar.getTabs().length).toBe(2);
        expect(tabBar.element.textContent).not.toMatch("Item 2");
        expect(tabBar.element.textContent).toMatch("Item 1");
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
        expect(pane.getItems().length).toBe(2);
        expect(tabBar.getTabs().length).toBe(2);
        expect(tabBar.element.textContent).toMatch("Item 2");
        expect(tabBar.element.textContent).not.toMatch("Item 1");
      }));

    describe("when tabs:close-all-tabs is fired", () =>
      it("closes all the tabs", async () => {
        expect(pane.getItems().length).toBeGreaterThan(0);
        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:close-all-tabs",
        );
        await flushMicrotasks();
        expect(pane.getItems().length).toBe(0);
      }));

    describe("when tabs:close-saved-tabs is fired", () =>
      it("closes all the saved tabs", async () => {
        item1.fileState = "conflicted";
        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:close-saved-tabs",
        );
        await flushMicrotasks();
        expect(pane.getItems().length).toBe(1);
        expect(pane.getItems()[0]).toBe(item1);
      }));

    describe("when tabs:split-up is fired", () =>
      it("splits the selected tab up", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        expect(lumine.workspace.getCenter().getPanes().length).toBe(1);

        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:split-up",
        );
        await flushMicrotasks();
        expect(lumine.workspace.getCenter().getPanes().length).toBe(2);
        expect(lumine.workspace.getCenter().getPanes()[1]).toBe(pane);
        expect(lumine.workspace.getCenter().getPanes()[0].getItems()[0].getTitle()).toBe(
          item2.getTitle(),
        );
      }));

    describe("when tabs:split-down is fired", () =>
      it("splits the selected tab down", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        expect(lumine.workspace.getCenter().getPanes().length).toBe(1);

        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:split-down",
        );
        await flushMicrotasks();
        expect(lumine.workspace.getCenter().getPanes().length).toBe(2);
        expect(lumine.workspace.getCenter().getPanes()[0]).toBe(pane);
        expect(lumine.workspace.getCenter().getPanes()[1].getItems()[0].getTitle()).toBe(
          item2.getTitle(),
        );
      }));

    describe("when tabs:split-left is fired", () =>
      it("splits the selected tab to the left", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        expect(lumine.workspace.getCenter().getPanes().length).toBe(1);

        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:split-left",
        );
        await flushMicrotasks();
        expect(lumine.workspace.getCenter().getPanes().length).toBe(2);
        expect(lumine.workspace.getCenter().getPanes()[1]).toBe(pane);
        expect(lumine.workspace.getCenter().getPanes()[0].getItems()[0].getTitle()).toBe(
          item2.getTitle(),
        );
      }));

    describe("when tabs:split-right is fired", () =>
      it("splits the selected tab to the right", async () => {
        triggerClickEvent(tabBar.tabForItem(item2).element, { button: 2 });
        expect(lumine.workspace.getCenter().getPanes().length).toBe(1);

        lumine.commands.dispatch(
          tabBar.interaction.contextTab?.element ?? tabBar.element,
          "tabs:split-right",
        );
        await flushMicrotasks();
        expect(lumine.workspace.getCenter().getPanes().length).toBe(2);
        expect(lumine.workspace.getCenter().getPanes()[0]).toBe(pane);
        expect(lumine.workspace.getCenter().getPanes()[1].getItems()[0].getTitle()).toBe(
          item2.getTitle(),
        );
      }));

    describe("when tabs:open-in-new-window is fired", () => {
      beforeEach(() => spyOn(transferScope, "openInNewWindow").and.resolveTo({}));

      it("passes the context target to the shared transfer scope without closing it first", () => {
        lumine.commands.dispatch(tabBar.tabForItem(item1).element, "tabs:open-in-new-window");
        expect(transferScope.openInNewWindow).toHaveBeenCalledOnceWith(pane, item1);
        expect(pane.getItems().length).toBe(3);
      });

      it("resets the width on every tab before transferring", () => {
        triggerMouseEvent("mouseenter", tabBar.element);
        lumine.commands.dispatch(tabBar.tabForItem(item1).element, "tabs:open-in-new-window");
        expect(tabBar.tabAtIndex(0).element.style.maxWidth).toBe("");
        expect(tabBar.tabAtIndex(1).element.style.maxWidth).toBe("");
      });

      it("uses the active tab when dispatched from the palette", () => {
        item2.pathURI = "fixture://active-transferable-item";
        lumine.commands.dispatch(pane.getElement(), "tabs:open-in-new-window");
        expect(transferScope.openInNewWindow).toHaveBeenCalledOnceWith(pane, item2);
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
        expect(pane.getItems().length).toBe(2);
        expect(pane.getItems().indexOf(item2)).toBe(-1);
        expect(tabBar.getTabs().length).toBe(2);
        expect(tabBar.element.textContent).not.toMatch("Item 2");
      });

      it("does nothing if no tabs are open", async () => {
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        expect(pane.getItems().length).toBe(0);
        expect(tabBar.getTabs().length).toBe(0);
      });
    });

    describe("when tabs:close-other-tabs is fired", () =>
      it("closes all other tabs except the active tab", async () => {
        lumine.commands.dispatch(paneElement, "tabs:close-other-tabs");
        await flushMicrotasks();
        expect(pane.getItems().length).toBe(1);
        expect(tabBar.getTabs().length).toBe(1);
        expect(tabBar.element.textContent).not.toMatch("sample.js");
        expect(tabBar.element.textContent).toMatch("Item 2");
      }));

    describe("when tabs:close-tabs-to-right is fired", () =>
      it("closes only the tabs to the right of the active tab", async () => {
        pane.activateItem(editor1);
        lumine.commands.dispatch(paneElement, "tabs:close-tabs-to-right");
        await flushMicrotasks();
        expect(pane.getItems().length).toBe(2);
        expect(tabBar.getTabs().length).toBe(2);
        expect(tabBar.element.textContent).not.toMatch("Item 2");
        expect(tabBar.element.textContent).toMatch("Item 1");
      }));

    describe("when tabs:close-all-tabs is fired", () =>
      it("closes all the tabs", async () => {
        expect(pane.getItems().length).toBeGreaterThan(0);
        lumine.commands.dispatch(paneElement, "tabs:close-all-tabs");
        await flushMicrotasks();
        expect(pane.getItems().length).toBe(0);
      }));

    describe("when tabs:close-saved-tabs is fired", () =>
      it("closes all the saved tabs", async () => {
        item1.fileState = "removed";
        lumine.commands.dispatch(paneElement, "tabs:close-saved-tabs");
        await flushMicrotasks();
        expect(pane.getItems().length).toBe(1);
        expect(pane.getItems()[0]).toBe(item1);
      }));

    describe("when pane:close is fired", () =>
      it("destroys all the tabs within the pane", async () => {
        const pane2 = (
          await lumine.workspace.copyPaneItem(pane.getActiveItem(), {
            sourcePane: pane,
            splitDirection: "down",
          })
        ).pane;
        const tabBar2 = new TabBarView(pane2, "center", transferScope);
        const tab2 = tabBar2.tabAtIndex(0);
        spyOn(tab2, "destroy");

        await Promise.resolve(pane2.close());
        expect(tab2.destroy).toHaveBeenCalled();
      }));
  });

  describe("when the tab bar is double clicked", () =>
    it("opens a new empty editor", () => {
      const newFileHandler = jasmine.createSpy("newFileHandler");
      lumine.commands.add(tabBar.element, "application:new-file", newFileHandler);

      triggerMouseEvent("dblclick", tabBar.getTabs()[0].element);
      expect(newFileHandler.calls.count()).toBe(0);

      triggerMouseEvent("dblclick", tabBar.element);
      expect(newFileHandler.calls.count()).toBe(1);
    }));

  describe("when the tab bar is right-clicked", () => {
    it("releases widths that a native context menu could otherwise strand", () => {
      jasmine.attachToDOM(tabBar.element);
      triggerMouseEvent("mouseenter", tabBar.element);
      expect(tabBar.tabAtIndex(0).element.style.maxWidth).not.toBe("");

      triggerClickEvent(tabBar.tabAtIndex(0).element, { button: 2 });

      expect(tabBar.tabAtIndex(0).element.style.maxWidth).toBe("");
      expect(tabBar.tabAtIndex(1).element.style.maxWidth).toBe("");
    });

    it("adds the right-clicked class when right-clicked", () => {
      triggerClickEvent(tabBar.tabAtIndex(0).element, { button: 2 });
      expect(tabBar.tabAtIndex(0).element.classList.contains("right-clicked")).toBe(true);
      triggerClickEvent(tabBar.tabAtIndex(2).element, { button: 2 });
      expect(tabBar.tabAtIndex(2).element.classList.contains("right-clicked")).toBe(true);
      expect(tabBar.tabAtIndex(0).element.classList.contains("right-clicked")).toBe(false);
    });

    it("forgets the right-clicked tab when the bar's empty space is right-clicked", () => {
      triggerClickEvent(tabBar.tabAtIndex(0).element, { button: 2 });
      expect(tabBar.interaction.contextTab).toBe(tabBar.tabAtIndex(0));

      triggerClickEvent(tabBar.element, { button: 2 });
      expect(tabBar.interaction.contextTab).toBeUndefined();
      expect(tabBar.tabAtIndex(0).element.classList.contains("right-clicked")).toBe(false);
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
          expect(pane.getActiveItem()).toBe(item2);
          tabBar.element.dispatchEvent(buildWheelEvent(120));
          expect(pane.getActiveItem()).toBe(editor1);
        });

        it("changes the active tab to the previous tab only after the wheelDelta crosses the threshold", () => {
          expect(pane.getActiveItem()).toBe(item2);
          tabBar.element.dispatchEvent(buildWheelEvent(50));
          expect(pane.getActiveItem()).toBe(item2);
          tabBar.element.dispatchEvent(buildWheelEvent(50));
          expect(pane.getActiveItem()).toBe(item2);
          tabBar.element.dispatchEvent(buildWheelEvent(50));
          expect(pane.getActiveItem()).toBe(editor1);
        });
      });

      describe("when the mouse wheel scrolls down", () =>
        it("changes the active tab to the previous tab", () => {
          expect(pane.getActiveItem()).toBe(item2);
          tabBar.element.dispatchEvent(buildWheelEvent(-120));
          expect(pane.getActiveItem()).toBe(item1);
        }));

      describe("when the mouse wheel scrolls up and shift key is pressed", () =>
        it("does not change the active tab", () => {
          expect(pane.getActiveItem()).toBe(item2);
          tabBar.element.dispatchEvent(buildWheelPlusShiftEvent(120));
          expect(pane.getActiveItem()).toBe(item2);
        }));

      describe("when the mouse wheel scrolls down and shift key is pressed", () =>
        it("does not change the active tab", () => {
          expect(pane.getActiveItem()).toBe(item2);
          tabBar.element.dispatchEvent(buildWheelPlusShiftEvent(-120));
          expect(pane.getActiveItem()).toBe(item2);
        }));

      describe("when the tabScrolling is changed to false", () =>
        it("does not change the active tab when scrolling", () => {
          lumine.config.set("tabs.tabScrolling", false);

          expect(pane.getActiveItem()).toBe(item2);
          tabBar.element.dispatchEvent(buildWheelEvent(120));
          expect(pane.getActiveItem()).toBe(item2);
        }));
    });

    describe("when tabScrolling is false in package settings", () => {
      beforeEach(() => lumine.config.set("tabs.tabScrolling", false));

      describe("when the mouse wheel scrolls up one unit", () =>
        it("does not change the active tab", () => {
          expect(pane.getActiveItem()).toBe(item2);
          tabBar.element.dispatchEvent(buildWheelEvent(120));
          expect(pane.getActiveItem()).toBe(item2);
        }));

      describe("when the mouse wheel scrolls down one unit", () =>
        it("does not change the active tab", () => {
          expect(pane.getActiveItem()).toBe(item2);
          tabBar.element.dispatchEvent(buildWheelEvent(-120));
          expect(pane.getActiveItem()).toBe(item2);
        }));
    });
  });

  describe("when alwaysShowTabBar is true in package settings", () => {
    beforeEach(() => lumine.config.set("tabs.alwaysShowTabBar", true));

    describe("when more than one tab is open", () =>
      it("shows the tab bar", () => {
        expect(pane.getItems().length).toBe(3);
        expect(tabBar.element).not.toHaveClass("hidden");
      }));

    describe("when only one tab is open", () =>
      it("shows the tab bar", async () => {
        expect(pane.getItems().length).toBe(3);

        await pane.destroyItem(item1);

        await pane.destroyItem(item2);

        expect(pane.getItems().length).toBe(1);
        expect(tabBar.element).not.toHaveClass("hidden");
      }));
  });

  describe("when alwaysShowTabBar is false in package settings", () => {
    beforeEach(() => lumine.config.set("tabs.alwaysShowTabBar", false));

    describe("when more than one tab is open", () =>
      it("shows the tab bar", () => {
        expect(pane.getItems().length).toBe(3);
        expect(tabBar.element).not.toHaveClass("hidden");
      }));

    describe("when only one tab is open", () =>
      it("hides the tab bar", async () => {
        expect(pane.getItems().length).toBe(3);

        await pane.destroyItem(item1);

        await pane.destroyItem(item2);

        expect(pane.getItems().length).toBe(1);
        expect(tabBar.element).toHaveClass("hidden");
      }));

    describe("when there are multiple panes", () =>
      it("hides each tab bar separately", async () => {
        const item3 = new TestView("Item 3");
        const item4 = new TestView("Item 4");
        const pane2 = pane.splitRight({ items: [item3, item4] });
        const tabBar2 = new TabBarView(pane2, "center", transferScope);

        expect(tabBar.element).not.toHaveClass("hidden");
        expect(tabBar2.element).not.toHaveClass("hidden");

        await pane2.destroyItem(item3);

        expect(pane2.getItems().length).toBe(1);

        expect(tabBar.element).not.toHaveClass("hidden");
        expect(tabBar2.element).toHaveClass("hidden");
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
          expect(pane.getPendingItem()).toBe(editor);
          expect(tab.element).toHaveClass("pending-tab");
          expect(tab.itemTitle).toHaveClass("temp");

          triggerMouseEvent("dblclick", tab.itemTitle);
          expect(pane.getPendingItem()).toBeNull();
          expect(tab.element).not.toHaveClass("pending-tab");
          expect(tab.itemTitle).not.toHaveClass("temp");
        });

        it("makes the clicked tab pending and keeps the previous preview open", async () => {
          const editor = await lumine.workspace.open("sample.txt");
          const previous = await lumine.workspace.open("sample2.txt", { pending: true });

          triggerMouseEvent("dblclick", tabBar.tabForItem(editor).element);

          expect(pane.getActiveItem()).toBe(editor);
          expect(pane.getPendingItem()).toBe(editor);
          expect(previous.isDestroyed()).toBe(false);
          expect(tabBar.tabForItem(previous).element).not.toHaveClass("pending-tab");
          expect(tabBar.tabForItem(previous).itemTitle).not.toHaveClass("temp");
        });

        it("replaces a tab made pending when the next preview is opened", async () => {
          const editor = await lumine.workspace.open("sample.txt");
          triggerMouseEvent("dblclick", tabBar.tabForItem(editor).element);

          const next = await lumine.workspace.open("sample2.txt", { pending: true });

          expect(editor.isDestroyed()).toBe(true);
          expect(tabBar.tabForItem(editor)).toBeUndefined();
          expect(pane.getPendingItem()).toBe(next);
        });

        it("clears pending on edits even after the item has terminated pending before", async () => {
          const editor = await lumine.workspace.open("sample.txt", { pending: true });
          const tab = tabBar.tabForItem(editor);
          editor.terminatePendingState();
          triggerMouseEvent("dblclick", tab.element);
          expect(pane.getPendingItem()).toBe(editor);

          editor.insertText("x");

          expect(pane.getPendingItem()).toBeNull();
          expect(tab.element).not.toHaveClass("pending-tab");
          expect(tab.itemTitle).not.toHaveClass("temp");
        });

        it("ignores the close icon and context or non-primary double clicks", async () => {
          const editor = await lumine.workspace.open("sample.txt");
          const tab = tabBar.tabForItem(editor);

          triggerMouseEvent("dblclick", tab.element.querySelector(".close-icon"));
          if (process.platform === "darwin")
            triggerMouseEvent("dblclick", tab.element, { button: 0, ctrlKey: true });
          triggerMouseEvent("dblclick", tab.element, { button: 1 });
          triggerMouseEvent("dblclick", tab.element, { button: 2 });

          expect(pane.getPendingItem()).toBeNull();
          expect(editor.isDestroyed()).toBe(false);
        });
      });

      describe("when opening a new tab", () =>
        it("adds tab with class 'temp'", async () => {
          editor1 = null;
          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor1 = o;

          pane.activateItem(editor1);
          expect(tabBar.element.querySelectorAll(".tab .temp").length).toBe(1);
          expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).toHaveClass(
            "temp",
          );
        }));

      describe("when pane:toggle-pending-item is triggered on the pane", () =>
        it("toggles the active tab's pending state", async () => {
          editor1 = null;
          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor1 = o;

          pane.activateItem(editor1);
          expect(isPending(editor1)).toBe(true);
          lumine.commands.dispatch(
            lumine.workspace.getActivePane().getElement(),
            "pane:toggle-pending-item",
          );
          expect(isPending(editor1)).toBe(false);
          expect(tabBar.tabForItem(editor1).element).not.toHaveClass("pending-tab");

          lumine.commands.dispatch(pane.getElement(), "pane:toggle-pending-item");
          expect(isPending(editor1)).toBe(true);
          expect(tabBar.tabForItem(editor1).element).toHaveClass("pending-tab");
        }));

      describe("when there is a temp tab already", () => {
        it("it will replace an existing temporary tab", async () => {
          editor1 = null;
          let editor2 = null;

          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor1 = o;
          await lumine.workspace.open("sample2.txt", { pending: true }).then((o) => (editor2 = o));

          expect(editor1.isDestroyed()).toBe(true);
          expect(tabBar.tabForItem(editor1)).toBeUndefined();
          expect(tabBar.tabForItem(editor2).element.querySelector(".title")).toHaveClass("temp");
        });

        it("makes the tab permanent when double-clicking the tab", async () => {
          const o = await lumine.workspace.open("sample.txt", { pending: true });
          editor2 = o;

          pane.activateItem(editor2);
          expect(tabBar.tabForItem(editor2).element.querySelector(".title")).toHaveClass("temp");
          triggerMouseEvent("dblclick", tabBar.tabForItem(editor2).element, { button: 0 });
          expect(tabBar.tabForItem(editor2).element.querySelector(".title")).not.toHaveClass(
            "temp",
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
          await advanceClock(editor1.buffer.stoppedChangingDelay);

          expect(tabBar.tabForItem(editor1).element.querySelector(".title")).not.toHaveClass(
            "temp",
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

          expect(tabBar.tabForItem(editor1).element.querySelector(".title")).not.toHaveClass(
            "temp",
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
          expect(isPending(newEditor)).toBe(false);
          expect(tabBar2.tabForItem(newEditor).element.querySelector(".title")).not.toHaveClass(
            "temp",
          );
        });

        it("keeps the pending tab in the old pane", () => {
          expect(isPending(editor1)).toBe(true);
          expect(tabBar.tabForItem(editor1).element.querySelector(".title")).toHaveClass("temp");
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

          expect(
            tabBar2.tabForItem(pane2.getActiveItem()).element.querySelector(".title"),
          ).not.toHaveClass("temp");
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

    beforeEach(async () => {
      const tabsPackage = await lumine.packages.loadPackage("tabs");
      tabsPackage.activateStylesheets();
      jasmine.attachToDOM(tabBar.element);
      tab = tabBar.tabForItem(editor1);
      spyOn(tab, "setupVcsStatus").and.callThrough();
      spyOn(tab, "updateVcsStatus").and.callThrough();

      tab1 = tabBar.tabForItem(item1);
      tab1.path = "/some/path/outside/the/repository";
      spyOn(tab1, "updateVcsStatus").and.callThrough();

      // Mock the repository
      repository = jasmine.createSpyObj("repo", [
        "getWorkingDirectory",
        "isPathIgnoredCached",
        "getPathStatusSummary",
        "getStatusSnapshot",
        "ensureStatusSnapshot",
      ]);
      repository.getWorkingDirectory.and.returnValue(lumine.project.getPaths()[0]);
      repository.getStatusSnapshot.and.returnValue({ initialized: true });
      repository.ensureStatusSnapshot.and.resolveTo({ initialized: true });
      repository.onDidDestroy = () => ({ dispose() {} });
      spyOn(lumine.repositories, "retain").and.callFake(() => ({ dispose() {} }));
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
      spyOn(lumine.repositories, "getForPath").and.callFake((filePath) =>
        filePath === tab1.path ? null : repository,
      );
      spyOn(lumine.repositories, "resolveForPath").and.callFake((filePath) =>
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
      await conditionPromise(() => tab.updateVcsStatus.calls.count() > 1);
    });

    afterEach(() => {
      // The outer suite resets the project before Jasmine removes spies. Its
      // repository registry must see real repositories during that teardown.
      lumine.repositories.getForPath.and.callThrough();
      lumine.repositories.resolveForPath.and.callThrough();
    });

    describe("when working inside a VCS repository", () => {
      it("colors an ignored tab before inserting it into the tab bar", () => {
        repository.isPathIgnoredCached.and.returnValue(true);
        const item = new TestView("Ignored Item");
        item.getPath = () => path.join(lumine.project.getPaths()[0], "ignored.txt");
        const originalInsert = tabBar.insertTabAtIndex.bind(tabBar);
        spyOn(tabBar, "insertTabAtIndex").and.callFake((newTab, index) => {
          expect(newTab.element.isConnected).toBe(false);
          expect(newTab.itemTitle).toHaveClass("status-ignored");
          return originalInsert(newTab, index);
        });

        pane.addItem(item);

        expect(tabBar.insertTabAtIndex).toHaveBeenCalled();
        expect(repository.ensureStatusSnapshot).not.toHaveBeenCalled();
      });

      it("keeps the title visible while discovering its repository and first snapshot", async () => {
        lumine.repositories.getForPath.and.returnValue(null);
        repository.getStatusSnapshot.and.returnValue({ initialized: false });
        let resolveRepository, resolveSnapshot;
        lumine.repositories.resolveForPath.and.returnValue(
          new Promise((resolve) => (resolveRepository = resolve)),
        );
        repository.ensureStatusSnapshot.and.returnValue(
          new Promise((resolve) => (resolveSnapshot = resolve)),
        );
        const newTab = createFileTab();
        const setup = newTab.setupVcsStatus();
        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
        expect(newTab.itemTitle.offsetWidth).toBeGreaterThan(0);

        resolveRepository(repository);
        await flushMicrotasks();
        expect(repository.ensureStatusSnapshot).toHaveBeenCalled();
        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");

        repository.isPathIgnoredCached.and.returnValue(true);
        repository.getStatusSnapshot.and.returnValue({ initialized: true });
        resolveSnapshot();
        await setup;

        expect(newTab.itemTitle).toHaveClass("status-ignored");
        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
      });

      it("shows a non-Git title immediately while discovery is still pending", async () => {
        const filePath = path.join(temp.mkdirSync("tabs-outside-git-"), "[c] main_exp.dat");
        fs.writeFileSync(filePath, "sample text");
        lumine.repositories.getForPath.and.returnValue(null);
        let resolveRepository;
        lumine.repositories.resolveForPath.and.returnValue(
          new Promise((resolve) => (resolveRepository = resolve)),
        );

        const editor = await lumine.workspace.open(filePath);
        const newTab = tabBar.tabForItem(editor);
        const setup = newTab.setupVcsStatus();

        expect(newTab.itemTitle.textContent).toBe("[c] main_exp.dat");
        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
        await new Promise(requestAnimationFrame);
        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");

        resolveRepository(null);
        await setup;
        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
        expect(newTab.itemTitle).not.toHaveClass("status-ignored");
      });

      it("keeps an ordinary title when discovery finds no repository", async () => {
        lumine.repositories.getForPath.and.returnValue(null);
        lumine.repositories.resolveForPath.and.resolveTo(null);

        const newTab = createFileTab();
        await newTab.setupVcsStatus();

        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
        expect(newTab.itemTitle).not.toHaveClass("status-ignored");
      });

      it("keeps a non-Git title visible through repeated registry discoveries", async () => {
        lumine.repositories.getForPath.and.returnValue(null);
        lumine.repositories.resolveForPath.and.resolveTo(null);
        const newTab = createFileTab();
        await newTab.setupVcsStatus();

        for (let i = 0; i < 3; i++) {
          let resolveRepository;
          lumine.repositories.resolveForPath.and.returnValue(
            new Promise((resolve) => (resolveRepository = resolve)),
          );
          lumine.repositories.emitter.emit("did-change", {});

          expect(newTab.itemTitle.textContent).toBe("[c] main_exp.dat");
          expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
          resolveRepository(null);
          await flushMicrotasks();
          expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
        }
      });

      it("keeps the last Git color while resolving the same path again", async () => {
        repository.isPathIgnoredCached.and.returnValue(true);
        tab.updateVcsStatus(repository);
        lumine.repositories.getForPath.and.returnValue(null);
        let resolveRepository;
        lumine.repositories.resolveForPath.and.returnValue(
          new Promise((resolve) => (resolveRepository = resolve)),
        );

        const setup = tab.setupVcsStatus();

        expect(tab.itemTitle).toHaveClass("status-ignored");
        expect(getComputedStyle(tab.itemTitle).visibility).toBe("visible");
        resolveRepository(null);
        await setup;
        expect(tab.itemTitle).not.toHaveClass("status-ignored");
        expect(getComputedStyle(tab.itemTitle).visibility).toBe("visible");
      });

      it("keeps an unsaved title visible when its first path is resolved", async () => {
        expect(getComputedStyle(tab1.itemTitle).visibility).toBe("visible");
        lumine.repositories.getForPath.and.returnValue(null);
        let resolveRepository;
        lumine.repositories.resolveForPath.and.returnValue(
          new Promise((resolve) => (resolveRepository = resolve)),
        );

        const setup = tab1.setupVcsStatus();

        expect(getComputedStyle(tab1.itemTitle).visibility).toBe("visible");
        resolveRepository(null);
        await setup;
        expect(getComputedStyle(tab1.itemTitle).visibility).toBe("visible");
      });

      it("does not apply a Git color from an obsolete startup lookup", async () => {
        lumine.repositories.getForPath.and.returnValue(null);
        repository.isPathIgnoredCached.and.returnValue(true);
        let resolveFirst, resolveCurrent;
        lumine.repositories.resolveForPath.and.returnValue(
          new Promise((resolve) => (resolveFirst = resolve)),
        );
        const newTab = createFileTab();
        lumine.repositories.resolveForPath.and.returnValue(
          new Promise((resolve) => (resolveCurrent = resolve)),
        );
        const setup = newTab.setupVcsStatus();

        resolveFirst(repository);
        await flushMicrotasks();
        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
        expect(newTab.itemTitle).not.toHaveClass("status-ignored");
        expect(newTab.repoSubscriptions).toBeUndefined();
        resolveCurrent(null);
        await setup;
        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
      });

      it("keeps the title visible if the first snapshot fails", async () => {
        repository.getStatusSnapshot.and.returnValue({ initialized: false });
        const error = new Error("Git unavailable");
        repository.ensureStatusSnapshot.and.rejectWith(error);
        spyOn(console, "error");

        const newTab = createFileTab();
        await newTab.setupVcsStatus();

        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
        expect(console.error).toHaveBeenCalledWith("Unable to load tab Git status", error);

        repository.getStatusSnapshot.and.returnValue({ initialized: true });
        repository.isPathIgnoredCached.and.returnValue(true);
        repository.emitDidChangeStatusSnapshot();
        await conditionPromise(() => newTab.itemTitle.classList.contains("status-ignored"));

        repository.getStatusSnapshot.and.returnValue({ initialized: false });
        const retry = newTab.setupVcsStatus();
        expect(newTab.itemTitle).toHaveClass("status-ignored");
        expect(getComputedStyle(newTab.itemTitle).visibility).toBe("visible");
        await retry;
        expect(newTab.itemTitle).toHaveClass("status-ignored");
      });

      it("discards an old snapshot when the item's path changes", async () => {
        repository.isPathIgnoredCached.and.returnValue(true);
        tab.updateVcsStatus(repository);
        repository.getStatusSnapshot.and.returnValue({ initialized: false });
        let resolveSnapshot;
        repository.ensureStatusSnapshot.and.returnValue(
          new Promise((resolve) => (resolveSnapshot = resolve)),
        );
        const oldSetup = tab.setupVcsStatus();
        await flushMicrotasks();
        tab.path = tab1.path;
        const setup = tab.setupVcsStatus();
        expect(tab.itemTitle).not.toHaveClass("status-ignored");
        expect(getComputedStyle(tab.itemTitle).visibility).toBe("visible");
        await setup;

        repository.isPathIgnoredCached.and.returnValue(true);
        resolveSnapshot();
        await oldSetup;

        expect(tab.itemTitle).not.toHaveClass("status-ignored");
        expect(getComputedStyle(tab.itemTitle).visibility).toBe("visible");
        expect(tab.repoSubscriptions).toBeNull();
      });

      it("discards repository discovery after the tab is destroyed", async () => {
        lumine.repositories.getForPath.and.returnValue(null);
        let resolveRepository;
        lumine.repositories.resolveForPath.and.returnValue(
          new Promise((resolve) => (resolveRepository = resolve)),
        );
        const setup = tab.setupVcsStatus();
        tab.destroy();

        resolveRepository(repository);
        await setup;

        expect(repository.ensureStatusSnapshot).not.toHaveBeenCalled();
        expect(tab.repoSubscriptions).toBeNull();
      });

      it("adds custom style for new items", () => {
        repository.getPathStatusSummary.and.returnValue({
          source: "cache",
          conflicted: false,
          modified: false,
          added: true,
        });
        tab.updateVcsStatus(repository);
        expect(tabBar.element.querySelectorAll(".tab")[1].querySelector(".title")).toHaveClass(
          "status-added",
        );
      });

      it("adds custom style for modified items", () => {
        repository.getPathStatusSummary.and.returnValue({
          source: "cache",
          conflicted: false,
          modified: true,
          added: false,
        });
        tab.updateVcsStatus(repository);
        expect(tabBar.element.querySelectorAll(".tab")[1].querySelector(".title")).toHaveClass(
          "status-modified",
        );
      });

      it("adds custom style for conflicted items", () => {
        repository.getPathStatusSummary.and.returnValue({
          source: "snapshot",
          conflicted: true,
          modified: false,
          added: false,
        });
        tab.updateVcsStatus(repository);
        expect(tabBar.element.querySelectorAll(".tab")[1].querySelector(".title")).toHaveClass(
          "status-conflicted",
        );
      });

      it("adds custom style for ignored items", () => {
        repository.isPathIgnoredCached.and.returnValue(true);
        tab.updateVcsStatus(repository);
        expect(tabBar.element.querySelectorAll(".tab")[1].querySelector(".title")).toHaveClass(
          "status-ignored",
        );
      });

      it("does not add any styles for items not in the repository", () => {
        expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).not.toHaveClass(
          "status-added",
        );
        expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).not.toHaveClass(
          "status-modified",
        );
        expect(tabBar.element.querySelectorAll(".tab")[0].querySelector(".title")).not.toHaveClass(
          "status-ignored",
        );
      });
    });

    describe("when changes in item statuses are notified", () => {
      it("updates status for items in the repository without synchronous fan-out", async () => {
        tab.updateVcsStatus.calls.reset();
        repository.emitDidChangeStatusSnapshot();
        expect(tab.updateVcsStatus.calls.count()).toEqual(0);
        await conditionPromise(() => tab.updateVcsStatus.calls.count() > 0);
        expect(tab.updateVcsStatus.calls.count()).toEqual(1);
      });

      it("updates the status of an item if it has changed", async () => {
        expect(tabBar.element.querySelectorAll(".tab")[1].querySelector(".title")).not.toHaveClass(
          "status-modified",
        );
        repository.getPathStatusSummary.and.returnValue({
          source: "cache",
          conflicted: false,
          modified: true,
          added: false,
        });
        const updateCount = tab.updateVcsStatus.calls.count();
        repository.emitDidChangeStatusSnapshot();
        await conditionPromise(() => tab.updateVcsStatus.calls.count() > updateCount);
        expect(tabBar.element.querySelectorAll(".tab")[1].querySelector(".title")).toHaveClass(
          "status-modified",
        );
      });

      it("does not update status for items not in the repository", () => {
        tab1.updateVcsStatus.calls.reset();
        repository.emitDidChangeStatusSnapshot();
        expect(tab1.updateVcsStatus.calls.count()).toEqual(0);
      });
    });

    describe("when an item is saved", () => {
      it("does not update VCS subscription if the item's path remains the same", () => {
        tab.setupVcsStatus.calls.reset();
        tab.item.buffer.emitter.emit("did-save", { path: tab.path });
        expect(tab.setupVcsStatus.calls.count()).toBe(0);
      });

      it("updates VCS subscription if the item's path has changed", () => {
        tab.setupVcsStatus.calls.reset();
        tab.item.buffer.emitter.emit("did-save", { path: "/some/other/path" });
        expect(tab.setupVcsStatus.calls.count()).toBe(1);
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
          expect(dockElement.querySelectorAll(".tab").length).toBe(0);
          pane = dock.getActivePane();
          pane.activateItem(item);
          expect(dockElement.querySelectorAll(".tab").length).toBe(1);
          pane.destroyItem(item);
          expect(dockElement.querySelectorAll(".tab").length).toBe(0);
        });
      });
    }
  });
});
