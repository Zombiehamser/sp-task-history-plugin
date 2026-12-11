(() => {
  'use strict';
  let language = 'en';
  if (typeof PluginAPI.registerTaskDetailBlock !== 'function' ||
      typeof PluginAPI.listSyncedDataKeys !== 'function') {
    PluginAPI.showSnack({
      type: 'ERROR',
      msg: TaskHistoryStrings[language].incompatiblePlugin,
    });
    return;
  }

  const history = TaskHistoryRecord;
  const hooks = PluginAPI.Hooks;
  const snapshots = new Map();
  let snapshotGeneration = 0;
  let queue = Promise.resolve();
  let pending = [];
  let retry;
  let failed = false;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const sessionId = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  // A host can start the plugin again in the same page while old hooks still exist.
  const recorderKey = Symbol.for('task-history.activeRecorder');
  globalThis[recorderKey] = sessionId;
  let sequence = 0;
  let preferencesRequest = 0;
  let unloaded = false;

  const registerBlock = () =>
    PluginAPI.registerTaskDetailBlock({ id: 'history', label: TaskHistoryStrings[language].header });

  const readPreferences = async () => {
    const request = ++preferencesRequest;
    const config = await PluginAPI.getConfig();
    const nextLanguage = config?.language === 'ru' ? 'ru' : 'en';
    if (!unloaded && request === preferencesRequest && language !== nextLanguage) {
      language = nextLanguage;
      registerBlock();
    }
    return { language: nextLanguage, order: config?.order === 'oldest' ? 'oldest' : 'newest' };
  };

  const refreshSnapshots = async () => {
    const generation = snapshotGeneration;
    const observedAt = Date.now();
    const tasks = await PluginAPI.getTasks();
    if (generation !== snapshotGeneration) return;
    const activeIds = new Set();
    for (const task of tasks) {
      activeIds.add(task.id);
      snapshots.set(task.id, {
        fields: history.snapshot(task),
        observedAt: snapshots.get(task.id)?.observedAt ?? observedAt,
      });
    }
    for (const id of snapshots.keys()) {
      if (!activeIds.has(id)) snapshots.delete(id);
    }
  };
  const refresh = () => {
    void refreshSnapshots().catch(() => {
      PluginAPI.log.warn('Task History could not read task baselines.');
    });
  };

  const flush = async () => {
    clearTimeout(retry);
    while (pending.length) {
      const { taskId, event } = pending[0];
      try {
        await PluginAPI.persistDataSynced(JSON.stringify(event), history.key(taskId, event));
        pending.shift();
        failed = false;
      } catch {
        if (!failed) {
          failed = true;
          PluginAPI.showSnack({ type: 'ERROR', msg: TaskHistoryStrings[language].saveError });
        }
        retry = setTimeout(() => {
          queue = queue.then(flush);
        }, 5000);
        return;
      }
    }
  };

  const recordUpdate = ({ taskId, task, changes }) => {
    if (unloaded || globalThis[recorderKey] !== sessionId) return;
    snapshotGeneration++;
    const occurredAt = Date.now();
    const previous = snapshots.get(taskId);
    const current = history.snapshot(task);
    const observedAt = previous?.observedAt ?? occurredAt;
    const events = history.changed(previous?.fields, current, changes);
    snapshots.set(taskId, { fields: current, observedAt });

    if (!events.length) return;
    const getConfig = PluginAPI.getConfig();
    queue = queue.then(async () => {
      const config = await getConfig;
      for (const event of events) {
        if (!history.enabled(event.field, config)) continue;
        const id = sessionId + '-' + String(++sequence).padStart(10, '0');
        pending.push({ taskId, event: { ...event, id, occurredAt, observedAt } });
      }
      await flush();
    }).catch(() => {
      PluginAPI.showSnack({ type: 'ERROR', msg: TaskHistoryStrings[language].recordError });
    });
  };

  PluginAPI.onMessage((message) => {
    if (message?.type === 'taskHistory:getPreferences') return readPreferences();
  });
  registerBlock();
  void readPreferences();
  PluginAPI.registerHook(hooks.PERSISTED_DATA_CHANGED, readPreferences);
  const settings = createTaskHistorySettings(readPreferences);
  PluginAPI.registerConfigHandler(settings.open);
  PluginAPI.onUnload?.(() => {
    unloaded = true;
    settings.dispose();
  });
  PluginAPI.registerHook(hooks.DATA_CHANGED, refresh);
  PluginAPI.registerHook(hooks.TASK_CREATED, ({ taskId, task }) => {
    snapshotGeneration++;
    snapshots.set(taskId, { fields: history.snapshot(task), observedAt: Date.now() });
  });
  PluginAPI.registerHook(hooks.TASK_DELETE, ({ taskId }) => {
    snapshotGeneration++;
    snapshots.delete(taskId);
  });
  PluginAPI.registerHook(hooks.TASK_UPDATE, recordUpdate);
  // The host's dedicated deadline and My Day actions bypass TASK_UPDATE.
  const scheduleFields = { dueDay: true, dueWithTime: true };
  const directActions = new Map([
    ['[Task Shared] setDeadline', { ...scheduleFields, deadlineDay: true }],
    ['[Task Shared] removeDeadline', { deadlineDay: true }],
    ['[Task Shared] planTasksForToday', scheduleFields],
    ['[Task Shared] planDeadlineTasksForToday', scheduleFields],
    ['[Task Shared] removeTasksFromTodayTag', scheduleFields],
  ]);
  PluginAPI.registerHook(hooks.ACTION, ({ action }) => {
    const changes = directActions.get(action.type);
    if (!changes) return;
    const ids = new Set(action.taskIds ?? [action.taskId]);
    void PluginAPI.getTasks().then((tasks) => {
      for (const task of tasks) {
        if (ids.has(task.id)) recordUpdate({ taskId: task.id, task, changes });
      }
    }).catch(() => {
      PluginAPI.showSnack({ type: 'ERROR', msg: TaskHistoryStrings[language].taskReadError });
    });
  });
  refresh();
})();
