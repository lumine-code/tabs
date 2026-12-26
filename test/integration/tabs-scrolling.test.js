const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { buildWheelEvent, buildWheelPlusShiftEvent } = require("../../spec/event-helpers");
const { TestView, useTabBar } = require("./helpers/tab-bar");

describe("TabBarView", () => {
  const fixture = useTabBar();

  describe("when the mouse wheel is used on the tab bar", () => {
    describe("when tabScrolling is true in package settings", () => {
      beforeEach(() => {
        lumine.config.set("tabs.tabScrolling", true);
        return lumine.config.set("tabs.tabScrollingThreshold", 120);
      });

      describe("when the mouse wheel scrolls up", () => {
        it("changes the active tab to the previous tab", () => {
          assert.equal(fixture.pane.getActiveItem(), fixture.item2);
          fixture.tabBar.element.dispatchEvent(buildWheelEvent(120));
          assert.equal(fixture.pane.getActiveItem(), fixture.editor1);
        });

        it("changes the active tab to the previous tab only after the wheelDelta crosses the threshold", () => {
          assert.equal(fixture.pane.getActiveItem(), fixture.item2);
          fixture.tabBar.element.dispatchEvent(buildWheelEvent(50));
          assert.equal(fixture.pane.getActiveItem(), fixture.item2);
          fixture.tabBar.element.dispatchEvent(buildWheelEvent(50));
          assert.equal(fixture.pane.getActiveItem(), fixture.item2);
          fixture.tabBar.element.dispatchEvent(buildWheelEvent(50));
          assert.equal(fixture.pane.getActiveItem(), fixture.editor1);
        });
      });

      describe("when the mouse wheel scrolls down", () =>
        it("changes the active tab to the previous tab", () => {
          assert.equal(fixture.pane.getActiveItem(), fixture.item2);
          fixture.tabBar.element.dispatchEvent(buildWheelEvent(-120));
          assert.equal(fixture.pane.getActiveItem(), fixture.item1);
        }));

      for (const [direction, delta] of [
        ["up", 120],
        ["down", -120],
      ]) {
        describe("when the mouse wheel scrolls " + direction + " and shift key is pressed", () => {
          it("does not change the active tab", () => {
            assert.equal(fixture.pane.getActiveItem(), fixture.item2);
            fixture.tabBar.element.dispatchEvent(buildWheelPlusShiftEvent(delta));
            assert.equal(fixture.pane.getActiveItem(), fixture.item2);
          });
        });
      }

      describe("when the tabScrolling is changed to false", () =>
        it("does not change the active tab when scrolling", () => {
          lumine.config.set("tabs.tabScrolling", false);

          assert.equal(fixture.pane.getActiveItem(), fixture.item2);
          fixture.tabBar.element.dispatchEvent(buildWheelEvent(120));
          assert.equal(fixture.pane.getActiveItem(), fixture.item2);
        }));
    });

    describe("when tabScrolling is false in package settings", () => {
      beforeEach(() => lumine.config.set("tabs.tabScrolling", false));

      for (const [direction, delta] of [
        ["up", 120],
        ["down", -120],
      ]) {
        describe("when the mouse wheel scrolls " + direction + " one unit", () => {
          it("does not change the active tab", () => {
            assert.equal(fixture.pane.getActiveItem(), fixture.item2);
            fixture.tabBar.element.dispatchEvent(buildWheelEvent(delta));
            assert.equal(fixture.pane.getActiveItem(), fixture.item2);
          });
        });
      }
    });
  });

  describe("when alwaysShowTabBar is true in package settings", () => {
    beforeEach(() => lumine.config.set("tabs.alwaysShowTabBar", true));

    describe("when more than one tab is open", () =>
      it("shows the tab bar", () => {
        assert.equal(fixture.pane.getItems().length, 3);
        assert.ok(!fixture.tabBar.element.classList.contains("hidden"));
      }));

    describe("when only one tab is open", () =>
      it("shows the tab bar", async () => {
        assert.equal(fixture.pane.getItems().length, 3);

        await fixture.pane.destroyItem(fixture.item1);

        await fixture.pane.destroyItem(fixture.item2);

        assert.equal(fixture.pane.getItems().length, 1);
        assert.ok(!fixture.tabBar.element.classList.contains("hidden"));
      }));
  });

  describe("when alwaysShowTabBar is false in package settings", () => {
    beforeEach(() => lumine.config.set("tabs.alwaysShowTabBar", false));

    describe("when more than one tab is open", () =>
      it("shows the tab bar", () => {
        assert.equal(fixture.pane.getItems().length, 3);
        assert.ok(!fixture.tabBar.element.classList.contains("hidden"));
      }));

    describe("when only one tab is open", () =>
      it("hides the tab bar", async () => {
        assert.equal(fixture.pane.getItems().length, 3);

        await fixture.pane.destroyItem(fixture.item1);

        await fixture.pane.destroyItem(fixture.item2);

        assert.equal(fixture.pane.getItems().length, 1);
        assert.ok(fixture.tabBar.element.classList.contains("hidden"));
      }));

    describe("when there are multiple panes", () =>
      it("hides each tab bar separately", async () => {
        const item3 = new TestView("Item 3");
        const item4 = new TestView("Item 4");
        const pane2 = fixture.pane.splitRight({ items: [item3, item4] });
        const tabBar2 = fixture.createBar(pane2);

        assert.ok(!fixture.tabBar.element.classList.contains("hidden"));
        assert.ok(!tabBar2.element.classList.contains("hidden"));

        await pane2.destroyItem(item3);

        assert.equal(pane2.getItems().length, 1);

        assert.ok(!fixture.tabBar.element.classList.contains("hidden"));
        assert.ok(tabBar2.element.classList.contains("hidden"));
      }));
  });
});
