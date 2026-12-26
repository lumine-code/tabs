const { beforeEach, afterEach } = require("node:test");
const { Emitter } = require("lumine");
const TabBarView = require("../../../lib/tab-bar-view");
const TabCommands = require("../../../lib/tab-commands");

class TestView {
  getAllowedLocations() {
    return ["center", "left", "right", "bottom"];
  }
  static deserialize({ title, longTitle, iconName }) {
    return new TestView(title, longTitle, iconName);
  }
  constructor(title, longTitle, iconName, pathURI, isPermanentDockItem) {
    this.title = title;
    this.longTitle = longTitle;
    this.iconName = iconName;
    this.pathURI = pathURI;
    this.element = document.createElement("div");
    this.element.textContent = this.title;
    if (isPermanentDockItem != null) {
      this.isPermanentDockItem = () => isPermanentDockItem;
    }
  }
  getTitle() {
    return this.title;
  }
  getLongTitle() {
    return this.longTitle;
  }
  getURI() {
    return this.pathURI;
  }
  getIconName() {
    return this.iconName;
  }
  serialize() {
    return {
      deserializer: "TestView",
      title: this.title,
      longTitle: this.longTitle,
      iconName: this.iconName,
    };
  }
  copy() {
    return new TestView(this.title, this.longTitle, this.iconName);
  }
  events = new Emitter();

  onDidChangeTitle(callback) {
    return this.events.on("title", callback);
  }

  emitTitleChanged() {
    this.events.emit("title");
  }

  onDidChangeIcon(callback) {
    return this.events.on("icon", callback);
  }

  emitIconChanged() {
    this.events.emit("icon");
  }

  getFileState() {
    return this.fileState ?? "unmodified";
  }

  onDidChangeFileState(callback) {
    return this.events.on("file-state", callback);
  }

  emitFileStateChanged(fileState) {
    this.fileState = fileState;
    this.events.emit("file-state", fileState);
  }
}

function useTabBar() {
  const bars = [];
  const fixture = {
    createBar(pane, location = "center") {
      const bar = new TabBarView(pane, location, fixture.transferScope);
      bars.push(bar);
      return bar;
    },
  };
  let deserializer, commands;
  beforeEach(async () => {
    deserializer = lumine.deserializers.add(TestView);
    fixture.item1 = new TestView("Item 1", undefined, "squirrel", "sample.js");
    fixture.item2 = new TestView("Item 2");
    fixture.editor1 = await lumine.workspace.open("sample.js");
    const pane = lumine.workspace.getActivePane();
    fixture.pane = pane;
    pane.addItem(fixture.item1, { index: 0 });
    pane.addItem(fixture.item2, { index: 2 });
    pane.activateItem(fixture.item2);
    fixture.transferScope = lumine.paneItemTransfers.createScope();
    fixture.tabBar = fixture.createBar(pane);
    commands = new TabCommands(new Map([[pane, fixture.tabBar]]));
    globalThis.attachToDOM(lumine.workspace.getElement());
  });
  afterEach(() => {
    commands?.dispose();
    for (const bar of bars.splice(0)) bar.destroy();
    fixture.transferScope?.dispose();
    deserializer?.dispose();
  });
  return fixture;
}
module.exports = { TestView, useTabBar };
