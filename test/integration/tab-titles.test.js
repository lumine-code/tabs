const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { Emitter } = require("lumine");

const packageRoot = path.join(__dirname, "../..");

describe("tab title groups", () => {
  let pane, bar, items;

  const addItem = (title, parent) => {
    const emitter = new Emitter();
    const item = {
      canCopy: () => false,
      element: document.createElement("div"),
      title,
      getTitle() {
        return this.title;
      },
      getLongTitle() {
        return `${parent}/${this.title}`;
      },
      onDidChangeTitle: (callback) => emitter.on("title", callback),
      rename(newTitle) {
        this.title = newTitle;
        emitter.emit("title", newTitle);
      },
      destroy: () => emitter.dispose(),
    };
    items.push(item);
    pane.addItem(item);
    return item;
  };

  const titleFor = (item) => bar.tabForItem(item).itemTitle.textContent;

  beforeEach(async () => {
    const main = (await lumine.packages.activatePackage(packageRoot)).mainModule;
    pane = lumine.workspace.getActivePane();
    bar = [...main.tabBarViews.values()].find((view) => view.pane === pane);
    items = [];
  });

  afterEach(async () => {
    for (const item of items) {
      if (pane.getItems().includes(item)) await pane.destroyItem(item);
    }
  });

  it("restores the short title when a rename dissolves a collision", () => {
    const first = addItem("same.txt", "a");
    const second = addItem("same.txt", "b");
    assert.equal(titleFor(first), "a/same.txt");
    assert.equal(titleFor(second), "b/same.txt");

    second.rename("renamed.txt");

    assert.equal(titleFor(first), "same.txt");
    assert.equal(titleFor(second), "renamed.txt");
  });

  it("updates both groups when a rename changes which title collides", () => {
    const first = addItem("same.txt", "a");
    const renamed = addItem("same.txt", "b");
    const destination = addItem("other.txt", "c");

    renamed.rename("other.txt");

    assert.equal(titleFor(first), "same.txt");
    assert.equal(titleFor(renamed), "b/other.txt");
    assert.equal(titleFor(destination), "c/other.txt");
  });

  it("resolves each duplicate once when restoring a pane and never moves existing tabs", async (t) => {
    const same = Array.from({ length: 64 }, (_, i) => addItem("index.js", "dir-" + i));
    const unique = addItem("notes.txt", "other");
    const order = pane.getItems();
    await lumine.packages.deactivatePackage("tabs");
    const atEnd = lumine.config.get("tabs.addNewTabsAtEnd");
    t.after(() => lumine.config.set("tabs.addNewTabsAtEnd", atEnd));
    lumine.config.set("tabs.addNewTabsAtEnd", true);
    const reads = same.map((item) => t.mock.method(item, "getLongTitle"));
    const unrelated = t.mock.method(unique, "getLongTitle");
    const move = t.mock.method(pane, "moveItem");
    const main = (await lumine.packages.activatePackage(packageRoot)).mainModule;
    bar = main.tabBarViews.get(pane);

    assert.equal(move.mock.callCount(), 0);
    assert.deepEqual(pane.getItems(), order);
    assert.deepEqual(
      bar.tabs.map((tab) => tab.item),
      order,
    );
    assert.equal(unrelated.mock.callCount(), 0);
    for (const [i, item] of same.entries()) {
      assert.equal(reads[i].mock.callCount(), 1);
      assert.equal(titleFor(item), "dir-" + i + "/index.js");
    }
    same[0].rename("other.txt");
    assert.equal(titleFor(same[0]), "other.txt");
    assert.equal(titleFor(unique), "notes.txt");
  });

  it("leaves unrelated labels alone while opening, renaming, reordering and closing tabs", async (t) => {
    const first = addItem("same.txt", "a");
    const untouched = addItem("untouched.txt", "b");
    const read = t.mock.method(untouched, "getTitle");
    const write = t.mock.method(bar.tabForItem(untouched), "updateTitle");
    const others = Array.from({ length: 40 }, (_, i) => addItem("file-" + i, "other"));
    const moved = others.at(-1);
    moved.rename("same.txt");
    pane.moveItem(moved, 0);
    assert.equal(titleFor(first), "a/same.txt");
    assert.equal(titleFor(moved), "other/same.txt");
    await pane.destroyItem(moved);
    assert.equal(titleFor(first), "same.txt");
    assert.equal(read.mock.callCount(), 0);
    assert.equal(write.mock.callCount(), 0);
  });
});
