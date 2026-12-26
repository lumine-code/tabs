const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createRequire } = require("node:module");

describe("tab action runtime bootstrap", () => {
  let main;
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    if (lumine.packages.isPackageLoaded("tabs")) await lumine.packages.unloadPackage("tabs");
    main = (await lumine.packages.activatePackage("tabs")).mainModule;
  });
  afterEach(async () => {
    await lumine.packages.unloadPackage("tabs");
  });

  const loaded = () =>
    Object.values(require.cache).some(
      (entry) => entry?.filename === path.join(__dirname, "../../lib/tab-action-runtime.js"),
    );

  it("keeps pane creation, title updates and drag cleanup independent from action code", async () => {
    const editor = await lumine.workspace.open();
    const pane = lumine.workspace.paneForItem(editor);
    const bar = main.tabBarViews.get(pane);
    assert.notEqual(bar.tabForItem(editor), undefined);
    editor.setText("unsaved");
    bar.interaction.onDragEnd();
    assert.equal(loaded(), false);
    main.deactivate();
    assert.equal(loaded(), false);
  });

  it("loads actions on demand without replacing public forwarding methods", async () => {
    const editor = await lumine.workspace.open();
    const bar = main.tabBarViews.get(lumine.workspace.paneForItem(editor));
    const close = bar.closeTab;
    assert.equal(loaded(), false);
    assert.equal(await close.call(bar, bar.tabForItem(editor)), true);
    assert.equal(editor.isDestroyed(), true);
    assert.equal(loaded(), true);
    assert.equal(bar.closeTab, close);
  });

  it("uses one bootstrap module while preserving compatibility constructor identities", async () => {
    const editor = await lumine.workspace.open();
    const bar = main.tabBarViews.get(lumine.workspace.paneForItem(editor));
    for (const file of ["tab-title-manager.js", "tab-bar-layout.js", "tab-bar-interaction.js"]) {
      assert.equal(
        Object.values(require.cache).some(
          (entry) => entry?.filename === path.join(__dirname, "../../lib", file),
        ),
        false,
      );
    }
    const pack = lumine.packages.getActivePackage("tabs");
    const currentRequire = createRequire(path.join(pack.path, "package.json"));
    assert.equal(bar.titleManager.constructor, currentRequire("./lib/tab-title-manager.js"));
    assert.equal(bar.layout.constructor, currentRequire("./lib/tab-bar-layout.js"));
    assert.equal(bar.interaction.constructor, currentRequire("./lib/tab-bar-interaction.js"));
    const previous = bar.interaction.constructor;
    await lumine.packages.unloadPackage("tabs");
    const current = await lumine.packages.activatePackage("tabs");
    main = current.mainModule;
    const nextBar = main.tabBarViews.get(lumine.workspace.paneForItem(editor));
    const nextRequire = createRequire(path.join(current.path, "package.json"));
    assert.notEqual(nextBar.interaction.constructor, previous);
    assert.equal(nextBar.interaction.constructor, nextRequire("./lib/tab-bar-interaction.js"));
  });
});
