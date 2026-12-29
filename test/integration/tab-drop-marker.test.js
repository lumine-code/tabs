const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("tab insertion marker", () => {
  let main;

  beforeEach(async () => {
    const workspace = lumine.workspace.getElement();
    workspace.style.cssText = "width:900px;height:500px";
    globalThis.attachToDOM(workspace);
    main = (await lumine.packages.activatePackage(path.resolve(__dirname, "../.."))).mainModule;
    lumine.config.set("tabs.dockTabsMode", "icons");
  });

  afterEach(async () => {
    await lumine.workspace.discardEditorWindows();
  });

  function populate(pane, direction) {
    const document = pane.getElement().ownerDocument;
    for (let index = 0; index < 8; index++) {
      pane.addItem(
        {
          element: document.createElement("section"),
          canCopy: () => false,
          getAllowedLocations: () => ["center", "right"],
          getTitle: () => `Panel ${index}`,
        },
        { index },
      );
    }
    const bar = main.tabBarViews.get(pane);
    bar.element.style.cssText =
      "position:fixed;left:40px;top:50px;width:153px;height:32px;display:flex;" +
      "overflow:auto hidden;padding:0;border:0;margin:0;--ui-tab-height:32px";
    bar.element.style.direction = direction;
    if (!bar.iconsOnly) {
      for (const tab of bar.tabs)
        tab.element.style.cssText = "flex:0 0 90px;box-sizing:border-box;margin:0";
    }
    return bar;
  }

  function move(bar, index, after = false) {
    const target = bar.tabs[index];
    const rtl = bar.element.style.direction === "rtl";
    const { left, right } = target.element.getBoundingClientRect();
    bar.interaction.updateDropTarget({
      offer: { kind: "pane-item" },
      event: { target: target.itemTitle, clientX: after === rtl ? left + 1 : right - 1 },
    });
  }

  function checkPosition(bar, index, after = false) {
    const target = bar.tabs[index].element.getBoundingClientRect();
    const marker = bar.interaction.placeholder.getBoundingClientRect();
    const rtl = bar.element.style.direction === "rtl";
    const edge = after === rtl ? target.left : target.right;
    assert.ok(target.width > 0 && marker.height > 0);
    assert.ok(Math.abs(marker.left - edge) <= 0.5, `${marker.left} should meet ${edge}`);
    assert.equal(bar.interaction.dropIndex, index + Number(after));
  }

  for (const direction of ["ltr", "rtl"]) {
    it(`tracks the ${direction} edge across scrolling and resizing in dock and detached panels`, async () => {
      const dock = lumine.workspace.getRightDock();
      const mainBar = populate(dock.getActivePane(), direction);
      dock.show();
      const extra = await lumine.workspace.openEditorWindow({ show: false });
      const extraBar = populate(extra.getEditorContainer().getActivePane(), direction);
      assert.equal(mainBar.iconsOnly, true);
      assert.equal(extraBar.element.ownerDocument, extra.getDocument());
      await waitForFrames(
        () => mainBar.element.scrollWidth > 153 && extraBar.element.scrollWidth > 153,
      );

      for (const bar of [mainBar, extraBar]) {
        const strip = bar.element;
        const sign = direction === "rtl" ? -1 : 1;
        assert.ok(!strip.hasAttribute("data-show-drop-marker"));
        move(bar, 0);
        checkPosition(bar, 0);
        assert.ok(strip.hasAttribute("data-show-drop-marker"));
        const marker = bar.interaction.placeholder;
        const observer = new strip.ownerDocument.defaultView.MutationObserver(() => {});
        observer.observe(strip, { childList: true });
        try {
          move(bar, 2);
          checkPosition(bar, 2);
          strip.scrollLeft = 45 * sign;
          checkPosition(bar, 2);
          const previous = marker.getBoundingClientRect().left;
          if (bar.iconsOnly) strip.style.setProperty("--ui-tab-height", "42px");
          else bar.tabs[0].element.style.flexBasis = "120px";
          checkPosition(bar, 2);
          assert.ok(Math.abs(marker.getBoundingClientRect().left - previous) > 5);
          const extent = strip.scrollWidth;
          strip.scrollLeft = extent * sign;
          move(bar, 7, true);
          checkPosition(bar, 7, true);
          assert.equal(strip.scrollWidth, extent);
          assert.equal(bar.interaction.placeholder, marker);
          assert.equal(observer.takeRecords().length, 0);
        } finally {
          observer.disconnect();
          bar.interaction.clearInsertionTarget();
        }
        assert.equal(marker.isConnected, false);
        assert.ok(!strip.hasAttribute("data-show-drop-marker"));
        assert.equal(strip.querySelector(".is-drop-target, .drop-target-is-after"), null);
      }
    });
  }
});
