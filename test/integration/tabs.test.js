const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");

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

      await lumine.packages.deactivatePackage("tabs");

      assert.equal(centerElement.querySelectorAll(".pane").length, 2);
      assert.equal(centerElement.querySelectorAll(".pane > .tab-bar").length, 0);

      pane.splitRight();
      assert.equal(centerElement.querySelectorAll(".pane").length, 3);
      assert.equal(centerElement.querySelectorAll(".pane > .tab-bar").length, 0);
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
