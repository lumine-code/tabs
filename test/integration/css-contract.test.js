const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

describe("Tab persistence-marker CSS roles", () => {
  it("swaps persistence markers for the close button when pointer tracking recovers hover", () => {
    const sheet = lumine.styles.addStyleSheet(
      fs.readFileSync(path.join(__dirname, "../../styles/main.css"), "utf8"),
      { priority: 1000 },
    );
    const bar = document.createElement("ul");
    bar.className = "tab-bar";
    const tab = document.createElement("li");
    tab.className = "tab active";
    tab.style.pointerEvents = "none";
    tab.innerHTML =
      '<span class="tab-status"></span><button type="button" class="close-icon" aria-label="Close tab"></button>';
    bar.appendChild(tab);
    globalThis.attachToDOM(bar);
    try {
      assert.equal(tab.matches(":hover"), false);
      for (const state of ["modified", "conflicted", "removed"]) {
        tab.dataset.fileState = state;
        const marker = tab.querySelector(".tab-status");
        const close = tab.querySelector(".close-icon");
        assert.equal(getComputedStyle(marker).display, "flex");
        assert.equal(getComputedStyle(close).opacity, "0");
        tab.classList.add("is-hovered");
        assert.equal(getComputedStyle(marker).display, "none");
        assert.equal(getComputedStyle(close).opacity, "1");
        tab.classList.remove("is-hovered");
      }
    } finally {
      bar.remove();
      sheet.dispose();
    }
  });

  it("swaps only the focused tab's marker and restores it when focus leaves", (t) => {
    const sheet = lumine.styles.addStyleSheet(
      fs.readFileSync(path.join(__dirname, "../../styles/main.css"), "utf8"),
      { priority: 1000 },
    );
    t.after(() => sheet.dispose());
    // VS Code normally keeps the active tab's close button visible.
    const theme = lumine.styles.addStyleSheet(
      ".tab-bar { .tab, .tab.active { &.active .close-icon { opacity: 1; } } }",
      { priority: 1001 },
    );
    t.after(() => theme.dispose());
    const bar = document.createElement("ul");
    bar.className = "tab-bar";
    bar.style.pointerEvents = "none";
    bar.innerHTML = ["modified", "conflicted"]
      .map(
        (state) => `<li class="tab" data-file-state="${state}">
          <span class="tab-status"></span><button class="close-icon"></button>
        </li>`,
      )
      .join("");
    globalThis.attachToDOM(bar);
    t.after(() => bar.remove());
    const buttons = bar.querySelectorAll("button");
    const dots = bar.querySelectorAll(".tab-status");
    bar.firstElementChild.classList.add("active");
    assert.equal(getComputedStyle(buttons[0]).opacity, "0");
    for (const i of [0, 1]) {
      buttons[i].focus();
      assert.ok(document.activeElement === buttons[i], "close button should accept keyboard focus");
      assert.equal(getComputedStyle(dots[i]).display, "none");
      assert.equal(getComputedStyle(buttons[i]).opacity, "1");
      assert.equal(getComputedStyle(dots[1 - i]).display, "flex");
      assert.equal(getComputedStyle(buttons[1 - i]).opacity, "0");
    }
    buttons[1].blur();
    assert.equal(getComputedStyle(dots[1]).display, "flex");
  });

  it("keeps disk-state markers independent from Git title colors", () => {
    const sheets = [
      lumine.styles.addStyleSheet(
        fs.readFileSync(path.join(__dirname, "../../styles/main.css"), "utf8"),
        { priority: 1000 },
      ),
      lumine.styles.addStyleSheet(
        fs.readFileSync(
          path.join(
            path.dirname(require.resolve("lumine")),
            "../static/lumine-ui/styles/git-status.css",
          ),
          "utf8",
        ),
        { priority: 1000 },
      ),
    ];
    const colorsWereDisabled = document.body.classList.contains("git-colorize-disabled");
    document.body.classList.remove("git-colorize-disabled");
    try {
      const bar = document.createElement("ul");
      bar.className = "tab-bar";
      for (const [name, value] of Object.entries({
        "accent-indicator-color": "rgb(10, 20, 30)",
        "text-color-warning": "rgb(40, 50, 60)",
        "text-color-error": "rgb(70, 80, 90)",
        "text-color-modified": "rgb(100, 110, 120)",
        "text-color-removed": "rgb(130, 140, 150)",
      }))
        bar.style.setProperty(`--${name}`, value);
      const cases = [
        ["modified", "status-modified", "rgb(10, 20, 30)", "rgb(100, 110, 120)"],
        ["conflicted", "status-modified", "rgb(40, 50, 60)", "rgb(100, 110, 120)"],
        ["removed", "status-removed", "rgb(70, 80, 90)", "rgb(130, 140, 150)"],
      ];
      for (const [state, gitClass, markerColor, titleColor] of cases) {
        const tab = document.createElement("li");
        tab.className = "tab active";
        tab.dataset.fileState = state;
        tab.style.pointerEvents = "none";
        tab.innerHTML = `<span class="title ${gitClass}">file.txt</span><span class="tab-status"></span>`;
        bar.appendChild(tab);
        globalThis.attachToDOM(bar);
        assert.equal(
          getComputedStyle(tab.querySelector(".tab-status")).backgroundColor,
          markerColor,
        );
        assert.equal(getComputedStyle(tab.querySelector(".title")).color, titleColor);
      }
    } finally {
      for (const sheet of sheets) sheet.dispose();
      if (colorsWereDisabled) document.body.classList.add("git-colorize-disabled");
    }
  });
});
