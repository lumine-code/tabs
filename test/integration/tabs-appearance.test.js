const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { TestView, useTabBar } = require("./helpers/tab-bar");

describe("TabBarView", () => {
  const fixture = useTabBar();

  describe("when a tab item's title changes", () =>
    it("updates the title of the item's tab", () => {
      fixture.editor1.buffer.setPath("/this/is-a/test.txt");
      assert.match(
        fixture.tabBar.tabForItem(fixture.editor1).element.textContent,
        new RegExp("test.txt"),
      );
    }));

  describe("when two tabs have the same title", () =>
    it("displays the long title on the tab if it's available from the item", () => {
      fixture.item1.title = "Old Man";
      fixture.item1.longTitle = "Grumpy Old Man";
      fixture.item1.emitTitleChanged();
      fixture.item2.title = "Old Man";
      fixture.item2.longTitle = "Jolly Old Man";
      fixture.item2.emitTitleChanged();

      assert.match(
        fixture.tabBar.tabForItem(fixture.item1).element.textContent,
        new RegExp("Grumpy Old Man"),
      );
      assert.match(
        fixture.tabBar.tabForItem(fixture.item2).element.textContent,
        new RegExp("Jolly Old Man"),
      );

      fixture.item2.longTitle = undefined;
      fixture.item2.emitTitleChanged();

      assert.match(
        fixture.tabBar.tabForItem(fixture.item1).element.textContent,
        new RegExp("Grumpy Old Man"),
      );
      assert.match(
        fixture.tabBar.tabForItem(fixture.item2).element.textContent,
        new RegExp("Old Man"),
      );
    }));

  describe("the close button", () => {
    it("is present in the center, regardless of the value returned by isPermanentDockItem()", () => {
      const item3 = new TestView("Item 3", undefined, "squirrel", "sample.js");
      assert.equal(item3.isPermanentDockItem, undefined);
      const item4 = new TestView("Item 4", undefined, "squirrel", "sample.js", true);
      assert.equal(typeof item4.isPermanentDockItem, "function");
      const item5 = new TestView("Item 5", undefined, "squirrel", "sample.js", false);
      assert.equal(typeof item5.isPermanentDockItem, "function");
      fixture.pane.activateItem(item3);
      fixture.pane.activateItem(item4);
      fixture.pane.activateItem(item5);
      const tabs = fixture.tabBar.element.querySelectorAll(".tab");
      assert.notEqual(tabs[2].querySelector(".close-icon"), null);
      assert.notEqual(tabs[3].querySelector(".close-icon"), null);
      assert.notEqual(tabs[4].querySelector(".close-icon"), null);
    });

    if (lumine.workspace.getRightDock == null) {
      return;
    }
    describe("in docks", () => {
      beforeEach(() => {
        fixture.pane = lumine.workspace.getRightDock().getActivePane();
        fixture.tabBar = fixture.createBar(fixture.pane, "right");
      });

      for (const [title, permanent, visible] of [
        ["isn't shown if the method returns true", true, false],
        ["is shown if the method returns false", false, true],
        ["is shown if the method doesn't exist", undefined, true],
      ]) {
        it(title, () => {
          const item = new TestView("Item 1", undefined, "squirrel", "sample.js", permanent);
          assert.equal(
            typeof item.isPermanentDockItem,
            permanent === undefined ? "undefined" : "function",
          );
          fixture.pane.activateItem(item);
          assert.equal(Boolean(fixture.tabBar.element.querySelector(".tab .close-icon")), visible);
        });
      }
    });
  });

  describe("when an item has an icon defined", () => {
    it("displays the icon on the tab", () => {
      assert.ok(
        fixture.tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon"),
      );
      assert.ok(
        fixture.tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon-squirrel"),
      );
    });

    it("falls back to the item's path if its named icon is removed", () => {
      fixture.item1.getIconName = null;
      fixture.item1.emitIconChanged();
      assert.ok(
        fixture.tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon-file-text"),
      );
      assert.ok(
        !fixture.tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon-squirrel"),
      );
    });

    it("updates the icon on the tab if the icon is changed", () => {
      fixture.item1.getIconName = () => "zap";
      fixture.item1.emitIconChanged();
      assert.ok(
        fixture.tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon"),
      );
      assert.ok(
        fixture.tabBar.element
          .querySelectorAll(".tab")[0]
          .querySelector(".title")
          .classList.contains("icon-zap"),
      );
    });

    describe("when showIcon is set to true in package settings", () => {
      beforeEach(async (t) => {
        t.mock.method(fixture.tabBar.tabForItem(fixture.item1), "updateIconVisibility");

        lumine.config.set("tabs.showIcons", true);

        await conditionPromise(
          () => fixture.tabBar.tabForItem(fixture.item1).updateIconVisibility.mock.callCount() > 0,
        );

        fixture.tabBar.tabForItem(fixture.item1).updateIconVisibility.mock.resetCalls();
      });

      it("doesn't hide the icon", () =>
        assert.ok(
          !fixture.tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("hide-icon"),
        ));

      it("hides the icon from the tab when showIcon is changed to false", async () => {
        lumine.config.set("tabs.showIcons", false);

        await conditionPromise(
          () => fixture.tabBar.tabForItem(fixture.item1).updateIconVisibility.mock.callCount() > 0,
        );

        assert.ok(
          fixture.tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("hide-icon"),
        );
      });
    });

    describe("when showIcon is set to false in package settings", () => {
      beforeEach(async (t) => {
        t.mock.method(fixture.tabBar.tabForItem(fixture.item1), "updateIconVisibility");

        lumine.config.set("tabs.showIcons", false);

        await conditionPromise(
          () => fixture.tabBar.tabForItem(fixture.item1).updateIconVisibility.mock.callCount() > 0,
        );

        fixture.tabBar.tabForItem(fixture.item1).updateIconVisibility.mock.resetCalls();
      });

      it("hides the icon", () =>
        assert.ok(
          fixture.tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("hide-icon"),
        ));

      it("shows the icon on the tab when showIcon is changed to true", async () => {
        lumine.config.set("tabs.showIcons", true);

        await conditionPromise(
          () => fixture.tabBar.tabForItem(fixture.item1).updateIconVisibility.mock.callCount() > 0,
        );

        assert.ok(
          !fixture.tabBar.element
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
        !fixture.tabBar.element
          .querySelectorAll(".tab")[2]
          .querySelector(".title")
          .classList.contains("icon"),
      );
      assert.ok(
        !fixture.tabBar.element
          .querySelectorAll(".tab")[2]
          .querySelector(".title")
          .classList.contains("icon-squirrel"),
      );
    });

    it("shows the icon on the tab if an icon is defined", () => {
      fixture.item2.getIconName = () => "squirrel";
      fixture.item2.emitIconChanged();
      assert.ok(
        fixture.tabBar.element
          .querySelectorAll(".tab")[2]
          .querySelector(".title")
          .classList.contains("icon"),
      );
      assert.ok(
        fixture.tabBar.element
          .querySelectorAll(".tab")[2]
          .querySelector(".title")
          .classList.contains("icon-squirrel"),
      );
    });
  });

  describe("when a tab item's file state changes", () =>
    it("updates the tab's data-file-state attribute", async () => {
      const tab = fixture.tabBar.tabForItem(fixture.editor1);
      assert.equal(fixture.editor1.getFileState(), "unmodified");
      assert.equal(tab.element.dataset.fileState, "unmodified");

      fixture.editor1.insertText("x");
      await conditionPromise(() => tab.element.dataset.fileState === "modified", "modified tab");
      assert.equal(fixture.editor1.getFileState(), "modified");
      assert.equal(tab.element.dataset.fileState, "modified");

      fixture.editor1.undo();
      await conditionPromise(() => tab.element.dataset.fileState === "unmodified", "restored tab");
      assert.equal(fixture.editor1.getFileState(), "unmodified");
      assert.equal(tab.element.dataset.fileState, "unmodified");
    }));
});
