const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const temp = require("@lumine-code/fs-temp");
const { triggerMouseEvent } = require("../../spec/event-helpers");
const { useTabBar } = require("./helpers/tab-bar");

describe("TabBarView", () => {
  const fixture = useTabBar();

  const isPending = (item) => item.isPending?.() ?? fixture.pane.getPendingItem() === item;

  describe("when tab's pane item is pending", () => {
    beforeEach(() => fixture.pane.destroyItems());

    describe("when double-clicking a tab", () => {
      it("toggles a permanent tab to pending and back", async () => {
        const editor = await lumine.workspace.open("sample.txt");
        const tab = fixture.tabBar.tabForItem(editor);

        triggerMouseEvent("dblclick", tab.itemTitle);
        assert.equal(fixture.pane.getPendingItem(), editor);
        assert.ok(tab.element.classList.contains("pending-tab"));
        assert.ok(tab.itemTitle.classList.contains("temp"));

        triggerMouseEvent("dblclick", tab.itemTitle);
        assert.equal(fixture.pane.getPendingItem(), null);
        assert.ok(!tab.element.classList.contains("pending-tab"));
        assert.ok(!tab.itemTitle.classList.contains("temp"));
      });

      it("makes the clicked tab pending and keeps the previous preview open", async () => {
        const editor = await lumine.workspace.open("sample.txt");
        const previous = await lumine.workspace.open("sample2.txt", { pending: true });

        triggerMouseEvent("dblclick", fixture.tabBar.tabForItem(editor).element);

        assert.equal(fixture.pane.getActiveItem(), editor);
        assert.equal(fixture.pane.getPendingItem(), editor);
        assert.equal(previous.isDestroyed(), false);
        assert.ok(!fixture.tabBar.tabForItem(previous).element.classList.contains("pending-tab"));
        assert.ok(!fixture.tabBar.tabForItem(previous).itemTitle.classList.contains("temp"));
      });

      it("replaces a tab made pending when the next preview is opened", async () => {
        const editor = await lumine.workspace.open("sample.txt");
        triggerMouseEvent("dblclick", fixture.tabBar.tabForItem(editor).element);

        const next = await lumine.workspace.open("sample2.txt", { pending: true });

        assert.equal(editor.isDestroyed(), true);
        assert.equal(fixture.tabBar.tabForItem(editor), undefined);
        assert.equal(fixture.pane.getPendingItem(), next);
      });

      it("clears pending on edits even after the item has terminated pending before", async () => {
        const editor = await lumine.workspace.open("sample.txt", { pending: true });
        const tab = fixture.tabBar.tabForItem(editor);
        editor.terminatePendingState();
        triggerMouseEvent("dblclick", tab.element);
        assert.equal(fixture.pane.getPendingItem(), editor);

        editor.insertText("x");

        assert.equal(fixture.pane.getPendingItem(), null);
        assert.ok(!tab.element.classList.contains("pending-tab"));
        assert.ok(!tab.itemTitle.classList.contains("temp"));
      });

      it("ignores the close icon and context or non-primary double clicks", async () => {
        const editor = await lumine.workspace.open("sample.txt");
        const tab = fixture.tabBar.tabForItem(editor);

        triggerMouseEvent("dblclick", tab.element.querySelector(".close-icon"));
        if (process.platform === "darwin")
          triggerMouseEvent("dblclick", tab.element, { button: 0, ctrlKey: true });
        triggerMouseEvent("dblclick", tab.element, { button: 1 });
        triggerMouseEvent("dblclick", tab.element, { button: 2 });

        assert.equal(fixture.pane.getPendingItem(), null);
        assert.equal(editor.isDestroyed(), false);
      });
    });

    describe("when opening a new tab", () =>
      it("adds tab with class 'temp'", async () => {
        const editor1 = await lumine.workspace.open("sample.txt", { pending: true });

        fixture.pane.activateItem(editor1);
        assert.equal(fixture.tabBar.element.querySelectorAll(".tab .temp").length, 1);
        assert.ok(
          fixture.tabBar.element
            .querySelectorAll(".tab")[0]
            .querySelector(".title")
            .classList.contains("temp"),
        );
      }));

    describe("when pane:toggle-pending-item is triggered on the pane", () =>
      it("toggles the active tab's pending state", async () => {
        const editor1 = await lumine.workspace.open("sample.txt", { pending: true });

        fixture.pane.activateItem(editor1);
        assert.equal(isPending(editor1), true);
        lumine.commands.dispatch(
          lumine.workspace.getActivePane().getElement(),
          "pane:toggle-pending-item",
        );
        assert.equal(isPending(editor1), false);
        assert.ok(!fixture.tabBar.tabForItem(editor1).element.classList.contains("pending-tab"));

        lumine.commands.dispatch(fixture.pane.getElement(), "pane:toggle-pending-item");
        assert.equal(isPending(editor1), true);
        assert.ok(fixture.tabBar.tabForItem(editor1).element.classList.contains("pending-tab"));
      }));

    describe("when there is a temp tab already", () => {
      it("it will replace an existing temporary tab", async () => {
        const editor1 = await lumine.workspace.open("sample.txt", { pending: true });
        const editor2 = await lumine.workspace.open("sample2.txt", { pending: true });

        assert.equal(editor1.isDestroyed(), true);
        assert.equal(fixture.tabBar.tabForItem(editor1), undefined);
        assert.ok(
          fixture.tabBar
            .tabForItem(editor2)
            .element.querySelector(".title")
            .classList.contains("temp"),
        );
      });

      it("makes the tab permanent when double-clicking the tab", async () => {
        const editor2 = await lumine.workspace.open("sample.txt", { pending: true });

        fixture.pane.activateItem(editor2);
        assert.ok(
          fixture.tabBar
            .tabForItem(editor2)
            .element.querySelector(".title")
            .classList.contains("temp"),
        );
        triggerMouseEvent("dblclick", fixture.tabBar.tabForItem(editor2).element, { button: 0 });
        assert.ok(
          !fixture.tabBar
            .tabForItem(editor2)
            .element.querySelector(".title")
            .classList.contains("temp"),
        );
      });
    });

    describe("when editing a file in pending state", () =>
      it("makes the item and tab permanent", async () => {
        const editor1 = await lumine.workspace.open("sample.txt", { pending: true });
        fixture.pane.activateItem(editor1);
        editor1.insertText("x");
        await conditionPromise(
          () =>
            !fixture.tabBar
              .tabForItem(editor1)
              .element.querySelector(".title")
              .classList.contains("temp"),
          "permanent tab",
        );

        assert.ok(
          !fixture.tabBar
            .tabForItem(editor1)
            .element.querySelector(".title")
            .classList.contains("temp"),
        );
      }));

    describe("when saving a file", () =>
      it("makes the tab permanent", async () => {
        const editor1 = await lumine.workspace.open(
          path.join(temp.mkdirSync("tabs-"), "sample.txt"),
          { pending: true },
        );
        fixture.pane.activateItem(editor1);
        await editor1.save();

        assert.ok(
          !fixture.tabBar
            .tabForItem(editor1)
            .element.querySelector(".title")
            .classList.contains("temp"),
        );
      }));

    describe("when splitting a pending tab", () => {
      let editor1;
      beforeEach(async () => {
        editor1 = await lumine.workspace.open("sample.txt", { pending: true });
      });

      it("makes the tab permanent in the new pane", async () => {
        fixture.pane.activateItem(editor1);
        const pane2 = (
          await lumine.workspace.copyPaneItem(fixture.pane.getActiveItem(), {
            sourcePane: fixture.pane,
            splitDirection: "right",
          })
        ).pane;
        const tabBar2 = fixture.createBar(pane2);
        const newEditor = pane2.getActiveItem();
        assert.equal(isPending(newEditor), false);
        assert.ok(
          !tabBar2.tabForItem(newEditor).element.querySelector(".title").classList.contains("temp"),
        );
      });

      it("keeps the pending tab in the old pane", () => {
        assert.equal(isPending(editor1), true);
        assert.ok(
          fixture.tabBar
            .tabForItem(editor1)
            .element.querySelector(".title")
            .classList.contains("temp"),
        );
      });
    });

    describe("when dragging a pending tab to a different pane", () =>
      it("makes the tab permanent in the other pane", async () => {
        const editor1 = await lumine.workspace.open("sample.txt", { pending: true });

        fixture.pane.activateItem(editor1);
        const pane2 = fixture.pane.splitRight();

        const tabBar2 = fixture.createBar(pane2);
        fixture.pane.moveItemToPane(editor1, pane2, 0);
        pane2.activateItem(editor1);

        assert.ok(
          !tabBar2
            .tabForItem(pane2.getActiveItem())
            .element.querySelector(".title")
            .classList.contains("temp"),
        );
      }));
  });
});
