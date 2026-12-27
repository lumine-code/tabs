const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { triggerMouseEvent, triggerClickEvent } = require("../../spec/event-helpers");
const { TestView, useTabBar } = require("./helpers/tab-bar");

describe("TabBarView", () => {
  const fixture = useTabBar();

  describe("when a tab is clicked", () => {
    it("shows the associated item on the pane and focuses the pane", (t) => {
      t.mock.method(fixture.pane, "activate", () => {});

      let { mousedown, click } = triggerClickEvent(fixture.tabBar.tabAtIndex(0).element, {
        button: 0,
      });
      assert.equal(fixture.pane.getActiveItem(), fixture.pane.getItems()[0]);
      // allows dragging
      assert.equal(mousedown.defaultPrevented, false);
      assert.equal(click.defaultPrevented, true);

      ({ mousedown, click } = triggerClickEvent(fixture.tabBar.tabAtIndex(2).element, {
        button: 0,
      }));
      assert.equal(fixture.pane.getActiveItem(), fixture.pane.getItems()[2]);
      // allows dragging
      assert.equal(mousedown.defaultPrevented, false);
      assert.equal(click.defaultPrevented, true);
      assert.equal(fixture.pane.activate.mock.callCount(), 2);
    });

    it("focuses the pane item when the active tab is clicked", () => {
      const paneElement = fixture.pane.getElement();
      paneElement.insertBefore(fixture.tabBar.element, paneElement.firstChild);
      globalThis.attachToDOM(paneElement);
      fixture.pane.activateItem(fixture.editor1);

      fixture.tabBar.element.focus();
      assert.equal(document.activeElement, fixture.tabBar.element);

      triggerClickEvent(fixture.tabBar.tabForItem(fixture.editor1).element, { button: 0 });

      assert.equal(lumine.views.getView(fixture.editor1).contains(document.activeElement), true);
    });

    it("can reorder tabs while the pane item has focus", () => {
      const paneElement = fixture.pane.getElement();
      paneElement.insertBefore(fixture.tabBar.element, paneElement.firstChild);
      globalThis.attachToDOM(lumine.workspace.getElement());
      fixture.pane.activateItem(fixture.editor1);
      fixture.pane.activate();

      const editorElement = lumine.views.getView(fixture.editor1);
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
      assert.deepEqual(fixture.pane.getItems(), [fixture.editor1, fixture.item1, fixture.item2]);

      press("pagedown");
      assert.deepEqual(fixture.pane.getItems(), [fixture.item1, fixture.editor1, fixture.item2]);
    });

    it("closes the tab when middle clicked", () => {
      const { click } = triggerClickEvent(fixture.tabBar.tabForItem(fixture.editor1).element, {
        button: 1,
      });

      assert.equal(fixture.pane.getItems().length, 2);
      assert.equal(fixture.pane.getItems().indexOf(fixture.editor1), -1);
      assert.ok(fixture.editor1.isDestroyed());
      assert.equal(fixture.tabBar.getTabs().length, 2);
      assert.doesNotMatch(fixture.tabBar.element.textContent, new RegExp("sample.js"));

      assert.equal(click.defaultPrevented, true);
    });

    it("doesn't switch tab when right clicked", (t) => {
      t.mock.method(fixture.pane, "activate", () => {});

      const { mousedown } = triggerClickEvent(fixture.tabBar.tabAtIndex(0).element, { button: 2 });
      assert.notEqual(fixture.pane.getActiveItem(), fixture.pane.getItems()[0]);
      assert.equal(mousedown.defaultPrevented, true);

      // We don't switch tabs, but the pane should still be activated
      // because of the mouse click
      assert.notEqual(fixture.pane.activate.mock.callCount(), 0);
    });

    for (const platform of ["win32", "linux", "darwin"]) {
      it(`treats Ctrl-click as contextual only on macOS (${platform})`, () => {
        const descriptor = Object.getOwnPropertyDescriptor(process, "platform");
        Object.defineProperty(process, "platform", { ...descriptor, value: platform });
        try {
          const { mousedown } = triggerClickEvent(fixture.tabBar.tabAtIndex(0).element, {
            button: 0,
            ctrlKey: true,
          });
          assert.equal(
            fixture.pane.getActiveItem() === fixture.pane.getItems()[0],
            platform !== "darwin",
          );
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
      fixture.tabBar.tabForItem(fixture.editor1).element.querySelector(".close-icon").click();
      assert.equal(fixture.pane.getItems().length, 2);
      assert.equal(fixture.pane.getItems().indexOf(fixture.editor1), -1);
      assert.ok(fixture.editor1.isDestroyed());
      assert.equal(fixture.tabBar.getTabs().length, 2);
      assert.doesNotMatch(fixture.tabBar.element.textContent, new RegExp("sample.js"));
    }));

  describe("when an item is activated", () => {
    let item3;
    beforeEach(() => {
      item3 = new TestView("Item 3");
      fixture.pane.activateItem(item3);

      // Set up styles so the tab bar has a scrollbar
      fixture.tabBar.element.style.display = "flex";
      fixture.tabBar.element.style.overflowX = "scroll";
      fixture.tabBar.element.style.margin = "0";

      const container = document.createElement("div");
      container.style.width = "150px";
      container.appendChild(fixture.tabBar.element);
      globalThis.attachToDOM(container);

      // Pin the tab widths so that which tabs are visible does not depend on
      // the platform's font metrics: three 45px tabs fit the 150px container,
      // the fourth overflows.
      const style = document.createElement("style");
      style.textContent = ".tab-bar .tab { width: 45px; flex: none; }";
      globalThis.attachToDOM(style);

      // Expect there to be content to scroll
      assert.ok(fixture.tabBar.element.scrollWidth > fixture.tabBar.element.clientWidth);
    });

    it("does not scroll to the item when it is visible", () => {
      fixture.pane.activateItem(fixture.item1);
      assert.equal(fixture.tabBar.element.scrollLeft, 0);

      fixture.pane.activateItem(fixture.editor1);
      assert.equal(fixture.tabBar.element.scrollLeft, 0);

      fixture.pane.activateItem(fixture.item2);
      assert.equal(fixture.tabBar.element.scrollLeft, 0);

      fixture.pane.activateItem(item3);
      assert.ok(!(fixture.tabBar.element.scrollLeft === 0));
    });

    it("scrolls to the item when it isn't completely visible", () => {
      fixture.tabBar.element.scrollLeft = 5;
      assert.equal(fixture.tabBar.element.scrollLeft, 5); // This can be 0 if there is no horizontal scrollbar

      fixture.pane.activateItem(fixture.item1);
      assert.equal(fixture.tabBar.element.scrollLeft, 0);

      fixture.pane.activateItem(item3);
      assert.equal(
        fixture.tabBar.element.scrollLeft,
        fixture.tabBar.element.scrollWidth - fixture.tabBar.element.clientWidth,
      );
    });

    it("reveals the tab without moving the surrounding viewport", () => {
      const strip = fixture.tabBar.element;
      const viewport = document.createElement("div");
      viewport.style.cssText =
        "position:fixed;left:0;top:0;width:720px;height:340px;overflow:auto;overflow-anchor:none";
      const spacer = document.createElement("div");
      spacer.style.height = "370px";
      viewport.append(spacer, strip.parentElement, spacer.cloneNode());
      globalThis.attachToDOM(viewport);
      fixture.pane.activateItem(fixture.item1);
      viewport.scrollTop = 128;
      const top = viewport.scrollTop;
      assert.ok(top > 0);
      fixture.pane.activateItem(item3);
      assert.ok(strip.scrollLeft > 0);
      assert.equal(viewport.scrollTop, top);
    });
  });

  describe("when the tab bar is double clicked", () =>
    it("opens a new empty editor", (t) => {
      const newFileHandler = t.mock.fn();
      lumine.commands.add(fixture.tabBar.element, "application:new-file", newFileHandler);

      triggerMouseEvent("dblclick", fixture.tabBar.getTabs()[0].element);
      assert.equal(newFileHandler.mock.callCount(), 0);

      triggerMouseEvent("dblclick", fixture.tabBar.element);
      assert.equal(newFileHandler.mock.callCount(), 1);
    }));

  describe("when the tab bar is right-clicked", () => {
    it("releases widths that a native context menu could otherwise strand", () => {
      globalThis.attachToDOM(fixture.tabBar.element);
      triggerMouseEvent("mouseenter", fixture.tabBar.element);
      assert.notEqual(fixture.tabBar.tabAtIndex(0).element.style.maxWidth, "");

      triggerClickEvent(fixture.tabBar.tabAtIndex(0).element, { button: 2 });

      assert.equal(fixture.tabBar.tabAtIndex(0).element.style.maxWidth, "");
      assert.equal(fixture.tabBar.tabAtIndex(1).element.style.maxWidth, "");
    });

    it("adds the right-clicked class when right-clicked", () => {
      triggerClickEvent(fixture.tabBar.tabAtIndex(0).element, { button: 2 });
      assert.equal(fixture.tabBar.tabAtIndex(0).element.classList.contains("right-clicked"), true);
      triggerClickEvent(fixture.tabBar.tabAtIndex(2).element, { button: 2 });
      assert.equal(fixture.tabBar.tabAtIndex(2).element.classList.contains("right-clicked"), true);
      assert.equal(fixture.tabBar.tabAtIndex(0).element.classList.contains("right-clicked"), false);
    });

    it("forgets the right-clicked tab when the bar's empty space is right-clicked", () => {
      triggerClickEvent(fixture.tabBar.tabAtIndex(0).element, { button: 2 });
      assert.equal(fixture.tabBar.interaction.contextTab, fixture.tabBar.tabAtIndex(0));

      triggerClickEvent(fixture.tabBar.element, { button: 2 });
      assert.equal(fixture.tabBar.interaction.contextTab, undefined);
      assert.equal(fixture.tabBar.tabAtIndex(0).element.classList.contains("right-clicked"), false);
    });
  });
});
