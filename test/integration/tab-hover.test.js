const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const path = require("node:path");

describe("tab hover recovery", () => {
  let main, pane, bar, first, second;

  function arrange(targetBar, top = 40) {
    Object.assign(targetBar.element.style, {
      position: "fixed",
      left: "20px",
      top: `${top}px`,
      width: "400px",
      height: "32px",
      zIndex: "100000",
      display: "flex",
    });
    for (const tab of targetBar.tabs) {
      Object.assign(tab.element.style, {
        flex: "none",
        margin: "0",
        minWidth: "0",
        maxWidth: "none",
        width: "150px",
        height: "32px",
      });
    }
  }

  function moveTo(tab, target = tab.element.ownerDocument.body) {
    const { left, top, width, height } = tab.element.getBoundingClientRect();
    const clientX = left + width / 2;
    const clientY = top + height / 2;
    const document = tab.element.ownerDocument;
    assert.equal(document.elementFromPoint(clientX, clientY)?.closest(".tab"), tab.element);
    const event = new document.defaultView.MouseEvent("mousemove", {
      bubbles: true,
      clientX,
      clientY,
    });
    target.dispatchEvent(event);
  }

  beforeEach(async (t) => {
    const workspace = lumine.workspace.getElement();
    workspace.style.width = "800px";
    workspace.style.height = "400px";
    globalThis.attachToDOM(workspace);
    if (lumine.packages.isPackageLoaded("tabs")) await lumine.packages.unloadPackage("tabs");
    main = (await lumine.packages.activatePackage(path.join(__dirname, "../.."))).mainModule;
    const firstItem = await lumine.workspace.open();
    pane = lumine.workspace.paneForItem(firstItem);
    const secondItem = lumine.workspace.buildTextEditor();
    pane.addItem(secondItem);
    bar = main.tabBarViews.get(pane);
    first = bar.tabForItem(firstItem);
    second = bar.tabForItem(secondItem);
    arrange(bar);
    // Emulate the missing native pseudo-class independently of event routing.
    t.mock.method(first.element, "matches", () => false);
    t.mock.method(second.element, "matches", () => false);
  });

  afterEach(async () => {
    await lumine.workspace.discardEditorWindows();
    if (lumine.packages.isPackageLoaded("tabs")) await lumine.packages.unloadPackage("tabs");
  });

  it("uses the real pointer position even when capture retargets movement elsewhere", (t) => {
    const focus = document.activeElement;
    const clicked = t.mock.fn();
    first.element.addEventListener("click", clicked);
    moveTo(first, document.body);
    assert.equal(first.element.classList.contains("is-hovered"), true);
    assert.equal(second.element.classList.contains("is-hovered"), false);
    assert.equal(document.activeElement, focus);
    assert.equal(clicked.mock.callCount(), 0);

    moveTo(second, first.itemTitle);
    assert.equal(first.element.classList.contains("is-hovered"), false);
    assert.equal(second.element.classList.contains("is-hovered"), true);
  });

  it("uses native hover over text without hit testing again during selection", (t) => {
    moveTo(first);
    const token = document.createElement("span");
    token.textContent = "sample";
    first.item.getElement().appendChild(token);
    t.after(() => token.remove());
    t.mock.method(token, "matches", (selector) => selector === ":hover");
    const hit = t.mock.method(document, "elementFromPoint", () => second.itemTitle);
    for (const buttons of [0, 1]) bar.hoverTracker.onMouseMove({ target: token, buttons });
    assert.equal(hit.mock.callCount(), 0);
    assert.equal(first.element.classList.contains("is-hovered"), false);
    assert.equal(second.element.classList.contains("is-hovered"), false);

    // Pointer capture can leave even a leaf target matching :hover.
    t.mock.method(token, "hasPointerCapture", () => true);
    bar.hoverTracker.onMouseMove({ target: token, buttons: 1 });
    assert.equal(hit.mock.callCount(), 1);
    assert.equal(second.element.classList.contains("is-hovered"), true);
  });

  it("avoids a second hit test on nested tokens but keeps capture and ancestor recovery", (t) => {
    moveTo(first);
    const line = document.createElement("div");
    const token = document.createElement("span");
    token.appendChild(document.createElement("span"));
    line.appendChild(token);
    first.item.getElement().appendChild(line);
    t.after(() => line.remove());
    const host = pane.getElement();
    assert.ok(host.contains(bar.element));
    for (const target of [line, token, host, bar.element]) {
      const matches = target.matches.bind(target);
      t.mock.method(target, "matches", (selector) => selector === ":hover" || matches(selector));
    }
    const hit = t.mock.method(document, "elementFromPoint", () => second.itemTitle);
    for (const target of [line, token]) {
      for (const buttons of [0, 1]) bar.hoverTracker.onMouseMove({ target, buttons });
    }
    assert.equal(hit.mock.callCount(), 0);
    assert.equal(first.element.classList.contains("is-hovered"), false);
    assert.equal(second.element.classList.contains("is-hovered"), false);

    t.mock.method(token, "hasPointerCapture", (id) => id === 1);
    for (const target of [token, host, bar.element]) {
      bar.hoverTracker.onMouseMove({ target, buttons: 1 });
      assert.equal(second.element.classList.contains("is-hovered"), true);
      bar.hoverTracker.clear();
    }
    assert.equal(hit.mock.callCount(), 3);
  });

  it("clears the fallback when native hover recovers or the pointer leaves every tab", () => {
    moveTo(first);
    first.element.matches.mock.mockImplementation(() => true);
    moveTo(first);
    assert.equal(first.element.classList.contains("is-hovered"), false);
    first.element.matches.mock.mockImplementation(() => false);
    moveTo(first);
    document.body.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: -1, clientY: -1 }),
    );
    assert.equal(first.element.classList.contains("is-hovered"), false);
  });

  it("clears on document exit, window blur and drag start without altering focus", () => {
    moveTo(first);
    document.body.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: null }));
    assert.equal(first.element.classList.contains("is-hovered"), false);
    moveTo(first);
    window.dispatchEvent(new Event("blur"));
    assert.equal(first.element.classList.contains("is-hovered"), false);
    moveTo(first);
    document.body.dispatchEvent(new Event("dragstart", { bubbles: true }));
    assert.equal(first.element.classList.contains("is-hovered"), false);
  });

  it("clears a removed tab and a completed drag before the next movement", () => {
    moveTo(first);
    pane.removeItem(first.item);
    assert.equal(first.element.classList.contains("is-hovered"), false);
    moveTo(second);
    bar.interaction.onDragEnd();
    assert.equal(second.element.classList.contains("is-hovered"), false);
  });

  it("shares one tracker between bars and removes its listeners after the last bar closes", async (t) => {
    const otherItem = lumine.workspace.buildTextEditor();
    const otherPane = pane.splitRight({ items: [otherItem] });
    const otherBar = main.tabBarViews.get(otherPane);
    arrange(otherBar, 100);
    const otherTab = otherBar.tabForItem(otherItem);
    t.mock.method(otherTab.element, "matches", () => false);
    const tracker = bar.hoverTracker;
    assert.equal(otherBar.hoverTracker, tracker);
    moveTo(first);
    moveTo(otherTab);
    assert.equal(first.element.classList.contains("is-hovered"), false);
    assert.equal(otherTab.element.classList.contains("is-hovered"), true);
    const removeDocumentListener = t.mock.method(document, "removeEventListener");
    const removeWindowListener = t.mock.method(window, "removeEventListener");
    otherPane.destroy();
    assert.equal(otherTab.element.classList.contains("is-hovered"), false);
    assert.ok(
      !removeDocumentListener.mock.calls.some((call) =>
        isDeepStrictEqual(call.arguments, ["mousemove", tracker.onMouseMove, true]),
      ),
    );
    await lumine.packages.unloadPackage("tabs");
    globalThis.assertCalledWith(removeDocumentListener, "mousemove", tracker.onMouseMove, true);
    globalThis.assertCalledWith(removeDocumentListener, "mouseout", tracker.onMouseOut, true);
    globalThis.assertCalledWith(removeDocumentListener, "dragstart", tracker.clear, true);
    globalThis.assertCalledWith(removeWindowListener, "blur", tracker.clear);
  });

  it("moves tracking to the pane's document when its window changes", async () => {
    const sourceTracker = bar.hoverTracker;
    moveTo(first);
    const extra = await lumine.workspace.detachPane(pane);
    assert.equal(first.element.classList.contains("is-hovered"), false);
    assert.notEqual(bar.hoverTracker, sourceTracker);
    assert.equal(bar.hoverTracker.document, extra.getDocument());
    arrange(bar);
    moveTo(first);
    assert.equal(first.element.classList.contains("is-hovered"), true);
    window.dispatchEvent(new Event("blur"));
    assert.equal(first.element.classList.contains("is-hovered"), true);
    extra.getDOMWindow().dispatchEvent(new (extra.getDOMWindow().Event)("blur"));
    assert.equal(first.element.classList.contains("is-hovered"), false);
    await lumine.workspace.attachWindow(extra);
    assert.equal(bar.hoverTracker.document, document);
    arrange(bar);
    moveTo(first);
    assert.equal(first.element.classList.contains("is-hovered"), true);
  });
});
