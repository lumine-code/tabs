const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { Disposable } = require("lumine");

const packageRoot = path.join(__dirname, "../..");

describe("tabs package ownership", () => {
  let main, pane, tab;

  beforeEach(async () => {
    main = (await lumine.packages.activatePackage(packageRoot)).mainModule;
    const editor = await lumine.workspace.open();
    pane = lumine.workspace.paneForItem(editor);
    const bar = [...main.tabBarViews.values()].find((view) => view.pane === pane);
    tab = bar.tabForItem(editor);
  });

  it("retires the old window's occupancy frame and resize observer when the bar moves", (t) => {
    const makeWindow = () => ({
      requestAnimationFrame: t.mock.fn(() => 0),
      cancelAnimationFrame: t.mock.fn(),
      ResizeObserver: class {
        constructor(callback) {
          this.notify = () => callback([], this);
        }
        observe() {}
        disconnect() {}
      },
    });
    const first = makeWindow();
    const second = makeWindow();
    const element = { ownerDocument: { defaultView: first } };
    const Layout = main.tabBarViews.get(pane).layout.constructor;
    const layout = new Layout({ element, tabs: [] });
    const measure = t.mock.method(layout, "updateOccupancy", () => {});
    try {
      const oldObserver = layout.resizeObserver;
      oldObserver.notify();
      assert.equal(first.requestAnimationFrame.mock.callCount(), 1);
      element.ownerDocument = { defaultView: second };
      layout.bindWindow();
      assert.deepEqual(
        first.cancelAnimationFrame.mock.calls.map((call) => call.arguments),
        [[0]],
      );

      first.requestAnimationFrame.mock.calls.at(0).arguments[0](10);
      assert.equal(measure.mock.callCount(), 0);
      layout.resizeObserver.notify();
      assert.equal(second.requestAnimationFrame.mock.callCount(), 1);
      second.requestAnimationFrame.mock.calls.at(0).arguments[0](20);
      assert.equal(measure.mock.callCount(), 1);
      oldObserver.notify();
      assert.equal(second.requestAnimationFrame.mock.callCount(), 1);

      layout.scheduleOccupancyUpdate();
      layout.dispose();
      second.requestAnimationFrame.mock.calls.at(-1).arguments[0](30);
      assert.deepEqual(
        second.cancelAnimationFrame.mock.calls.map((call) => call.arguments),
        [[0]],
      );
      assert.equal(measure.mock.callCount(), 1);
    } finally {
      layout.dispose();
    }
  });

  it("releases an inactive tab's pane item target when the package is deactivated", async () => {
    const workspace = lumine.workspace;
    globalThis.attachToDOM(workspace.getElement());
    const { item, label } = tab;
    const activeEditor = await workspace.open();

    assert.equal(pane.getActiveItem(), activeEditor);
    assert.equal(workspace.getPaneItemForTarget(label), item);

    await lumine.packages.deactivatePackage("tabs");

    assert.ok(pane.getItems().includes(item));
    assert.equal(workspace.getPaneItemForTarget(label), undefined);
  });

  it("disposes tab observers and icon bindings when the package is deactivated", async (t) => {
    t.mock.method(tab, "updateTitle");
    t.mock.method(tab, "updateIconVisibility");
    t.mock.method(tab, "setupVcsStatus");
    const iconBinding = tab.iconDisposable;
    t.mock.method(iconBinding, "dispose");
    const previousShowIcons = lumine.config.get("tabs.showIcons");

    await lumine.packages.deactivatePackage("tabs");
    tab.item.buffer.setPath(path.join(__dirname, "../../spec", "fixtures", "renamed.js"));
    lumine.config.set("tabs.showIcons", !previousShowIcons);
    lumine.repositories.emitter.emit("did-change", {});

    assert.equal(iconBinding.dispose.mock.callCount(), 1);
    assert.equal(tab.updateTitle.mock.callCount(), 0);
    assert.equal(tab.updateIconVisibility.mock.callCount(), 0);
    assert.equal(tab.setupVcsStatus.mock.callCount(), 0);
    assert.ok(main.tabBarViews.size === 0);
  });

  it("releases the destroyed tab generation before activating a replacement", async (t) => {
    const oldTab = tab;
    const editor = tab.item;
    t.mock.method(oldTab, "updateFileState");

    await lumine.packages.deactivatePackage("tabs");
    main = (await lumine.packages.activatePackage(packageRoot)).mainModule;
    const bar = [...main.tabBarViews.values()].find((view) => view.pane === pane);
    tab = bar.tabForItem(editor);
    t.mock.method(tab, "updateFileState");
    editor.setText("changed");

    assert.notEqual(tab, oldTab);
    assert.equal(tab.element.dataset.fileState, "modified");
    assert.equal(tab.updateFileState.mock.callCount(), 1);
    assert.equal(oldTab.updateFileState.mock.callCount(), 0);
  });

  it("releases the shared Git status observer when the last tab is deactivated", async (t) => {
    const repositorySubscription = new Disposable(() => {});
    t.mock.method(repositorySubscription, "dispose");
    const repository = {
      getStatusSnapshot: () => ({ initialized: true }),
      getPathStatusSummary: () => null,
      isPathIgnoredCached: () => false,
      onDidChangeStatusSnapshot: () => repositorySubscription,
    };
    tab.subscribeToRepo(repository);

    await lumine.packages.deactivatePackage("tabs");

    assert.equal(repositorySubscription.dispose.mock.callCount(), 1);
  });

  it("releases the unloaded generation before loading its replacement modules", async (t) => {
    const oldTab = tab;
    const oldConstructor = tab.constructor;
    const editor = tab.item;
    t.mock.method(oldTab, "updateFileState");

    await lumine.packages.unloadPackage("tabs");
    main = (await lumine.packages.activatePackage(packageRoot)).mainModule;
    tab = main.tabBarViews.get(pane).tabForItem(editor);
    editor.setText("new generation");

    assert.equal(oldTab.destroyed, true);
    assert.notEqual(tab.constructor, oldConstructor);
    assert.equal(tab.element.dataset.fileState, "modified");
    assert.equal(oldTab.updateFileState.mock.callCount(), 0);
    assert.deepEqual(main.tabBarViews.get(pane).getTabs(), [tab]);
  });
});
