const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const temp = require("@lumine-code/fs-temp");
const { TestView, useTabBar } = require("./helpers/tab-bar");

describe("TabBarView", () => {
  const fixture = useTabBar();

  describe("integration with version control systems", () => {
    let repository, tab, tab1;

    const createFileTab = () => {
      const item = new TestView("[c] main_exp.dat");
      item.getPath = () => path.join(lumine.project.getPaths()[0], item.getTitle());
      fixture.pane.addItem(item);
      return fixture.tabBar.tabForItem(item);
    };

    beforeEach(async (t) => {
      const tabsPackage = await lumine.packages.loadPackage("tabs");
      tabsPackage.activateStylesheets();
      globalThis.attachToDOM(fixture.tabBar.element);
      tab = fixture.tabBar.tabForItem(fixture.editor1);
      t.mock.method(tab, "setupVcsStatus");
      t.mock.method(tab, "updateVcsStatus");

      tab1 = fixture.tabBar.tabForItem(fixture.item1);
      tab1.path = "/some/path/outside/the/repository";
      t.mock.method(tab1, "updateVcsStatus");

      const directory = lumine.project.getPaths()[0];
      const status = { initialized: true };
      const subscriptions = new Set();
      repository = {
        getWorkingDirectory: t.mock.fn(() => directory),
        isPathIgnoredCached: t.mock.fn(),
        getPathStatusSummary: t.mock.fn(),
        getStatusSnapshot: t.mock.fn(() => status),
        ensureStatusSnapshot: t.mock.fn(async () => status),
        onDidDestroy: () => ({ dispose() {} }),
        onDidChangeStatusSnapshot(callback) {
          subscriptions.add(callback);
          return { dispose: () => subscriptions.delete(callback) };
        },
        emitDidChangeStatusSnapshot(snapshot = {}) {
          for (const callback of [...subscriptions]) callback(snapshot);
        },
      };
      t.mock.method(lumine.repositories, "retain", () => ({ dispose() {} }));

      // Mock the repository registry to pretend we are working within a repository.
      t.mock.method(lumine.repositories, "getForPath", (filePath) =>
        filePath === tab1.path ? null : repository,
      );
      t.mock.method(lumine.repositories, "resolveForPath", (filePath) =>
        Promise.resolve(filePath === tab1.path ? null : repository),
      );

      // Re-resolve against the mocked registry (the tabs were constructed
      // against the real one).
      tab.setupVcsStatus();

      await conditionPromise(() => subscriptions.size > 0);
      await conditionPromise(() => tab.updateVcsStatus.mock.callCount() > 1);
    });

    afterEach(() => {
      // The outer suite resets the project before the test mocks are restored. Its
      // repository registry must see real repositories during that teardown.
      lumine.repositories.getForPath.mock.restore();
      lumine.repositories.resolveForPath.mock.restore();
    });

    describe("when working inside a VCS repository", () => {
      it("colors an ignored tab before inserting it into the tab bar", (t) => {
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        const item = new TestView("Ignored Item");
        item.getPath = () => path.join(lumine.project.getPaths()[0], "ignored.txt");
        const originalInsert = fixture.tabBar.insertTabAtIndex.bind(fixture.tabBar);
        t.mock.method(fixture.tabBar, "insertTabAtIndex", (newTab, index) => {
          assert.equal(newTab.element.isConnected, false);
          assert.ok(newTab.itemTitle.classList.contains("status-ignored"));
          return originalInsert(newTab, index);
        });

        fixture.pane.addItem(item);

        assert.notEqual(fixture.tabBar.insertTabAtIndex.mock.callCount(), 0);
        assert.equal(repository.ensureStatusSnapshot.mock.callCount(), 0);
      });

      it("keeps the title visible while discovering its repository and first snapshot", async () => {
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        const returnValue = { initialized: false };
        repository.getStatusSnapshot.mock.mockImplementation(() => returnValue);
        let resolveRepository, resolveSnapshot;
        const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);
        repository.ensureStatusSnapshot.mock.mockImplementation(
          ((value) => () => {
            return value;
          })(new Promise((resolve) => (resolveSnapshot = resolve))),
        );
        const newTab = createFileTab();
        const setup = newTab.setupVcsStatus();
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        assert.ok(newTab.itemTitle.offsetWidth > 0);

        resolveRepository(repository);
        await flushMicrotasks();
        assert.notEqual(repository.ensureStatusSnapshot.mock.callCount(), 0);
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");

        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        repository.getStatusSnapshot.mock.mockImplementation(
          ((value) => () => {
            return value;
          })({ initialized: true }),
        );
        resolveSnapshot();
        await setup;

        assert.ok(newTab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
      });

      it("shows a non-Git title immediately while discovery is still pending", async () => {
        const filePath = path.join(temp.mkdirSync("tabs-outside-git-"), "[c] main_exp.dat");
        fs.writeFileSync(filePath, "sample text");
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        let resolveRepository;
        const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);

        const editor = await lumine.workspace.open(filePath);
        const newTab = fixture.tabBar.tabForItem(editor);
        const setup = newTab.setupVcsStatus();

        assert.equal(newTab.itemTitle.textContent, "[c] main_exp.dat");
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        await new Promise(requestAnimationFrame);
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");

        resolveRepository(null);
        await setup;
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        assert.ok(!newTab.itemTitle.classList.contains("status-ignored"));
      });

      it("keeps an ordinary title when discovery finds no repository", async () => {
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        lumine.repositories.resolveForPath.mock.mockImplementation(async () => null);

        const newTab = createFileTab();
        await newTab.setupVcsStatus();

        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        assert.ok(!newTab.itemTitle.classList.contains("status-ignored"));
      });

      it("keeps a non-Git title visible through repeated registry discoveries", async () => {
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        lumine.repositories.resolveForPath.mock.mockImplementation(async () => null);
        const newTab = createFileTab();
        await newTab.setupVcsStatus();

        for (let i = 0; i < 3; i++) {
          let resolveRepository;
          const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
          lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);
          lumine.repositories.emitter.emit("did-change", {});

          assert.equal(newTab.itemTitle.textContent, "[c] main_exp.dat");
          assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
          resolveRepository(null);
          await flushMicrotasks();
          assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        }
      });

      it("keeps the last Git color while resolving the same path again", async () => {
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        tab.updateVcsStatus(repository);
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        let resolveRepository;
        const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);

        const setup = tab.setupVcsStatus();

        assert.ok(tab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(tab.itemTitle).visibility, "visible");
        resolveRepository(null);
        await setup;
        assert.ok(!tab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(tab.itemTitle).visibility, "visible");
      });

      it("keeps an unsaved title visible when its first path is resolved", async () => {
        assert.equal(getComputedStyle(tab1.itemTitle).visibility, "visible");
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        let resolveRepository;
        const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);

        const setup = tab1.setupVcsStatus();

        assert.equal(getComputedStyle(tab1.itemTitle).visibility, "visible");
        resolveRepository(null);
        await setup;
        assert.equal(getComputedStyle(tab1.itemTitle).visibility, "visible");
      });

      it("does not apply a Git color from an obsolete startup lookup", async () => {
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        let resolveFirst, resolveCurrent;
        const pendingResult = new Promise((resolve) => (resolveFirst = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);
        const newTab = createFileTab();
        lumine.repositories.resolveForPath.mock.mockImplementation(
          ((value) => () => {
            return value;
          })(new Promise((resolve) => (resolveCurrent = resolve))),
        );
        const setup = newTab.setupVcsStatus();

        resolveFirst(repository);
        await flushMicrotasks();
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        assert.ok(!newTab.itemTitle.classList.contains("status-ignored"));
        assert.equal(newTab.repoSubscriptions, undefined);
        resolveCurrent(null);
        await setup;
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
      });

      it("keeps the title visible if the first snapshot fails", async (t) => {
        const returnValue = { initialized: false };
        repository.getStatusSnapshot.mock.mockImplementation(() => returnValue);
        const error = new Error("Git unavailable");
        repository.ensureStatusSnapshot.mock.mockImplementation(
          ((value) => () => {
            return Promise.reject(value);
          })(error),
        );
        t.mock.method(console, "error", () => {});

        const newTab = createFileTab();
        await newTab.setupVcsStatus();

        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        globalThis.assertCalledWith(console.error, "Unable to load tab Git status", error);

        repository.getStatusSnapshot.mock.mockImplementation(
          ((value) => () => {
            return value;
          })({ initialized: true }),
        );
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        repository.emitDidChangeStatusSnapshot();
        await conditionPromise(() => newTab.itemTitle.classList.contains("status-ignored"));

        repository.getStatusSnapshot.mock.mockImplementation(
          ((value) => () => {
            return value;
          })({ initialized: false }),
        );
        const retry = newTab.setupVcsStatus();
        assert.ok(newTab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(newTab.itemTitle).visibility, "visible");
        await retry;
        assert.ok(newTab.itemTitle.classList.contains("status-ignored"));
      });

      it("discards an old snapshot when the item's path changes", async () => {
        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        tab.updateVcsStatus(repository);
        const returnValue = { initialized: false };
        repository.getStatusSnapshot.mock.mockImplementation(() => returnValue);
        let resolveSnapshot;
        const pendingResult = new Promise((resolve) => (resolveSnapshot = resolve));
        repository.ensureStatusSnapshot.mock.mockImplementation(() => pendingResult);
        const oldSetup = tab.setupVcsStatus();
        await flushMicrotasks();
        tab.path = tab1.path;
        const setup = tab.setupVcsStatus();
        assert.ok(!tab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(tab.itemTitle).visibility, "visible");
        await setup;

        repository.isPathIgnoredCached.mock.mockImplementation(() => true);
        resolveSnapshot();
        await oldSetup;

        assert.ok(!tab.itemTitle.classList.contains("status-ignored"));
        assert.equal(getComputedStyle(tab.itemTitle).visibility, "visible");
        assert.equal(tab.repoSubscriptions, null);
      });

      it("discards repository discovery after the tab is destroyed", async () => {
        lumine.repositories.getForPath.mock.mockImplementation(() => null);
        let resolveRepository;
        const pendingResult = new Promise((resolve) => (resolveRepository = resolve));
        lumine.repositories.resolveForPath.mock.mockImplementation(() => pendingResult);
        const setup = tab.setupVcsStatus();
        tab.destroy();

        resolveRepository(repository);
        await setup;

        assert.equal(repository.ensureStatusSnapshot.mock.callCount(), 0);
        assert.equal(tab.repoSubscriptions, null);
      });

      for (const [label, state, source] of [
        ["new", "added", "cache"],
        ["modified", "modified", "cache"],
        ["conflicted", "conflicted", "snapshot"],
        ["ignored", "ignored"],
      ]) {
        it("adds custom style for " + label + " items", () => {
          if (state === "ignored") {
            repository.isPathIgnoredCached.mock.mockImplementation(() => true);
          } else {
            const status = {
              source,
              conflicted: false,
              modified: false,
              added: false,
              [state]: true,
            };
            repository.getPathStatusSummary.mock.mockImplementation(() => status);
          }
          tab.updateVcsStatus(repository);
          const title = fixture.tabBar.element.querySelectorAll(".tab")[1].querySelector(".title");
          assert.ok(title.classList.contains("status-" + state));
        });
      }

      it("does not add any styles for items not in the repository", () => {
        const title = fixture.tabBar.element.querySelectorAll(".tab")[0].querySelector(".title");
        for (const state of ["added", "modified", "ignored"]) {
          assert.equal(title.classList.contains("status-" + state), false);
        }
      });
    });

    describe("when changes in item statuses are notified", () => {
      it("updates status for items in the repository without synchronous fan-out", async () => {
        tab.updateVcsStatus.mock.resetCalls();
        repository.emitDidChangeStatusSnapshot();
        assert.equal(tab.updateVcsStatus.mock.callCount(), 0);
        await conditionPromise(() => tab.updateVcsStatus.mock.callCount() > 0);
        assert.equal(tab.updateVcsStatus.mock.callCount(), 1);
      });

      it("updates the status of an item if it has changed", async () => {
        assert.ok(
          !fixture.tabBar.element
            .querySelectorAll(".tab")[1]
            .querySelector(".title")
            .classList.contains("status-modified"),
        );
        const returnValue = {
          source: "cache",
          conflicted: false,
          modified: true,
          added: false,
        };
        repository.getPathStatusSummary.mock.mockImplementation(() => returnValue);
        const updateCount = tab.updateVcsStatus.mock.callCount();
        repository.emitDidChangeStatusSnapshot();
        await conditionPromise(() => tab.updateVcsStatus.mock.callCount() > updateCount);
        assert.ok(
          fixture.tabBar.element
            .querySelectorAll(".tab")[1]
            .querySelector(".title")
            .classList.contains("status-modified"),
        );
      });

      it("does not update status for items not in the repository", () => {
        tab1.updateVcsStatus.mock.resetCalls();
        repository.emitDidChangeStatusSnapshot();
        assert.equal(tab1.updateVcsStatus.mock.callCount(), 0);
      });
    });

    describe("when an item is saved", () => {
      it("does not update VCS subscription if the item's path remains the same", () => {
        tab.setupVcsStatus.mock.resetCalls();
        tab.item.buffer.emitter.emit("did-save", { path: tab.path });
        assert.equal(tab.setupVcsStatus.mock.callCount(), 0);
      });

      it("updates VCS subscription if the item's path has changed", () => {
        tab.setupVcsStatus.mock.resetCalls();
        tab.item.buffer.emitter.emit("did-save", { path: "/some/other/path" });
        assert.equal(tab.setupVcsStatus.mock.callCount(), 1);
      });
    });

    if (lumine.workspace.getLeftDock != null) {
      describe("a pane in the dock", () => {
        beforeEach(async () => {
          await lumine.packages.activatePackage("tabs");
        });
        afterEach(() => lumine.packages.deactivatePackage("tabs"));
        it("gets decorated with tabs", () => {
          const dock = lumine.workspace.getLeftDock();
          const dockElement = dock.getElement();
          const item = new TestView("Dock Item 1");
          assert.equal(dockElement.querySelectorAll(".tab").length, 0);
          const pane = dock.getActivePane();
          pane.activateItem(item);
          assert.equal(dockElement.querySelectorAll(".tab").length, 1);
          pane.destroyItem(item);
          assert.equal(dockElement.querySelectorAll(".tab").length, 0);
        });
      });
    }
  });
});
