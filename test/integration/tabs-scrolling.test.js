const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { buildWheelEvent, buildWheelPlusShiftEvent } = require("../../spec/event-helpers");
const { TestView, useTabBar } = require("./helpers/tab-bar");

describe("TabBarView", () => {
  const fixture = useTabBar();

  describe("when the mouse wheel is used on the tab bar", () => {
    function wheel(options, target = fixture.tabBar.element) {
      const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...options });
      target.dispatchEvent(event);
      return event;
    }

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
        it("changes the active tab to the next tab", () => {
          assert.equal(fixture.pane.getActiveItem(), fixture.item2);
          fixture.tabBar.element.dispatchEvent(buildWheelEvent(-120));
          assert.equal(fixture.pane.getActiveItem(), fixture.item1);
        }));

      it("ignores wheel events already claimed by a tab control", () => {
        const target = fixture.tabBar.getTabs()[0].element;
        target.addEventListener("wheel", (event) => event.preventDefault(), { once: true });
        assert.ok(wheel({ deltaY: 100 }, target).defaultPrevented);
        wheel({ deltaY: 20 });
        assert.equal(fixture.pane.getActiveItemIndex(), 2);
      });

      for (const [kind, options] of [
        ["Ctrl", { ctrlKey: true, deltaY: 120 }],
        ["Meta", { metaKey: true, deltaY: -120 }],
        ["horizontal", { deltaX: 120 }],
        ["mostly horizontal", { deltaX: -180, deltaY: 120 }],
      ]) {
        it(`leaves ${kind} wheel input alone`, () => {
          assert.equal(wheel(options).defaultPrevented, false);
          assert.equal(fixture.pane.getActiveItemIndex(), 2);
        });
      }

      it("keeps the threshold for vertical line and pixel input", () => {
        wheel({ deltaMode: WheelEvent.DOM_DELTA_LINE, deltaY: -2 });
        wheel({ deltaX: 1, deltaY: -39 });
        assert.equal(fixture.pane.getActiveItemIndex(), 2);
        wheel({ deltaY: -1 });
        assert.equal(fixture.pane.getActiveItemIndex(), 1);
      });

      it("uses the current bar height for vertical page input", () => {
        const bar = fixture.tabBar.element;
        bar.style.height = "32px";
        globalThis.attachToDOM(bar);
        assert.ok(bar.clientHeight > 0);
        lumine.config.set("tabs.tabScrollingThreshold", bar.clientHeight);
        wheel({ deltaMode: WheelEvent.DOM_DELTA_PAGE, deltaY: 1 });
        assert.equal(fixture.pane.getActiveItemIndex(), 0);
      });

      it("starts over after a pause or a new window clock without cancelling passive input", () => {
        const send = (deltaY, timeStamp) => {
          const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY });
          Object.defineProperty(event, "timeStamp", { value: timeStamp });
          fixture.tabBar.element.dispatchEvent(event);
          assert.equal(event.defaultPrevented, false);
          return fixture.pane.getActiveItemIndex();
        };
        assert.equal(send(100, 20), 2);
        assert.equal(send(20, 540), 2);
        assert.equal(send(100, 555), 0);
        assert.equal(send(-100, 590), 0);
        assert.equal(send(-20, 25), 0);
        assert.equal(send(-100, 45), 2);
      });

      it("accepts a full reverse step after partial trackpad motion", () => {
        wheel({ deltaY: 9 });
        wheel({ deltaY: -120 });
        assert.equal(fixture.pane.getActiveItemIndex(), 1);
        wheel({ deltaY: -8 });
        wheel({ deltaY: 120 });
        assert.equal(fixture.pane.getActiveItemIndex(), 2);
      });

      it("does not trigger a tab change from stale input after lowering the threshold", () => {
        wheel({ deltaY: 80 });
        lumine.config.set("tabs.tabScrollingThreshold", 40);
        wheel({ deltaX: 100 });
        wheel({ deltaY: 1 });
        assert.equal(fixture.pane.getActiveItemIndex(), 2);
        wheel({ deltaY: 39 });
        assert.equal(fixture.pane.getActiveItemIndex(), 0);
      });

      it("forgets partial movement while tab scrolling is disabled", () => {
        wheel({ deltaY: 80 });
        lumine.config.set("tabs.tabScrolling", false);
        wheel({ deltaY: 120 });
        lumine.config.set("tabs.tabScrolling", true);
        wheel({ deltaY: 40 });
        assert.equal(fixture.pane.getActiveItemIndex(), 2);
      });

      for (const [action, interrupt] of [
        [
          "leaving the strip",
          () => fixture.tabBar.element.dispatchEvent(new MouseEvent("mouseleave")),
        ],
        ["panning the strip", () => wheel({ deltaX: 120 })],
        ["zooming", () => wheel({ deltaY: 120, ctrlKey: true })],
        ["choosing another tab", () => fixture.pane.activateItem(fixture.item1)],
      ]) {
        it(`starts a fresh wheel threshold after ${action}`, () => {
          wheel({ deltaY: 100 });
          interrupt();
          const current = fixture.pane.getActiveItemIndex();
          wheel({ deltaY: 20 });
          assert.equal(fixture.pane.getActiveItemIndex(), current);
          wheel({ deltaY: 100 });
          assert.equal(fixture.pane.getActiveItemIndex(), (current + 1) % 3);
        });
      }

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
