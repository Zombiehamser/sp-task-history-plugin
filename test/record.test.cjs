const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { webcrypto } = require('node:crypto');
const { join } = require('node:path');

const strings = { en: require('../src/i18n/en.json'), ru: require('../src/i18n/ru.json') };
const source = ['record.js', 'settings.js', 'plugin.js']
  .map((name) => readFileSync(join(__dirname, '../src', name), 'utf8')).join('\n');
const record = require('../src/record.js');
const base = {
  id: 'task-a', title: 'Original', notes: '', priority: 1,
  dueDay: '2030-01-01', isDone: false,
};

const start = (store, initialTask, config = { recordPriority: true }) => {
  const handlers = new Map();
  const errors = [];
  const labels = [];
  let onMessage;
  let task = initialTask;
  runInNewContext(source, {
    crypto: webcrypto, setTimeout, clearTimeout, TaskHistoryStrings: strings,
    PluginAPI: {
      Hooks: { TASK_CREATED: 'created', TASK_UPDATE: 'update', TASK_DELETE: 'delete', DATA_CHANGED: 'changed', PERSISTED_DATA_CHANGED: 'persisted', ACTION: 'action' },
      registerTaskDetailBlock: ({ label }) => labels.push(label),
      registerConfigHandler: () => {},
      listSyncedDataKeys: async () => [...store.keys()],
      registerHook: (hook, handler) => handlers.set(hook, handler),
      getTasks: async () => [task],
      getConfig: async () => config,
      onMessage: (handler) => { onMessage = handler; },
      persistDataSynced: async (data, key) => store.set(key, data),
      showSnack: (snack) => errors.push(snack),
      log: { warn: (message) => errors.push(message) },
    },
  });
  return {
    message: (message) => onMessage(message),
    configSaved: () => handlers.get('persisted')(),
    edit(changes) {
      task = { ...task, ...changes };
      handlers.get('update')({ taskId: task.id, task, changes });
    },
    receive(changes) {
      task = { ...task, ...changes };
      handlers.get('changed')();
    },
    native(action, changes) {
      task = { ...task, ...changes };
      handlers.get('action')({ action });
    },
    errors,
    labels,
  };
};
const settle = () => new Promise((resolve) => setImmediate(resolve));
const events = (store) => [...store.entries()].sort().map(([, value]) => JSON.parse(value));

test('the iframe reads only its current display preferences and configuration updates the header', async () => {
  const config = { order: 'oldest', recordNotes: true };
  const client = start(new Map(), base, config);
  const preferences = () => client.message({ type: 'taskHistory:getPreferences' });
  assert.equal((await preferences()).order, 'oldest');
  assert.equal((await preferences()).language, 'en');
  config.language = 'ru';
  config.order = 'newest';
  await client.configSaved();
  assert.deepEqual(client.labels, ['Change history', 'История изменений']);
  assert.equal((await preferences()).language, 'ru');
  assert.equal((await preferences()).order, 'newest');
  assert.equal(await client.message({ type: 'getConfig' }), undefined);
});

test('two offline authors keep both schedule changes and a concurrent priority change after keyed sync', async () => {
  const one = new Map();
  const two = new Map();
  const a = start(one, base);
  const b = start(two, base);
  await settle();
  a.edit({ dueDay: '2030-01-02' });
  a.edit({ dueDay: '2030-01-03' });
  b.edit({ priority: 'high' });
  await settle();

  assert.equal(one.size, 2);
  assert.equal(two.size, 1);
  const merged = new Map([...one, ...two, ...one]);
  assert.equal(merged.size, 3);
  const schedule = events(merged).filter((event) => event.field === 'schedule');
  assert.deepEqual(schedule.map(({ before, after }) => [before.value, after.value]), [
    ['2030-01-01', '2030-01-02'], ['2030-01-02', '2030-01-03'],
  ]);
  const priority = events(merged).find((event) => event.field === 'priority');
  assert.deepEqual([priority.before.value, priority.after.value], [1, 3]);
  assert.deepEqual([...a.errors, ...b.errors], []);

  const restarted = start(merged, { ...base, dueDay: '2030-01-03', priority: 3 });
  await settle();
  restarted.receive({ dueDay: '2030-01-06' });
  await settle();
  assert.equal(merged.size, 3, 'remote snapshots are never recorded');
  restarted.edit({ dueDay: '2030-01-07' });
  await settle();
  assert.equal(merged.size, 4);
  assert.equal(events(merged).at(-1).before.value, '2030-01-06');
});

test('records tracked fields independently and respects disabled fields', async () => {
  const store = new Map();
  const client = start(store, base, { recordPriority: false, recordTitle: true, recordNotes: true });
  await settle();
  client.edit({
    title: 'Changed', notes: 'A note', priority: 3, isDone: true,
    doneOn: 100, wontDoOn: 100, deadlineWithTime: 200,
  });
  await settle();
  assert.deepEqual(Object.fromEntries(events(store).map((event) => [event.field, event.after.value])), {
    deadline: 200, notes: 'A note', status: 'wontDo', title: 'Changed',
  });
  assert.deepEqual(client.errors, []);
});

test('a change received before a baseline is marked unknown and long notes are clipped', () => {
  const note = 'n'.repeat(9000);
  const changes = record.changed(undefined, record.snapshot({ ...base, notes: note }), { notes: note });
  assert.equal(changes.length, 1);
  assert.deepEqual(changes[0].before, { kind: 'unknown' });
  assert.equal(changes[0].after.truncated, true);
  assert.equal(changes[0].after.value.length, 8000);
});

test('records dedicated app actions for deadlines and My Day', async () => {
  const store = new Map();
  const client = start(store, base);
  await settle();
  client.native({ type: '[Task Shared] setDeadline', taskId: base.id }, { deadlineDay: '2030-01-03' });
  client.native({ type: '[Task Shared] planTasksForToday', taskIds: [base.id] }, { dueDay: '2030-01-02' });
  client.native({ type: '[Task Shared] removeDeadline', taskId: base.id }, { deadlineDay: null });
  await settle();
  assert.deepEqual(events(store).map(({ field, before, after }) => [field, before.value, after.value]), [
    ['deadline', undefined, '2030-01-03'],
    ['schedule', '2030-01-01', '2030-01-02'],
    ['deadline', '2030-01-03', undefined],
  ]);
});

test('automatic deadline planning records one schedule event and honours the schedule setting', async () => {
  for (const recordSchedule of [true, false]) {
    const store = new Map();
    const client = start(store, base, { recordSchedule });
    await settle();
    const action = { type: '[Task Shared] planDeadlineTasksForToday', taskIds: [base.id], today: '2030-01-03' };
    client.native(action, { dueDay: action.today });
    await settle();
    client.native(action, { dueDay: action.today });
    await settle();
    assert.deepEqual(events(store).map(({ field, before, after }) => [field, before.value, after.value]),
      recordSchedule ? [['schedule', base.dueDay, action.today]] : []);
  }
});
