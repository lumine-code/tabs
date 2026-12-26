const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { triggerMouseEvent, buildDragEvents } = require("../../spec/event-helpers");
const { TestView, useTabBar } = require("./helpers/tab-bar");

describe("TabBarView", () => {
  const fixture = useTabBar();

  describe(".initialize(pane)", () => {
    it("creates a tab for each item on the tab bar's parent pane", () => {
      assert.equal(fixture.pane.getItems().length, 3);
      assert.equal(fixture.tabBar.element.querySelectorAll(".tab").length, 3);

      assert.equal(
        fixture.tabBar.element.querySelectorAll(".tab")[0].querySelector(".title").textContent,
        fixture.item1.getTitle(),
      );
      assert.equal(
        fixture.tabBar.element.querySelectorAll(".tab")[0].querySelector(".title").dataset.name,
        undefined,
      );
      assert.equal(
        fixture.tabBar.element.querySelectorAll(".tab")[0].querySelector(".title").dataset.path,
        undefined,
      );
      assert.equal(fixture.tabBar.element.querySelectorAll(".tab")[0].dataset.type, "TestView");

      assert.equal(
        fixture.tabBar.element.querySelectorAll(".tab")[1].querySelector(".title").textContent,
        fixture.editor1.getTitle(),
      );
      assert.equal(
        fixture.tabBar.element.querySelectorAll(".tab")[1].querySelector(".title").dataset.name,
        path.basename(fixture.editor1.getPath()),
      );
      assert.equal(
        fixture.tabBar.element.querySelectorAll(".tab")[1].querySelector(".title").dataset.path,
        fixture.editor1.getPath(),
      );
      assert.equal(fixture.tabBar.element.querySelectorAll(".tab")[1].dataset.type, "TextEditor");

      assert.equal(
        fixture.tabBar.element.querySelectorAll(".tab")[2].querySelector(".title").textContent,
        fixture.item2.getTitle(),
      );
      assert.equal(
        fixture.tabBar.element.querySelectorAll(".tab")[2].querySelector(".title").dataset.name,
        undefined,
      );
      assert.equal(
        fixture.tabBar.element.querySelectorAll(".tab")[2].querySelector(".title").dataset.path,
        undefined,
      );
      assert.equal(fixture.tabBar.element.querySelectorAll(".tab")[0].dataset.type, "TestView");
    });

    it("highlights the tab for the active pane item", () =>
      assert.ok(fixture.tabBar.element.querySelectorAll(".tab")[2].classList.contains("active")));

    it("emits a warning when ::onDid... functions are not valid Disposables", (t) => {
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
      t.mock.method(console, "warn", (message, object) => warnings.push({ message, object }));

      const badItem = new BadView("Item 3");
      fixture.pane.addItem(badItem);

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
      fixture.pane.activateItem(fixture.item1);
      assert.equal(fixture.tabBar.element.querySelectorAll(".active").length, 1);
      assert.ok(fixture.tabBar.element.querySelectorAll(".tab")[0].classList.contains("active"));

      fixture.pane.activateItem(fixture.item2);
      assert.equal(fixture.tabBar.element.querySelectorAll(".active").length, 1);
      assert.ok(fixture.tabBar.element.querySelectorAll(".tab")[2].classList.contains("active"));
    }));

  describe("when a new item is added to the pane", () => {
    it("sets modified on a new tab whose item is initially modified", async () => {
      const editor2 = await lumine.workspace.createItemForURI("sample.txt");

      editor2.insertText("x");
      fixture.pane.activateItem(editor2);
      assert.equal(fixture.tabBar.tabForItem(editor2).element.dataset.fileState, "modified");
    });

    describe("when addNewTabsAtEnd is set to true in package settings", () => {
      it("adds a tab for the new item at the end of the tab bar", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", true);
        const item3 = new TestView("Item 3");
        fixture.pane.activateItem(item3);
        assert.equal(fixture.tabBar.element.querySelectorAll(".tab").length, 4);
        assert.match(
          fixture.tabBar.tabAtIndex(3).element.querySelector(".title").textContent,
          new RegExp("Item 3"),
        );
      });

      it("puts the new tab at the last index of the pane's items", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", true);
        const item3 = new TestView("Item 3");
        // activate item1 so default is to add immediately after
        fixture.pane.activateItem(fixture.item1);
        fixture.pane.activateItem(item3);
        assert.deepEqual(fixture.pane.getItems()[fixture.pane.getItems().length - 1], item3);
      });
    });

    describe("when addNewTabsAtEnd is set to false in package settings", () =>
      it("adds a tab for the new item at the same index as the item in the pane", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", false);
        fixture.pane.activateItem(fixture.item1);
        const item3 = new TestView("Item 3");
        fixture.pane.activateItem(item3);
        assert.equal(fixture.tabBar.element.querySelectorAll(".tab").length, 4);
        assert.match(
          fixture.tabBar.tabAtIndex(1).element.querySelector(".title").textContent,
          new RegExp("Item 3"),
        );
      }));
  });

  describe("when an item is removed from the pane", () => {
    it("removes the item's tab from the tab bar", () => {
      fixture.pane.destroyItem(fixture.item2);
      assert.equal(fixture.tabBar.getTabs().length, 2);
      assert.doesNotMatch(fixture.tabBar.element.textContent, new RegExp("Item 2"));
    });

    it("releases the remaining widths when the dragged tab moves to another pane", () => {
      globalThis.attachToDOM(fixture.tabBar.element);
      const movedTab = fixture.tabBar.tabForItem(fixture.item1).element;
      const [dragStartEvent] = buildDragEvents(movedTab, fixture.tabBar.element);
      const targetPane = fixture.pane.splitRight();

      triggerMouseEvent("mouseenter", fixture.tabBar.element);
      movedTab.dispatchEvent(dragStartEvent);
      fixture.pane.moveItemToPane(fixture.item1, targetPane, 0);

      assert.equal(fixture.tabBar.tabAtIndex(0).element.style.maxWidth, "");
      assert.equal(fixture.tabBar.tabAtIndex(1).element.style.maxWidth, "");
    });

    it("updates the titles of the remaining tabs", () => {
      assert.match(
        fixture.tabBar.tabForItem(fixture.item2).element.textContent,
        new RegExp("Item 2"),
      );
      fixture.item2.longTitle = "2";
      const item2a = new TestView("Item 2");
      item2a.longTitle = "2a";
      fixture.pane.activateItem(item2a);
      assert.match(fixture.tabBar.tabForItem(fixture.item2).element.textContent, new RegExp("2"));
      assert.match(fixture.tabBar.tabForItem(item2a).element.textContent, new RegExp("2a"));
      fixture.pane.destroyItem(item2a);
      assert.match(
        fixture.tabBar.tabForItem(fixture.item2).element.textContent,
        new RegExp("Item 2"),
      );
    });
  });

  describe("when a pane item moves to a new index", () => {
    // behavior is independent of addNewTabs config
    describe("when addNewTabsAtEnd is set to true in package settings", () =>
      it("updates the order of the tabs to match the new item order", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", true);
        assert.deepEqual(
          fixture.tabBar.getTabs().map((tab) => tab.element.textContent),
          ["Item 1", "sample.js", "Item 2"],
        );
        fixture.pane.moveItem(fixture.item2, 1);
        assert.deepEqual(
          fixture.tabBar.getTabs().map((tab) => tab.element.textContent),
          ["Item 1", "Item 2", "sample.js"],
        );
        fixture.pane.moveItem(fixture.editor1, 0);
        assert.deepEqual(
          fixture.tabBar.getTabs().map((tab) => tab.element.textContent),
          ["sample.js", "Item 1", "Item 2"],
        );
        fixture.pane.moveItem(fixture.item1, 2);
        assert.deepEqual(
          fixture.tabBar.getTabs().map((tab) => tab.element.textContent),
          ["sample.js", "Item 2", "Item 1"],
        );
      }));

    describe("when addNewTabsAtEnd is set to false in package settings", () =>
      it("updates the order of the tabs to match the new item order", () => {
        lumine.config.set("tabs.addNewTabsAtEnd", false);
        assert.deepEqual(
          fixture.tabBar.getTabs().map((tab) => tab.element.textContent),
          ["Item 1", "sample.js", "Item 2"],
        );
        fixture.pane.moveItem(fixture.item2, 1);
        assert.deepEqual(
          fixture.tabBar.getTabs().map((tab) => tab.element.textContent),
          ["Item 1", "Item 2", "sample.js"],
        );
        fixture.pane.moveItem(fixture.editor1, 0);
        assert.deepEqual(
          fixture.tabBar.getTabs().map((tab) => tab.element.textContent),
          ["sample.js", "Item 1", "Item 2"],
        );
        fixture.pane.moveItem(fixture.item1, 2);
        assert.deepEqual(
          fixture.tabBar.getTabs().map((tab) => tab.element.textContent),
          ["sample.js", "Item 2", "Item 1"],
        );
      }));
  });
});
