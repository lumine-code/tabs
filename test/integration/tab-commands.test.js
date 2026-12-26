const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

describe("tab command targets", () => {
  let main, pane, first, active, otherPane, other, coreMenus;

  beforeEach(async () => {
    main = (await lumine.packages.activatePackage(path.join(__dirname, "../.."))).mainModule;
    first = await lumine.workspace.open();
    pane = lumine.workspace.paneForItem(first);
    active = lumine.workspace.buildTextEditor();
    pane.addItem(active);
    pane.activateItem(active);
    other = lumine.workspace.buildTextEditor();
    otherPane = pane.splitRight({ items: [other] });
    pane.activate();
    globalThis.attachToDOM(lumine.workspace.getElement());
    coreMenus = lumine.contextMenu.loadPlatformItems();
  });

  const barFor = (targetPane) => main.tabBarViews.get(targetPane);

  afterEach(async () => {
    coreMenus.dispose();
    await lumine.workspace.discardEditorWindows();
  });

  it("detaches the clicked inactive tab without reopening its document", async () => {
    first.setText("untitled edits");
    const element = first.getElement();
    const buffer = first.getBuffer();
    lumine.commands.dispatch(barFor(pane).tabForItem(first).itemTitle, "tabs:detach-tab");
    await conditionPromise(
      () => lumine.workspace.paneForItem(first)?.getContainer() !== pane.getContainer(),
    );
    const destination = lumine.workspace.paneForItem(first).getContainer().getWindow();
    assert.equal(destination.isMain(), false);
    assert.equal(first.getElement(), element);
    assert.equal(first.getBuffer(), buffer);
    assert.equal(first.getText(), "untitled edits");
    assert.equal(first.isDestroyed(), false);
    assert.equal(pane.getActiveItem(), active);
    assert.equal(element.ownerDocument, destination.getDocument());
    assert.notEqual(main.tabBarViews.get(lumine.workspace.paneForItem(first)), undefined);
  });

  it("places detach operations on tabs and empty panes, with Detach Pane above Close Pane", () => {
    const commands = (target) =>
      lumine.contextMenu.templateForElement(target).map((item) => item.command);
    const tab = barFor(pane).tabForItem(first).element;
    const tabMenu = commands(tab);
    assert.ok(tabMenu.includes("tabs:detach-tab"));
    assert.ok(tabMenu.includes("pane:detach"));
    assert.ok(tabMenu.includes("pane:close"));
    assert.ok(tabMenu.indexOf("pane:detach") < tabMenu.indexOf("pane:close"));
    assert.equal(tabMenu.filter(Boolean).at(-1), "pane:close");
    const backgroundMenu = commands(barFor(pane).element);
    assert.ok(backgroundMenu.includes("pane:detach"));
    assert.ok(backgroundMenu.includes("pane:close"));
    assert.ok(backgroundMenu.indexOf("pane:detach") < backgroundMenu.indexOf("pane:close"));
    assert.equal(backgroundMenu.filter(Boolean).at(-1), "pane:close");
    const editorMenu = commands(first.getElement());
    assert.ok(!editorMenu.includes("tabs:detach-tab"));
    assert.ok(!editorMenu.includes("pane:detach"));
    const emptyPane = pane.splitDown({ activate: false });
    const paneMenu = commands(emptyPane.getElement().querySelector(".item-views"));
    assert.equal(paneMenu.indexOf("pane:detach") + 1, paneMenu.indexOf("pane:close"));
  });

  it("uses the dispatch target without requiring an earlier context click", () => {
    lumine.commands.dispatch(barFor(pane).tabForItem(first).itemTitle, "tabs:close-tab");
    assert.deepEqual(pane.getItems(), [active]);
    assert.equal(active.isDestroyed(), false);
  });

  it("uses the active tab from the palette after another tab was right-clicked", (t) => {
    barFor(pane)
      .tabForItem(first)
      .element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 2 }));
    const scope = main.transferScope;
    const response = {};
    t.mock.method(scope, "openInNewWindow", async () => response);
    lumine.commands.dispatch(pane.getElement(), "tabs:open-in-new-window");
    assert.deepEqual(
      scope.openInNewWindow.mock.calls.map((call) => call.arguments),
      [[pane, active]],
    );
    assert.deepEqual(pane.getItems(), [first, active]);
  });

  describe("tab reordering", () => {
    const expectOrder = (targetPane, items) => {
      const bar = barFor(targetPane);
      assert.deepEqual(targetPane.getItems(), items);
      assert.deepEqual(
        Array.from(bar.element.children),
        items.map((item) => bar.tabForItem(item).element),
      );
    };

    it("moves the active editor one place and keeps its tab selected", (t) => {
      const last = lumine.workspace.buildTextEditor();
      pane.addItem(last);
      const invalidate = t.mock.method(lumine.commands, "invalidateAvailability");
      lumine.commands.dispatch(active.getElement(), "tabs:move-tab-left");
      expectOrder(pane, [active, first, last]);
      assert.ok(invalidate.mock.callCount() > 0);
      invalidate.mock.resetCalls();
      lumine.commands.dispatch(active.getElement(), "tabs:move-tab-right");
      expectOrder(pane, [first, active, last]);
      assert.ok(invalidate.mock.callCount() > 0);
      assert.equal(pane.getActiveItem(), active);
      assert.equal(barFor(pane).getActiveTab().element.classList.contains("active"), true);
      assert.deepEqual(otherPane.getItems(), [other]);
    });

    it("reorders a clicked inactive tab without selecting it", () => {
      const target = barFor(pane).tabForItem(first).itemTitle;
      lumine.commands.dispatch(target, "tabs:move-tab-right");
      expectOrder(pane, [active, first]);
      assert.equal(pane.getActiveItem(), active);
      lumine.commands.dispatch(target, "tabs:move-tab-left");
      expectOrder(pane, [first, active]);
      assert.equal(pane.getActiveItem(), active);
      assert.equal(lumine.workspace.getActivePane(), pane);
    });

    it("uses the target pane even when a different pane is active", () => {
      const neighbor = lumine.workspace.buildTextEditor();
      otherPane.addItem(neighbor);
      otherPane.activateItem(other);
      pane.activate();
      lumine.commands.dispatch(other.getElement(), "tabs:move-tab-right");
      expectOrder(otherPane, [neighbor, other]);
      lumine.commands.dispatch(otherPane.getElement(), "tabs:move-tab-left");
      expectOrder(otherPane, [other, neighbor]);
      assert.equal(otherPane.getActiveItem(), other);
      expectOrder(pane, [first, active]);
      assert.equal(lumine.workspace.getActivePane(), pane);
    });

    it("disables moves at either edge without wrapping or changing empty panes", () => {
      const left = barFor(pane).tabForItem(first).itemTitle;
      const right = barFor(pane).tabForItem(active).itemTitle;
      assert.equal(lumine.commands.canDispatch(left, "tabs:move-tab-left"), false);
      assert.equal(lumine.commands.canDispatch(left, "tabs:move-tab-right"), true);
      assert.equal(lumine.commands.canDispatch(right, "tabs:move-tab-left"), true);
      assert.equal(lumine.commands.canDispatch(right, "tabs:move-tab-right"), false);
      lumine.commands.dispatch(left, "tabs:move-tab-left");
      lumine.commands.dispatch(right, "tabs:move-tab-right");
      expectOrder(pane, [first, active]);

      const empty = pane.splitDown({ activate: false });
      for (const targetPane of [empty, otherPane]) {
        const items = targetPane.getItems().slice();
        for (const direction of ["left", "right"]) {
          const command = `tabs:move-tab-${direction}`;
          assert.equal(lumine.commands.canDispatch(targetPane.getElement(), command), false);
          lumine.commands.dispatch(targetPane.getElement(), command);
        }
        expectOrder(targetPane, items);
      }
    });

    it("keeps core tab reordering available from the active editor", () => {
      active.getElement().focus();
      const press = (key, target) =>
        lumine.keymaps.handleKeyboardEvent(
          lumine.keymaps.constructor.buildKeydownEvent(key, {
            ctrl: true,
            shift: true,
            target,
          }),
        );
      press("pageup", document.activeElement);
      expectOrder(pane, [active, first]);
      press("pagedown", document.activeElement);
      expectOrder(pane, [first, active]);
      assert.equal(pane.getActiveItem(), active);
      assert.equal(document.activeElement.closest("lumine-text-editor"), active.getElement());
    });
  });

  it("closes only the active pane when dispatched from the workspace", async () => {
    lumine.commands.dispatch(lumine.workspace.getElement(), "tabs:close-all-tabs");
    await conditionPromise(() => pane.getItems().length === 0);
    assert.deepEqual(otherPane.getItems(), [other]);
  });

  it("has a separate command for closing every pane", async () => {
    lumine.commands.dispatch(lumine.workspace.getElement(), "tabs:close-all-tabs-in-workspace");
    await conditionPromise(() => lumine.workspace.getPaneItems().length === 0);
  });

  it("stops batch close after a refused item", async (t) => {
    const originalDestroyItem = pane.destroyItem.bind(pane);
    t.mock.method(pane, "destroyItem", (item) =>
      item === first ? Promise.resolve(false) : originalDestroyItem(item),
    );
    const closed = await barFor(pane).closeAllTabs();
    assert.equal(closed, false);
    assert.equal(pane.destroyItem.mock.callCount(), 1);
    assert.equal(pane.destroyItem.mock.calls.at(0).arguments[0], first);
    assert.deepEqual(pane.getItems(), [first, active]);
  });

  it("offers split commands from an editor as well as a tab", async () => {
    await lumine.commands.dispatch(pane.getElement(), "tabs:split-down");
    const copy = lumine.workspace
      .getCenter()
      .getPanes()
      .find((candidate) =>
        candidate.getItems().some((item) => item !== first && item !== active && item !== other),
      );
    assert.notEqual(copy, undefined);
  });

  it("copies the exact inactive tab while preserving the source pane's selected item", async () => {
    const result = await barFor(pane).splitTab("splitLeft", barFor(pane).tabForItem(first));
    assert.notEqual(result.item, first);
    assert.equal(result.item.getBuffer(), first.getBuffer());
    assert.equal(result.pane.getActiveItem(), result.item);
    assert.equal(pane.getActiveItem(), active);
    assert.equal(first.isDestroyed(), false);
  });

  it("declines a singleton copy without creating an empty split", async (t) => {
    const item = {
      element: document.createElement("div"),
      getTitle: () => "Singleton fixture",
      canCopy: () => false,
    };
    pane.addItem(item);
    const before = lumine.workspace.getCenter().getPanes().slice();
    const warning = t.mock.method(lumine.notifications, "addWarning", () => {});
    await lumine.commands.dispatch(barFor(pane).tabForItem(item).itemTitle, "tabs:split-right");
    assert.deepEqual(lumine.workspace.getCenter().getPanes(), before);
    assert.equal(warning.mock.callCount(), 0);
    assert.ok(pane.getItems().includes(item));
  });

  it("checks the clicked tab's capabilities without copying or serializing it", (t) => {
    const target = barFor(pane).tabForItem(first).itemTitle;
    const copy = t.mock.method(first, "copy");
    const text = t.mock.method(first, "getText");
    first.canCopy = () => false;
    assert.equal(lumine.commands.canDispatch(target, "tabs:split-right"), false);
    assert.equal(lumine.commands.canDispatch(active.element, "tabs:split-right"), true);
    assert.equal(lumine.commands.canDispatch(target, "tabs:open-in-new-window"), true);
    assert.equal(lumine.commands.canDispatch(target, "tabs:detach-tab"), true);
    assert.equal(copy.mock.callCount(), 0);
    assert.equal(text.mock.callCount(), 0);
  });

  it("disables tab actions in an empty pane", () => {
    const empty = pane.splitDown({ activate: false });
    for (const name of [
      "close-tab",
      "close-all-tabs",
      "split-right",
      "detach-tab",
      "open-in-new-window",
    ])
      assert.equal(lumine.commands.canDispatch(empty.element, `tabs:${name}`), false);
  });

  it("cancels a delayed copy when the clicked source closes and destroys the late result", async (t) => {
    let finish;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    t.mock.method(
      first,
      "copy",
      ((value) => () => {
        return value;
      })(pending),
    );
    const before = lumine.workspace.getCenter().getPanes().slice();
    const command = lumine.commands.dispatch(
      barFor(pane).tabForItem(first).itemTitle,
      "tabs:split-right",
    );
    await pane.destroyItem(first, true);
    await command;
    const late = lumine.workspace.buildTextEditor();
    finish(late);
    await flushMicrotasks();
    assert.equal(late.isDestroyed(), true);
    assert.deepEqual(lumine.workspace.getCenter().getPanes(), before);
  });
});
