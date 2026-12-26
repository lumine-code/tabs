const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const TabDropProvider = require("../../lib/tab-drop-provider");

describe("TabDropProvider", () => {
  let provider, transferScope;
  const pane = { id: 10 };
  const descriptor = {
    kind: "pane-item",
    token: "transfer-token",
    effect: "move",
    allowedLocations: ["center"],
    source: { windowId: 7, paneId: 10, onlyItem: true },
    items: [{ type: "pane-item", uri: "sample.txt" }],
  };

  beforeEach((t) => {
    transferScope = { prepareDrop: t.mock.fn(), performDrop: t.mock.fn() };
    provider = new TabDropProvider(transferScope, { windowService: { getId: () => 7 } });
  });

  it("claims pane items with their allowed locations and leaves other drops to core", () => {
    assert.deepEqual(provider.propose({ offer: descriptor, pane }), {
      effect: "move",
      allowedLocations: ["center"],
      allowSplit: false,
    });
    assert.equal(provider.propose({ offer: { kind: "tree-entries" }, pane }), null);
    assert.equal(provider.propose({ offer: null, pane }), null);
  });

  it("suppresses splitting only for the last item of this window's target pane", () => {
    for (const source of [
      { windowId: 7, paneId: 11, onlyItem: true },
      { windowId: 8, paneId: 10, onlyItem: true },
      { windowId: 7, paneId: 10, onlyItem: false },
    ]) {
      assert.equal(provider.propose({ offer: { ...descriptor, source }, pane }).allowSplit, true);
    }
  });

  it("uses core's validated transfer and split decision", () => {
    const prepared = { descriptor, allowSplit: true, sameWindow: false };
    transferScope.prepareDrop.mock.mockImplementation(
      ((value) => () => {
        return value;
      })(prepared),
    );

    assert.equal(provider.prepareDrop({ descriptor, pane }), prepared);
    assert.deepEqual(
      transferScope.prepareDrop.mock.calls.map((call) => call.arguments),
      [[descriptor, pane]],
    );

    transferScope.prepareDrop.mock.mockImplementation(() => null);
    assert.equal(provider.prepareDrop({ descriptor, pane }), null);
  });

  it("passes the target and insertion context to core and propagates its result", async () => {
    const context = { pane, index: 2, surface: "tab-bar", resolvePane: () => pane };
    const prepared = { descriptor, allowSplit: false };
    const result = { pane, item: { name: "moved" } };
    transferScope.performDrop.mock.mockImplementation(async () => result);

    assert.equal(await provider.perform(context, prepared), result);
    assert.deepEqual(
      transferScope.performDrop.mock.calls.map((call) => call.arguments),
      [[context, prepared]],
    );

    transferScope.performDrop.mock.mockImplementation(
      ((value) => () => {
        return Promise.reject(value);
      })(new Error("transfer cancelled")),
    );
    await assert.rejects(
      provider.perform(context, prepared),
      (error) => error instanceof Error && error.message === "transfer cancelled",
    );
  });
});
