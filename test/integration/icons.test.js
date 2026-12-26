const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { Disposable, Emitter, Icon } = require("lumine");

describe("tab icons", () => {
  let tab;

  beforeEach(async () => {
    await lumine.workspace.open(path.join(__dirname, "../../spec", "fixtures", "sample.js"));

    await lumine.packages.activatePackage("tabs");

    // The registry only repaints elements that are in the document, as they
    // are in a real window.
    globalThis.attachToDOM(lumine.workspace.getElement());
    tab = lumine.workspace.getElement().querySelector(".tab");
  });

  const provide = (iconFor, extra = {}) =>
    lumine.packages.serviceHub.provide("icons.provider", "1.0.0", { iconFor, ...extra });

  const tabFor = (item) => {
    const tabs = lumine.workspace.getElement().querySelectorAll(".tab");
    return Array.from(tabs).find((candidate) => candidate.item === item);
  };

  const addItem = (item) => {
    item.canCopy = () => false;
    const pane = lumine.workspace.getActivePane();
    pane.addItem(item);
    pane.activateItem(item);
    return tabFor(item);
  };

  // A tab carries the editor's own file-type icon with no icon package
  // installed, and `tabs.showIcons` decides whether it is shown.
  it("falls back to the built-in file icon", () => {
    assert.equal(tab.itemTitle.className, "title icon icon-file-text");
  });

  it("takes an icon from a provider, and gives it back", () => {
    const disposable = provide(() => Icon.classes(["foo", "bar"]));
    assert.equal(tab.itemTitle.className, "title icon foo bar");

    disposable.dispose();
    assert.equal(tab.itemTitle.className, "title icon icon-file-text");
  });

  it("hides the icon rather than dropping it when showIcons is off", () => {
    lumine.config.set("tabs.showIcons", false);
    assert.equal(tab.itemTitle.classList.contains("hide-icon"), true);
    assert.equal(tab.itemTitle.classList.contains("icon-file-text"), true);
  });

  it("accepts a class descriptor", () => {
    provide(() => Icon.classes(["foo", "bar"]));
    assert.equal(tab.itemTitle.className, "title icon foo bar");
  });

  it("repaints when a provider reports its answers changed", () => {
    let notify;
    let classes = "first";
    const disposable = provide(() => Icon.classes([classes]), {
      onDidChange(callback) {
        notify = callback;
        return new Disposable(() => (notify = null));
      },
    });
    assert.equal(tab.itemTitle.className, "title icon first");

    classes = "second";
    notify();
    assert.equal(tab.itemTitle.className, "title icon second");

    disposable.dispose();
    assert.equal(notify, null);
  });

  // No provider stylesheet, no !important, no per-extension generated rules:
  // the data URL rides on the element itself.
  it("renders an image icon", () => {
    provide(() => Icon.image("data:image/png;base64,AAAA"));
    assert.equal(tab.itemTitle.classList.contains("icon-image"), true);
    assert.equal(
      tab.itemTitle.style.getPropertyValue("--icon-image"),
      'url("data:image/png;base64,AAAA")',
    );
  });

  describe("an item that names its own icon", () => {
    let item;
    let namedTab;

    beforeEach(() => {
      item = {
        element: document.createElement("div"),
        getElement() {
          return this.element;
        },
        getTitle: () => "Named",
        getIconName: () => "tools",
      };
      namedTab = addItem(item);
    });

    it("uses the name rather than any path icon", () => {
      assert.equal(namedTab.itemTitle.classList.contains("icon-tools"), true);
    });

    // `getIconName()` is a target like any other now, so a provider can restyle
    // it — it is no longer a hard short circuit ahead of the chain.
    it("can still be overridden by a provider", () => {
      provide((target) => (target.type === "name" ? Icon.classes(["named"]) : null));
      assert.equal(namedTab.itemTitle.classList.contains("named"), true);
    });
  });

  it("follows an item's icon changes through the live registry binding", () => {
    const emitter = new Emitter();
    let iconName = "tools";
    const item = {
      element: document.createElement("div"),
      getElement() {
        return this.element;
      },
      getTitle: () => "Dynamic icon",
      getIconName: () => iconName,
      onDidChangeIcon: (callback) => emitter.on("icon", callback),
    };
    const dynamicTab = addItem(item);
    assert.equal(dynamicTab.itemTitle.classList.contains("icon-tools"), true);

    iconName = "flame";
    emitter.emit("icon");
    assert.equal(dynamicTab.itemTitle.classList.contains("icon-flame"), true);
    assert.equal(dynamicTab.itemTitle.classList.contains("icon-tools"), false);
  });

  it("follows an item's path changes without a manual icon refresh", () => {
    const emitter = new Emitter();
    let filePath = path.join(__dirname, "../../spec", "fixtures", "sample.js");
    provide((target) => {
      if (target.type !== "path") return null;
      return Icon.classes([target.path.endsWith(".js") ? "path-js" : "path-md"]);
    });
    const item = {
      element: document.createElement("div"),
      getElement() {
        return this.element;
      },
      getTitle: () => "Dynamic path",
      getPath: () => filePath,
      onDidChangePath: (callback) => emitter.on("path", callback),
    };
    const dynamicTab = addItem(item);
    assert.equal(dynamicTab.itemTitle.classList.contains("path-js"), true);

    filePath = path.join(__dirname, "../../spec", "fixtures", "sample.md");
    emitter.emit("path", filePath);
    assert.equal(dynamicTab.itemTitle.classList.contains("path-md"), true);
    assert.equal(dynamicTab.itemTitle.classList.contains("path-js"), false);
    assert.equal(dynamicTab.itemTitle.dataset.path, filePath);
  });
});
