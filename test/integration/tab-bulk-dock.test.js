const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

describe("bulk tab closing in docks", () => {
  let main, dockPane, permanent, closable, closeSubscription;

  const permanentItem = () => ({
    canCopy: () => false,
    getAllowedLocations: () => ["center", "left", "right"],
    element: document.createElement("div"),
    getTitle: () => "Permanent Dock Item",
    isPermanentDockItem: () => true,
  });

  beforeEach(async () => {
    main = (await lumine.packages.activatePackage(path.join(__dirname, "../.."))).mainModule;
    dockPane = lumine.workspace.getLeftDock().getActivePane();
    permanent = permanentItem();
    closable = lumine.workspace.buildTextEditor();
    closable.getAllowedLocations = () => ["left", "right"];
    dockPane.addItem(permanent);
    dockPane.addItem(closable);
  });

  afterEach(() => closeSubscription?.dispose());

  it("skips permanent dock tabs while closing the remaining tabs in that pane", async () => {
    assert.equal(await main.tabBarViews.get(dockPane).closeAllTabs(), true);

    assert.deepEqual(dockPane.getItems(), [permanent]);
    assert.equal(closable.isDestroyed(), true);
  });

  it("disables permanent dock closing and moves unsupported by a dock item", () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    const bar = main.tabBarViews.get(dockPane);
    const target = bar.tabForItem(permanent).itemTitle;
    assert.equal(lumine.commands.canDispatch(target, "tabs:close-tab"), false);
    assert.equal(lumine.commands.canDispatch(target, "tabs:close-all-tabs"), true);
    assert.equal(lumine.commands.canDispatch(target, "tabs:detach-tab"), false);
    assert.equal(lumine.commands.canDispatch(target, "tabs:open-in-new-window"), false);
    assert.equal(
      lumine.commands.canDispatch(bar.tabForItem(closable).itemTitle, "tabs:open-in-new-window"),
      false,
    );
  });

  it("continues through later docks when closing every tab in the workspace", async () => {
    const rightPane = lumine.workspace.getRightDock().getActivePane();
    const rightItem = lumine.workspace.buildTextEditor();
    rightItem.getAllowedLocations = () => ["right"];
    rightPane.addItem(rightItem);
    globalThis.attachToDOM(lumine.workspace.getElement());

    lumine.commands.dispatch(lumine.workspace.getElement(), "tabs:close-all-tabs-in-workspace");
    await flushMicrotasks();

    assert.deepEqual(dockPane.getItems(), [permanent]);
    assert.equal(closable.isDestroyed(), true);
    assert.equal(rightItem.isDestroyed(), true);
  });

  it("still stops after a genuine close refusal following a permanent dock tab", async () => {
    const later = lumine.workspace.buildTextEditor();
    later.getAllowedLocations = () => ["left"];
    dockPane.addItem(later, { index: dockPane.getItems().length });
    const requested = [];
    closeSubscription = lumine.workspace.onWillDestroyPaneItem(({ item, prevent }) => {
      requested.push(item);
      if (item === closable) prevent();
    });

    assert.equal(await main.tabBarViews.get(dockPane).closeAllTabs(), false);

    assert.deepEqual(dockPane.getItems(), [permanent, closable, later]);
    assert.deepEqual(requested, [closable]);
    assert.equal(later.isDestroyed(), false);
  });

  it("closes a center item even when it declares dock permanence", async () => {
    const pane = lumine.workspace.getCenter().getActivePane();
    const item = permanentItem();
    pane.addItem(item);

    assert.equal(await main.tabBarViews.get(pane).closeAllTabs(), true);

    assert.deepEqual(pane.getItems(), []);
  });
});
