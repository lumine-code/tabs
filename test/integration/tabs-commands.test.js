const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { triggerMouseEvent, triggerClickEvent } = require("../../spec/event-helpers");
const { useTabBar } = require("./helpers/tab-bar");

describe("TabBarView", () => {
  const fixture = useTabBar();

  describe("context menu commands", () => {
    beforeEach(() => {
      const paneElement = fixture.pane.getElement();
      return paneElement.insertBefore(fixture.tabBar.element, paneElement.firstChild);
    });

    describe("when tabs:close-tab is fired", () =>
      it("closes the active tab", async () => {
        triggerClickEvent(fixture.tabBar.tabForItem(fixture.item2).element, { button: 2 });
        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:close-tab",
        );
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 2);
        assert.equal(fixture.pane.getItems().indexOf(fixture.item2), -1);
        assert.equal(fixture.tabBar.getTabs().length, 2);
        assert.doesNotMatch(fixture.tabBar.element.textContent, new RegExp("Item 2"));
      }));

    describe("when the bar's empty space was right-clicked last", () =>
      it("uses the active tab when a tab command is dispatched on empty bar space", async () => {
        triggerClickEvent(fixture.tabBar.tabForItem(fixture.item2).element, { button: 2 });
        triggerClickEvent(fixture.tabBar.element, { button: 2 });

        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:close-tab",
        );
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 2);
      }));

    describe("when tabs:close-other-tabs is fired", () =>
      it("closes all other tabs except the active tab", async () => {
        triggerClickEvent(fixture.tabBar.tabForItem(fixture.item2).element, { button: 2 });
        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:close-other-tabs",
        );
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 1);
        assert.equal(fixture.tabBar.getTabs().length, 1);
        assert.doesNotMatch(fixture.tabBar.element.textContent, new RegExp("sample.js"));
        assert.match(fixture.tabBar.element.textContent, new RegExp("Item 2"));
      }));

    describe("when tabs:close-tabs-to-right is fired", () =>
      it("closes only the tabs to the right of the active tab", async () => {
        fixture.pane.activateItem(fixture.editor1);
        triggerClickEvent(fixture.tabBar.tabForItem(fixture.editor1).element, { button: 2 });
        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:close-tabs-to-right",
        );
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 2);
        assert.equal(fixture.tabBar.getTabs().length, 2);
        assert.doesNotMatch(fixture.tabBar.element.textContent, new RegExp("Item 2"));
        assert.match(fixture.tabBar.element.textContent, new RegExp("Item 1"));
      }));

    describe("when tabs:close-tabs-to-left is fired", () =>
      it("closes only the tabs to the left of the active tab", async () => {
        fixture.pane.activateItem(fixture.editor1);
        triggerClickEvent(fixture.tabBar.tabForItem(fixture.editor1).element, { button: 2 });
        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:close-tabs-to-left",
        );
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 2);
        assert.equal(fixture.tabBar.getTabs().length, 2);
        assert.match(fixture.tabBar.element.textContent, new RegExp("Item 2"));
        assert.doesNotMatch(fixture.tabBar.element.textContent, new RegExp("Item 1"));
      }));

    describe("when tabs:close-all-tabs is fired", () =>
      it("closes all the tabs", async () => {
        assert.ok(fixture.pane.getItems().length > 0);
        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:close-all-tabs",
        );
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 0);
      }));

    describe("when tabs:close-saved-tabs is fired", () =>
      it("closes all the saved tabs", async () => {
        fixture.item1.fileState = "conflicted";
        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:close-saved-tabs",
        );
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 1);
        assert.equal(fixture.pane.getItems()[0], fixture.item1);
      }));

    describe("when tabs:split-up is fired", () =>
      it("splits the selected tab up", async () => {
        triggerClickEvent(fixture.tabBar.tabForItem(fixture.item2).element, { button: 2 });
        assert.equal(lumine.workspace.getCenter().getPanes().length, 1);

        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:split-up",
        );
        await flushMicrotasks();
        assert.equal(lumine.workspace.getCenter().getPanes().length, 2);
        assert.equal(lumine.workspace.getCenter().getPanes()[1], fixture.pane);
        assert.equal(
          lumine.workspace.getCenter().getPanes()[0].getItems()[0].getTitle(),
          fixture.item2.getTitle(),
        );
      }));

    describe("when tabs:split-down is fired", () =>
      it("splits the selected tab down", async () => {
        triggerClickEvent(fixture.tabBar.tabForItem(fixture.item2).element, { button: 2 });
        assert.equal(lumine.workspace.getCenter().getPanes().length, 1);

        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:split-down",
        );
        await flushMicrotasks();
        assert.equal(lumine.workspace.getCenter().getPanes().length, 2);
        assert.equal(lumine.workspace.getCenter().getPanes()[0], fixture.pane);
        assert.equal(
          lumine.workspace.getCenter().getPanes()[1].getItems()[0].getTitle(),
          fixture.item2.getTitle(),
        );
      }));

    describe("when tabs:split-left is fired", () =>
      it("splits the selected tab to the left", async () => {
        triggerClickEvent(fixture.tabBar.tabForItem(fixture.item2).element, { button: 2 });
        assert.equal(lumine.workspace.getCenter().getPanes().length, 1);

        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:split-left",
        );
        await flushMicrotasks();
        assert.equal(lumine.workspace.getCenter().getPanes().length, 2);
        assert.equal(lumine.workspace.getCenter().getPanes()[1], fixture.pane);
        assert.equal(
          lumine.workspace.getCenter().getPanes()[0].getItems()[0].getTitle(),
          fixture.item2.getTitle(),
        );
      }));

    describe("when tabs:split-right is fired", () =>
      it("splits the selected tab to the right", async () => {
        triggerClickEvent(fixture.tabBar.tabForItem(fixture.item2).element, { button: 2 });
        assert.equal(lumine.workspace.getCenter().getPanes().length, 1);

        lumine.commands.dispatch(
          fixture.tabBar.interaction.contextTab?.element ?? fixture.tabBar.element,
          "tabs:split-right",
        );
        await flushMicrotasks();
        assert.equal(lumine.workspace.getCenter().getPanes().length, 2);
        assert.equal(lumine.workspace.getCenter().getPanes()[0], fixture.pane);
        assert.equal(
          lumine.workspace.getCenter().getPanes()[1].getItems()[0].getTitle(),
          fixture.item2.getTitle(),
        );
      }));

    describe("when tabs:open-in-new-window is fired", () => {
      beforeEach((t) =>
        t.mock.method(
          fixture.transferScope,
          "openInNewWindow",
          ((value) => () => {
            return Promise.resolve(value);
          })({}),
        ),
      );

      it("passes the context target to the shared transfer scope without closing it first", () => {
        lumine.commands.dispatch(
          fixture.tabBar.tabForItem(fixture.item1).element,
          "tabs:open-in-new-window",
        );
        assert.deepEqual(globalThis.callArgs(fixture.transferScope.openInNewWindow), [
          [fixture.pane, fixture.item1],
        ]);
        assert.equal(fixture.pane.getItems().length, 3);
      });

      it("resets the width on every tab before transferring", () => {
        triggerMouseEvent("mouseenter", fixture.tabBar.element);
        lumine.commands.dispatch(
          fixture.tabBar.tabForItem(fixture.item1).element,
          "tabs:open-in-new-window",
        );
        assert.equal(fixture.tabBar.tabAtIndex(0).element.style.maxWidth, "");
        assert.equal(fixture.tabBar.tabAtIndex(1).element.style.maxWidth, "");
      });

      it("uses the active tab when dispatched from the palette", () => {
        fixture.item2.pathURI = "fixture://active-transferable-item";
        lumine.commands.dispatch(fixture.pane.getElement(), "tabs:open-in-new-window");
        assert.deepEqual(globalThis.callArgs(fixture.transferScope.openInNewWindow), [
          [fixture.pane, fixture.item2],
        ]);
      });
    });
  });

  describe("command palette commands", () => {
    let paneElement = null;

    beforeEach(() => (paneElement = fixture.pane.getElement()));

    describe("when tabs:close-tab is fired", () => {
      it("closes the active tab", async () => {
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 2);
        assert.equal(fixture.pane.getItems().indexOf(fixture.item2), -1);
        assert.equal(fixture.tabBar.getTabs().length, 2);
        assert.doesNotMatch(fixture.tabBar.element.textContent, new RegExp("Item 2"));
      });

      it("does nothing if no tabs are open", async () => {
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        lumine.commands.dispatch(paneElement, "tabs:close-tab");
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 0);
        assert.equal(fixture.tabBar.getTabs().length, 0);
      });
    });

    describe("when tabs:close-other-tabs is fired", () =>
      it("closes all other tabs except the active tab", async () => {
        lumine.commands.dispatch(paneElement, "tabs:close-other-tabs");
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 1);
        assert.equal(fixture.tabBar.getTabs().length, 1);
        assert.doesNotMatch(fixture.tabBar.element.textContent, new RegExp("sample.js"));
        assert.match(fixture.tabBar.element.textContent, new RegExp("Item 2"));
      }));

    describe("when tabs:close-tabs-to-right is fired", () =>
      it("closes only the tabs to the right of the active tab", async () => {
        fixture.pane.activateItem(fixture.editor1);
        lumine.commands.dispatch(paneElement, "tabs:close-tabs-to-right");
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 2);
        assert.equal(fixture.tabBar.getTabs().length, 2);
        assert.doesNotMatch(fixture.tabBar.element.textContent, new RegExp("Item 2"));
        assert.match(fixture.tabBar.element.textContent, new RegExp("Item 1"));
      }));

    describe("when tabs:close-all-tabs is fired", () =>
      it("closes all the tabs", async () => {
        assert.ok(fixture.pane.getItems().length > 0);
        lumine.commands.dispatch(paneElement, "tabs:close-all-tabs");
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 0);
      }));

    describe("when tabs:close-saved-tabs is fired", () =>
      it("closes all the saved tabs", async () => {
        fixture.item1.fileState = "removed";
        lumine.commands.dispatch(paneElement, "tabs:close-saved-tabs");
        await flushMicrotasks();
        assert.equal(fixture.pane.getItems().length, 1);
        assert.equal(fixture.pane.getItems()[0], fixture.item1);
      }));

    describe("when pane:close is fired", () =>
      it("destroys all the tabs within the pane", async (t) => {
        const pane2 = (
          await lumine.workspace.copyPaneItem(fixture.pane.getActiveItem(), {
            sourcePane: fixture.pane,
            splitDirection: "down",
          })
        ).pane;
        const tabBar2 = fixture.createBar(pane2);
        const tab2 = tabBar2.tabAtIndex(0);
        t.mock.method(tab2, "destroy", () => {});

        await Promise.resolve(pane2.close());
        assert.notEqual(tab2.destroy.mock.callCount(), 0);
      }));
  });
});
