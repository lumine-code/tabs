const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { buildDragEvent, buildDragEvents } = require("../../spec/event-helpers.js");

describe("Tabs workspace drag-and-drop integration", () => {
  let directory, firstPath, secondPath, firstItem, secondItem, pane, paneElement, main;

  const tabForItem = (item) =>
    Array.from(paneElement.querySelectorAll(":scope > .tab-bar > .tab")).find(
      (tab) => tab.item === item,
    );

  const remoteDescriptor = (uri, modifiedText = "source draft") => ({
    kind: "pane-item",
    token: "remote-transfer-token",
    effect: "move",
    allowedLocations: ["center"],
    source: { windowId: lumine.window.getId() + 1, paneId: 1, onlyItem: true },
    items: [{ type: "pane-item", uri, fileState: "modified", modifiedText }],
  });

  const startRemoteDrop = (descriptor) => {
    const TabDropProvider = require("../../lib/tab-drop-provider");
    const provider = new TabDropProvider(main.transferScope);
    const prepared = provider.prepareDrop({ descriptor, pane });
    return provider.perform(
      { pane, index: 0, surface: "tab-bar", resolvePane: () => pane },
      prepared,
    );
  };

  const dispatchDrag = (source, target, { x = 50, y = 50, pageX = x } = {}) => {
    const [dragStart] = buildDragEvents(source, target);
    source.dispatchEvent(dragStart);
    assert.equal(lumine.workspaceDrops.inspect(dragStart.dataTransfer)?.kind, "pane-item");
    const dragOver = buildDragEvent("dragover", target, dragStart.dataTransfer, {
      clientX: x,
      clientY: y,
      pageX,
    });
    const drop = buildDragEvent("drop", target, dragStart.dataTransfer, {
      clientX: x,
      clientY: y,
      pageX,
    });
    target.dispatchEvent(dragOver);
    target.dispatchEvent(drop);
    return { dragStart, dragOver, drop };
  };

  beforeEach(async () => {
    directory = globalThis.createTempDirectory("tabs-dnd-integration-");
    firstPath = path.join(directory, "first.txt");
    secondPath = path.join(directory, "second.txt");
    firstItem = await lumine.workspace.open(firstPath);
    secondItem = await lumine.workspace.open(secondPath);
    pane = lumine.workspace.getActivePane();
    paneElement = pane.getElement();
    main = (await lumine.packages.activatePackage("tabs")).mainModule;
    globalThis.attachToDOM(lumine.workspace.getElement());
  });

  afterEach(async () => {
    await Promise.resolve(lumine.packages.deactivatePackage("tabs"));
    lumine.workspaceDrops.clearActiveClaim();
  });

  it("reorders a tab through the registered tab-bar target", async (t) => {
    const source = tabForItem(firstItem);
    const target = tabForItem(secondItem);
    const returnValue = { left: 100, width: 100 };
    t.mock.method(target, "getBoundingClientRect", () => returnValue);

    const events = dispatchDrag(source, target, { x: 190, y: 10, pageX: 190 });
    assert.equal(events.dragOver.defaultPrevented, true);
    await conditionPromise(() => pane.getItems()[1] === firstItem);

    assert.equal(events.dragOver.defaultPrevented, true);
    assert.equal(events.dragOver.dataTransfer.dropEffect, "move");
    assert.deepEqual(pane.getItems(), [secondItem, firstItem]);
    assert.equal(pane.getActiveItem(), firstItem);
  });

  it("writes the inactive editor's selections and scroll position into the transfer", async (t) => {
    const workspace = lumine.workspace.getElement();
    const style = workspace.style.cssText;
    t.after(() => {
      workspace.style.cssText = style;
    });
    workspace.style.cssText = "position:fixed;inset:0;width:720px;height:420px";
    firstItem.setSoftWrapped(false);
    firstItem.setText(("a long line ".repeat(24) + "\n").repeat(120));
    pane.activateItem(firstItem);
    firstItem.setSelectedBufferRange(
      [
        [0, 1],
        [0, 5],
      ],
      { reversed: true },
    );
    firstItem.addSelectionForBufferRange([
      [2, 3],
      [2, 3],
    ]);
    const component = firstItem.getElement().getComponent();
    await conditionPromise(
      () => component.getMaxScrollTop() > 0 && component.getMaxScrollLeft() > 0,
    );
    firstItem.setScrollTopRow(12);
    firstItem.setScrollLeftColumn(7);
    const anchor = component.captureScrollAnchor();
    assert.equal(anchor.type, "row");
    assert.ok(anchor.bufferPosition.row >= 12);
    pane.activateItem(secondItem);

    const source = tabForItem(firstItem);
    const [dragStart] = buildDragEvents(source, source);
    source.dispatchEvent(dragStart);
    const descriptor = lumine.workspaceDrops.read(dragStart.dataTransfer);

    assert.partialDeepStrictEqual(descriptor.items[0].textEditorState, {
      selections: [
        {
          range: [
            [0, 1],
            [0, 5],
          ],
          reversed: true,
        },
        {
          range: [
            [2, 3],
            [2, 3],
          ],
          reversed: false,
        },
      ],
      scrollTopRow: 12,
      scrollLeftColumn: 7,
      scrollAnchor: {
        type: "row",
        bufferPosition: anchor.bufferPosition.serialize(),
        offset: anchor.offset,
      },
    });
  });

  it("advertises only the default location when an item has no allowed-locations hook", async () => {
    const item = document.createElement("div");
    item.getTitle = () => "Implicit location";
    item.getDefaultLocation = () => "right";
    await lumine.workspace.open(item);
    const itemPane = lumine.workspace.paneForItem(item);
    const findTab = () =>
      Array.from(itemPane.getElement().querySelectorAll(":scope > .tab-bar > .tab")).find(
        (candidate) => candidate.item === item,
      );
    await conditionPromise(findTab, "the implicit-location tab to render");
    const tab = findTab();
    const [dragStart] = buildDragEvents(tab, tab);

    tab.dispatchEvent(dragStart);

    assert.deepEqual(lumine.workspaceDrops.read(dragStart.dataTransfer).allowedLocations, [
      "right",
    ]);
  });

  it("preserves an item's explicit allowed locations in the transfer", async () => {
    const item = document.createElement("div");
    item.getTitle = () => "Explicit locations";
    item.getDefaultLocation = () => "right";
    item.getAllowedLocations = () => ["right", "left"];
    await lumine.workspace.open(item);
    const itemPane = lumine.workspace.paneForItem(item);
    const findTab = () =>
      Array.from(itemPane.getElement().querySelectorAll(":scope > .tab-bar > .tab")).find(
        (candidate) => candidate.item === item,
      );
    await conditionPromise(findTab, "the explicit-locations tab to render");
    const tab = findTab();
    const [dragStart] = buildDragEvents(tab, tab);

    tab.dispatchEvent(dragStart);

    assert.deepEqual(lumine.workspaceDrops.read(dragStart.dataTransfer).allowedLocations, [
      "right",
      "left",
    ]);
  });

  it("rejects a remote move that would overwrite a dirty target editor", async (t) => {
    firstItem.setText("target draft");
    firstItem.setCursorBufferPosition([0, 5]);
    const targetState = firstItem.serializeViewState();
    const commit = t.mock.method(lumine.workspaceDrops, "commit", async () => true);

    await assert.rejects(startRemoteDrop(remoteDescriptor(firstPath)));

    assert.equal(firstItem.getText(), "target draft");
    assert.deepEqual(firstItem.serializeViewState(), targetState);
    assert.deepEqual(pane.getItems(), [firstItem, secondItem]);
    assert.equal(pane.getActiveItem(), secondItem);
    assert.equal(commit.mock.callCount(), 0);
  });

  it("discards a pending remote open when the tabs package is deactivated", async (t) => {
    let finishOpen;
    const pendingOpen = new Promise((resolve) => (finishOpen = resolve));
    const stagedItem = lumine.workspace.buildTextEditor();
    // Delay item creation while the workspace still owns transfer staging.
    const create = t.mock.method(lumine.workspace, "createItemForURI", () => pendingOpen);
    const commit = t.mock.method(lumine.workspaceDrops, "commit", async () => true);
    const outcome = startRemoteDrop(remoteDescriptor(""));
    await conditionPromise(() => create.mock.callCount() === 1);

    await lumine.packages.deactivatePackage("tabs");
    finishOpen(stagedItem);

    await assert.rejects(
      outcome,
      (error) => error instanceof Error && error.message === "The pane item transfer was cancelled",
    );
    assert.equal(stagedItem.isDestroyed(), true);
    assert.deepEqual(pane.getItems(), [firstItem, secondItem]);
    assert.equal(pane.getActiveItem(), secondItem);
    assert.equal(commit.mock.callCount(), 0);
  });

  it("retains an acknowledged remote move without focusing after package deactivation", async (t) => {
    let finishCommit;
    const pendingCommit = new Promise((resolve) => (finishCommit = resolve));
    const commit = t.mock.method(lumine.workspaceDrops, "commit", () => pendingCommit);
    const focus = t.mock.method(lumine.window, "focus", async () => {});
    const outcome = startRemoteDrop(remoteDescriptor(""));
    await conditionPromise(() => commit.mock.callCount() === 1);
    const stagedItem = pane.getItems()[0];
    assert.equal(stagedItem.getText(), "source draft");

    await lumine.packages.deactivatePackage("tabs");
    finishCommit(true);
    const result = await outcome;

    assert.equal(result.item, stagedItem);
    assert.equal(stagedItem.isDestroyed(), false);
    assert.equal(stagedItem.getText(), "source draft");
    assert.ok(pane.getItems().includes(stagedItem));
    assert.equal(pane.getActiveItem(), secondItem);
    assert.equal(focus.mock.callCount(), 0);
  });

  it("moves a tab into the split selected by the core pane target", async (t) => {
    const source = tabForItem(firstItem);
    const itemViews = paneElement.querySelector(":scope > .item-views");
    const returnValue = {
      left: 0,
      top: 0,
      width: 100,
      height: 100,
    };
    t.mock.method(itemViews, "getBoundingClientRect", () => returnValue);

    const events = dispatchDrag(source, itemViews, { x: 80, y: 50 });
    await conditionPromise(() => lumine.workspace.getCenter().getPanes().length === 2);
    const targetPane = lumine.workspace.getActivePane();

    assert.equal(events.dragOver.defaultPrevented, true);
    assert.notEqual(targetPane, pane);
    assert.deepEqual(targetPane.getItems(), [firstItem]);
    assert.deepEqual(pane.getItems(), [secondItem]);
  });

  it("leaves tab order unchanged when a tab is dropped on its current pane center", async (t) => {
    const source = tabForItem(firstItem);
    const itemViews = paneElement.querySelector(":scope > .item-views");
    const returnValue = {
      left: 0,
      top: 0,
      width: 100,
      height: 100,
    };
    t.mock.method(itemViews, "getBoundingClientRect", () => returnValue);

    dispatchDrag(source, itemViews, { x: 50, y: 50 });
    await conditionPromise(() => lumine.workspaceDrops.activeClaim == null);

    assert.deepEqual(pane.getItems(), [firstItem, secondItem]);
    assert.equal(pane.getActiveItem(), secondItem);
    assert.equal(lumine.workspace.getCenter().getPanes().length, 1);
  });

  it("opens tree-view files at the tab-bar insertion index", async (t) => {
    const target = tabForItem(secondItem);
    const returnValue = { left: 100, width: 100 };
    t.mock.method(target, "getBoundingClientRect", () => returnValue);
    const thirdPath = path.join(directory, "third.txt");
    const fourthPath = path.join(directory, "fourth.txt");
    const [, drop] = buildDragEvents(document.createElement("div"), target);
    lumine.workspaceDrops.write(drop.dataTransfer, {
      kind: "tree-entries",
      effect: "copyMove",
      allowedLocations: ["center"],
      source: { windowId: lumine.window.getId() + 1 },
      items: [
        { type: "file", path: thirdPath },
        { type: "file", path: fourthPath },
      ],
    });
    const dragOver = buildDragEvent("dragover", target, drop.dataTransfer, {
      clientX: 110,
      clientY: 10,
      pageX: 110,
    });

    target.dispatchEvent(dragOver);
    assert.notEqual(paneElement.querySelector(".tab-bar .placeholder"), null);
    target.dispatchEvent(drop);
    await conditionPromise(() => pane.getItems().length === 4);

    assert.deepEqual(
      pane.getItems().map((item) => item.getPath()),
      [firstPath, thirdPath, fourthPath, secondPath],
    );
    assert.equal(pane.getActiveItem().getPath(), fourthPath);
  });
});
