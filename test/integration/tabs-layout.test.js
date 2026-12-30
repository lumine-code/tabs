const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { triggerMouseEvent, buildDragEvents, buildDragEvent } = require("../../spec/event-helpers");
const { useTabBar } = require("./helpers/tab-bar");

describe("TabBarView", () => {
  const fixture = useTabBar();

  function isCloseTo(actual, expected, precision = 2) {
    if (actual === null || expected === null) throw new TypeError("Expected numbers");
    if (Math.abs(expected) === Infinity) return actual === expected;
    const scale = 10 ** (precision + 1);
    return Math.round(Math.abs(expected - actual) * scale) <= (10 ** -precision / 2) * scale;
  }

  describe("when tabs reach the end of the bar", () => {
    const frame = () => new Promise(requestAnimationFrame);

    async function sizeBar(width, direction = "ltr", { hidden = false } = {}) {
      const { tabBar } = fixture;
      const bar = tabBar.element;
      bar.style.cssText = "display:flex;overflow-x:auto;padding:0;border:0;margin:0;";
      if (hidden) bar.style.display = "none";
      bar.style.width = width + "px";
      bar.style.direction = direction;
      for (const tab of tabBar.getTabs()) {
        tab.element.style.cssText = "box-sizing:border-box;flex:0 0 90px;margin:0;";
      }
      globalThis.attachToDOM(bar);
      await frame();
      await frame();
      return bar;
    }

    for (const direction of ["ltr", "rtl"]) {
      it(`keeps theme widths while revealing a long ${direction} tab`, async (t) => {
        const sheet = lumine.styles.addStyleSheet(
          fs.readFileSync(path.join(__dirname, "../../styles/main.css"), "utf8") +
            "\n.tab-bar > .tab { width: 90px; }",
        );
        t.after(() => sheet.dispose());
        const { item1, item2, pane, tabBar } = fixture;
        item2.title = "long document name ".repeat(12);
        item2.emitTitleChanged();
        const bar = await sizeBar(145, direction);
        for (const tab of tabBar.getTabs()) tab.element.style.flex = "none";
        for (const item of [item1, item2, item1]) {
          pane.activateItem(item);
          const check = () => {
            for (const tab of tabBar.getTabs())
              assert.equal(tab.element.getBoundingClientRect().width, 90);
            const active = tabBar.activeTab.element.getBoundingClientRect();
            const strip = bar.getBoundingClientRect();
            assert.ok(active.left >= strip.left - 1 && active.right <= strip.right + 1);
          };
          check();
          await frame();
          check();
        }
      });

      it("uses the leading edge for a " + direction + " insertion target", async () => {
        await sizeBar(300, direction);
        const { interaction, tabs } = fixture.tabBar;
        const target = tabs[1].itemTitle;
        const { left, right } = tabs[1].element.getBoundingClientRect();
        const leading = direction === "rtl" ? right - 1 : left + 1;
        const trailing = direction === "rtl" ? left + 1 : right - 1;
        assert.equal(interaction.getDropIndex({ target, clientX: leading }), 1);
        assert.equal(interaction.getDropIndex({ target, clientX: trailing }), 2);
      });

      it(
        "reveals the active tab when a command moves it across a " + direction + " strip",
        async () => {
          const bar = await sizeBar(145, direction);
          fixture.pane.moveItem(fixture.item2, 0);
          const tab = fixture.tabBar.activeTab.element.getBoundingClientRect();
          const bounds = bar.getBoundingClientRect();
          assert.ok(tab.left >= bounds.left - 1 && tab.right <= bounds.right + 1);
        },
      );

      it(
        "reveals the restored active tab when a " + direction + " strip first mounts",
        async () => {
          const bar = await sizeBar(145, direction);
          const tab = fixture.tabBar.activeTab.element.getBoundingClientRect();
          const bounds = bar.getBoundingClientRect();
          assert.ok(tab.left >= bounds.left - 1 && tab.right <= bounds.right + 1);
        },
      );

      it("reveals the latest tab chosen while a " + direction + " strip was hidden", async () => {
        const bar = await sizeBar(145, direction);
        fixture.pane.activateItem(fixture.item1);
        bar.style.display = "none";
        await frame();
        await frame();
        fixture.pane.activateItem(fixture.editor1);
        fixture.pane.activateItem(fixture.item2);
        bar.style.display = "flex";
        await frame();
        await frame();
        const tab = fixture.tabBar.activeTab.element.getBoundingClientRect();
        const bounds = bar.getBoundingClientRect();
        assert.ok(tab.left >= bounds.left - 1 && tab.right <= bounds.right + 1);
      });

      it(`keeps the latest ${direction} selection without measuring detached tabs`, async (t) => {
        const bar = await sizeBar(145, direction);
        fixture.pane.activateItem(fixture.item1);
        bar.remove();
        const target = fixture.tabBar.tabForItem(fixture.item2).element;
        const visible = t.mock.method(target, "checkVisibility");
        const bounds = t.mock.method(target, "getBoundingClientRect");
        fixture.pane.activateItem(fixture.editor1);
        fixture.pane.activateItem(fixture.item2);
        assert.equal(fixture.tabBar.layout.updateOccupancy(), false);
        assert.equal(visible.mock.callCount(), 0);
        assert.equal(bounds.mock.callCount(), 0);

        globalThis.attachToDOM(bar);
        await frame();
        const tab = target.getBoundingClientRect();
        const strip = bar.getBoundingClientRect();
        assert.ok(tab.width > 0 && tab.left >= strip.left - 1 && tab.right <= strip.right + 1);
      });

      it(`reveals a ${direction} tab immediately when the strip starts hidden`, async (t) => {
        const { pane, tabBar, item1, item2 } = fixture;
        const field = document.createElement("input");
        globalThis.attachToDOM(field);
        t.after(() => field.remove());
        field.focus();
        const bar = await sizeBar(145, direction, { hidden: true });
        assert.equal(tabBar.layout.barWidth, 0);
        const reveal = t.mock.method(tabBar.tabForItem(item2).element, "scrollIntoView");
        pane.activateItem(item1);
        bar.style.display = "flex";
        pane.activateItem(item2);
        const check = () => {
          assert.equal(reveal.mock.callCount(), 1);
          const tab = tabBar.activeTab.element.getBoundingClientRect();
          const strip = bar.getBoundingClientRect();
          assert.ok(tab.width > 0 && tab.left >= strip.left - 1 && tab.right <= strip.right + 1);
          assert.ok(document.activeElement === field, "A reveal must leave search focus in place");
        };
        check();
        await frame();
        check();
      });

      it(
        "corrects clipping when a hidden " + direction + " strip comes back narrower",
        async () => {
          const bar = await sizeBar(300, direction);
          bar.style.display = "none";
          await frame();
          await frame();
          bar.style.width = "145px";
          bar.style.display = "flex";
          await frame();
          await frame();
          const tab = fixture.tabBar.activeTab.element.getBoundingClientRect();
          const bounds = bar.getBoundingClientRect();
          assert.ok(tab.left >= bounds.left - 1 && tab.right <= bounds.right + 1);
        },
      );

      it("reports a fully occupied " + direction + " strip at either end of overflow", async () => {
        const bar = await sizeBar(145, direction);
        for (const item of [fixture.item1, fixture.item2]) {
          fixture.pane.activateItem(item);
          assert.equal(fixture.tabBar.layout.updateOccupancy(), true);
        }
        bar.style.width = "350px";
        assert.equal(fixture.tabBar.layout.updateOccupancy(), false);
      });

      it("keeps the selected tab visible when a dock narrows a " + direction + " bar", async () => {
        const bar = await sizeBar(300, direction);
        const active = fixture.tabBar.activeTab.element;
        const visible = () => {
          const tab = active.getBoundingClientRect();
          const bounds = bar.getBoundingClientRect();
          return tab.width > 0 && tab.left >= bounds.left - 1 && tab.right <= bounds.right + 1;
        };
        assert.ok(visible());
        bar.style.width = "160px";
        await frame();
        await frame();
        assert.ok(visible());
      });
    }

    it("respects a manual scroll away from the selected tab on a resize", async () => {
      const bar = await sizeBar(150);
      bar.scrollLeft = 0;
      assert.ok(
        fixture.tabBar.activeTab.element.getBoundingClientRect().left >=
          bar.getBoundingClientRect().right,
      );
      bar.style.width = "100px";
      await frame();
      await frame();
      assert.equal(bar.scrollLeft, 0);
    });

    it("preserves a manual position across hiding an unchanged strip", async () => {
      const bar = await sizeBar(145);
      bar.scrollLeft = 0;
      bar.style.display = "none";
      await frame();
      await frame();
      bar.style.display = "flex";
      await frame();
      await frame();
      assert.equal(bar.scrollLeft, 0);
    });

    it("exposes whether the full bar is occupied", (t) => {
      const { tabBar } = fixture;
      const lastTab = tabBar.getTabs().at(-1).element;
      const barRect = { width: 300, right: 300 };
      const lastRect = { right: 240 };
      t.mock.method(tabBar.element, "getBoundingClientRect", () => barRect);
      t.mock.method(lastTab, "getBoundingClientRect", () => lastRect);
      assert.equal(tabBar.layout.updateOccupancy(), false);
      assert.equal(tabBar.element.classList.contains("is-fully-occupied"), false);
      lastRect.right = 300;
      assert.equal(tabBar.layout.updateOccupancy(), true);
      assert.equal(tabBar.element.classList.contains("is-fully-occupied"), true);
    });
  });

  it("only updates the drag marker on the previous and current target", (t) => {
    const { interaction, tabs } = fixture.tabBar;
    const untouched = t.mock.method(tabs[0].element.classList, "remove");
    const drag = (target, clientX) =>
      interaction.updateDropTarget({
        offer: { kind: "pane-item" },
        event: { target, clientX },
      });
    drag(tabs[1].itemTitle, -1);
    assert.ok(tabs[1].element.classList.contains("is-drop-target"));
    drag(tabs[2].itemTitle, 1000);
    assert.ok(!tabs[1].element.classList.contains("is-drop-target"));
    assert.ok(tabs[2].element.classList.contains("drop-target-is-after"));
    interaction.clearInsertionTarget();
    assert.ok(!tabs[2].element.classList.contains("drop-target-is-after"));
    assert.equal(untouched.mock.callCount(), 0);
  });

  describe("when an item's file state changes", () => {
    it("exposes exactly one mutually exclusive state on the item's tab", () => {
      const tab = fixture.tabBar.tabAtIndex(0);
      assert.equal(tab.item, fixture.item1);
      assert.equal(tab.element.dataset.fileState, "unmodified");

      for (const fileState of ["modified", "conflicted", "removed", "unmodified"]) {
        fixture.item1.emitFileStateChanged(fileState);
        assert.equal(tab.element.dataset.fileState, fileState);
      }
    });
  });

  describe("when the mouse is moved over the tab bar", () =>
    it("fixes the width on every tab", () => {
      globalThis.attachToDOM(fixture.tabBar.element);

      triggerMouseEvent("mouseenter", fixture.tabBar.element);

      const initialWidth1 = fixture.tabBar
        .tabAtIndex(0)
        .element.getBoundingClientRect()
        .width.toFixed(0);
      const initialWidth2 = fixture.tabBar
        .tabAtIndex(2)
        .element.getBoundingClientRect()
        .width.toFixed(0);

      // Minor OS differences cause fractional-pixel differences so ignore fractional part
      assert.equal(
        parseFloat(fixture.tabBar.tabAtIndex(0).element.style.maxWidth.replace("px", "")).toFixed(
          0,
        ),
        initialWidth1,
      );
      assert.equal(
        parseFloat(fixture.tabBar.tabAtIndex(2).element.style.maxWidth.replace("px", "")).toFixed(
          0,
        ),
        initialWidth2,
      );
    }));

  describe("when the mouse is moved away from the tab bar", () =>
    it("resets the width on every tab", () => {
      globalThis.attachToDOM(fixture.tabBar.element);

      triggerMouseEvent("mouseenter", fixture.tabBar.element);
      triggerMouseEvent("mouseleave", fixture.tabBar.element);

      assert.equal(fixture.tabBar.tabAtIndex(0).element.style.maxWidth, "");
      assert.equal(fixture.tabBar.tabAtIndex(1).element.style.maxWidth, "");
    }));

  it("keeps widths stable while closing hovered tabs and fills the bar immediately on mouseleave", async () => {
    const sheet = lumine.styles.addStyleSheet(
      fs.readFileSync(path.join(__dirname, "../../styles/main.css"), "utf8"),
      { priority: 1000 },
    );
    try {
      fixture.tabBar.element.style.width = "300px";
      globalThis.attachToDOM(fixture.tabBar.element);
      const tabs = fixture.tabBar.getTabs();
      const widths = tabs.map((tab) => tab.element.getBoundingClientRect().width);
      triggerMouseEvent("mouseenter", fixture.tabBar.element);
      for (const tab of tabs) {
        for (const animation of tab.element.getAnimations()) animation.finish();
      }

      await fixture.tabBar.closeTab(tabs[0]);

      const remaining = fixture.tabBar.getTabs();
      for (const [index, tab] of remaining.entries()) {
        assert.ok(isCloseTo(tab.element.getBoundingClientRect().width, widths[index + 1], 1));
      }

      triggerMouseEvent("mouseleave", fixture.tabBar.element);

      const occupiedWidth = remaining.reduce(
        (sum, tab) => sum + tab.element.getBoundingClientRect().width,
        0,
      );
      assert.ok(isCloseTo(occupiedWidth, fixture.tabBar.element.getBoundingClientRect().width, 1));
    } finally {
      sheet.dispose();
    }
  });

  describe("when a drag leave event moves the mouse from the tab bar", () =>
    it("resets the width on every tab", () => {
      globalThis.attachToDOM(fixture.tabBar.element);

      triggerMouseEvent("mouseenter", fixture.tabBar.element);
      triggerMouseEvent("dragleave", fixture.tabBar.element);

      assert.equal(fixture.tabBar.tabAtIndex(0).element.style.maxWidth, "");
      assert.equal(fixture.tabBar.tabAtIndex(1).element.style.maxWidth, "");
    }));

  describe("when a tab drag ends without leaving the bar", () =>
    it("resets the width on every tab", () => {
      globalThis.attachToDOM(fixture.tabBar.element);
      const dragged = fixture.tabBar.tabAtIndex(0).element;
      const [dragStartEvent] = buildDragEvents(dragged, fixture.tabBar.element);

      triggerMouseEvent("mouseenter", fixture.tabBar.element);
      dragged.dispatchEvent(dragStartEvent);
      dragged.dispatchEvent(buildDragEvent("dragend", dragged, dragStartEvent.dataTransfer));

      assert.equal(fixture.tabBar.tabAtIndex(0).element.style.maxWidth, "");
      assert.equal(fixture.tabBar.tabAtIndex(1).element.style.maxWidth, "");
    }));
});
