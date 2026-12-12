const path = require("path");
const { Emitter } = require("lumine");

const packageRoot = path.join(__dirname, "..");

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
    expect(titleFor(first)).toBe("a/same.txt");
    expect(titleFor(second)).toBe("b/same.txt");

    second.rename("renamed.txt");

    expect(titleFor(first)).toBe("same.txt");
    expect(titleFor(second)).toBe("renamed.txt");
  });

  it("updates both groups when a rename changes which title collides", () => {
    const first = addItem("same.txt", "a");
    const renamed = addItem("same.txt", "b");
    const destination = addItem("other.txt", "c");

    renamed.rename("other.txt");

    expect(titleFor(first)).toBe("same.txt");
    expect(titleFor(renamed)).toBe("b/other.txt");
    expect(titleFor(destination)).toBe("c/other.txt");
  });

  it("leaves unrelated labels alone while opening, renaming, reordering and closing tabs", async () => {
    const first = addItem("same.txt", "a");
    const untouched = addItem("untouched.txt", "b");
    const read = spyOn(untouched, "getTitle").and.callThrough();
    const write = spyOn(bar.tabForItem(untouched), "updateTitle").and.callThrough();
    const others = Array.from({ length: 40 }, (_, i) => addItem("file-" + i, "other"));
    const moved = others.at(-1);
    moved.rename("same.txt");
    pane.moveItem(moved, 0);
    expect(titleFor(first)).toBe("a/same.txt");
    expect(titleFor(moved)).toBe("other/same.txt");
    await pane.destroyItem(moved);
    expect(titleFor(first)).toBe("same.txt");
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
});
