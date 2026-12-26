const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { GitStatusUpdateScheduler } = require("../../lib/git-status-update-scheduler");

describe("GitStatusUpdateScheduler", () => {
  let scheduledTasks, scheduler, repository, repositorySubscription;

  beforeEach((t) => {
    scheduledTasks = [];
    scheduler = new GitStatusUpdateScheduler({
      schedule: (callback) => scheduledTasks.push(callback),
      getTime: () => 0,
      maxUpdatesPerSlice: 2,
    });
    repositorySubscription = { dispose: t.mock.fn() };
    repository = {
      onDidChangeStatusSnapshot: t.mock.fn((callback) => {
        repository.emitStatusSnapshot = callback;
        return repositorySubscription;
      }),
    };
  });

  const runNextTask = () => scheduledTasks.shift()();

  it("shares one repository listener and defers tab updates", (t) => {
    const firstUpdate = t.mock.fn();
    const secondUpdate = t.mock.fn();

    scheduler.subscribe(repository, "first", firstUpdate);
    scheduler.subscribe(repository, "second", secondUpdate);

    assert.equal(repository.onDidChangeStatusSnapshot.mock.callCount(), 1);
    assert.equal(firstUpdate.mock.callCount(), 0);
    assert.equal(secondUpdate.mock.callCount(), 0);
    assert.equal(scheduledTasks.length, 1);

    runNextTask();

    assert.deepEqual(
      firstUpdate.mock.calls.map((call) => call.arguments),
      [[repository]],
    );
    assert.deepEqual(
      secondUpdate.mock.calls.map((call) => call.arguments),
      [[repository]],
    );
  });

  it("limits the work performed in one renderer turn", (t) => {
    const updates = Array.from({ length: 5 }, () => t.mock.fn());
    updates.forEach((update, index) => scheduler.subscribe(repository, String(index), update));

    runNextTask();

    assert.equal(updates.filter((update) => update.mock.callCount() === 1).length, 2);
    assert.equal(scheduledTasks.length, 1);

    runNextTask();
    assert.equal(updates.filter((update) => update.mock.callCount() === 1).length, 4);

    runNextTask();
    assert.equal(
      updates.every((update) => update.mock.callCount() === 1),
      true,
    );
    assert.ok(scheduledTasks.length === 0);
  });

  it("coalesces repeated snapshots while an update is pending", (t) => {
    const update = t.mock.fn();
    scheduler.subscribe(repository, "file", update);

    repository.emitStatusSnapshot();
    repository.emitStatusSnapshot();

    assert.equal(scheduledTasks.length, 1);
    runNextTask();
    assert.equal(update.mock.callCount(), 1);
  });

  it("removes pending work and the shared listener when the last tab leaves", (t) => {
    const firstUpdate = t.mock.fn();
    const secondUpdate = t.mock.fn();
    const firstSubscription = scheduler.subscribe(repository, "first", firstUpdate);
    const secondSubscription = scheduler.subscribe(repository, "second", secondUpdate);

    firstSubscription.dispose();
    runNextTask();

    assert.equal(firstUpdate.mock.callCount(), 0);
    assert.ok(secondUpdate.mock.callCount() > 0);
    assert.equal(repositorySubscription.dispose.mock.callCount(), 0);

    secondSubscription.dispose();
    assert.ok(repositorySubscription.dispose.mock.callCount() > 0);
  });

  it("queues only changed paths and descendants of an affected ignore prefix", (t) => {
    repository.getStatusPathKey = (filePath) => filePath;
    repository.onDidChangeStatusPaths = (callback) => {
      repository.emitStatusPaths = callback;
      return repositorySubscription;
    };
    const changed = t.mock.fn();
    const nested = t.mock.fn();
    const unchanged = t.mock.fn();
    scheduler.subscribe(repository, "src/file.js", changed);
    scheduler.subscribe(repository, "build/nested/file.js", nested);
    scheduler.subscribe(repository, "build-tools/file.js", unchanged);
    while (scheduledTasks.length) runNextTask();
    [changed, nested, unchanged].forEach((update) => update.mock.resetCalls());

    repository.emitStatusPaths({
      files: ["src/file.js"],
      ignoredFiles: [],
      ignoredDirectories: [],
    });
    repository.emitStatusPaths({ files: [], ignoredFiles: [], ignoredDirectories: ["build"] });
    while (scheduledTasks.length) runNextTask();

    assert.equal(changed.mock.callCount(), 1);
    assert.equal(nested.mock.callCount(), 1);
    assert.equal(unchanged.mock.callCount(), 0);
  });
});
