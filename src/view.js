(() => {
  'use strict';
  const context = PluginAPI.cfg.taskDetail;
  let language = 'en';
  let format = TaskHistoryFormat.forLanguage(language);
  const history = TaskHistoryRecord;
  const list = document.querySelector('#events');
  const error = document.querySelector('#error');
  const more = document.querySelector('#more');
  const retry = document.querySelector('#retry');
  const pageSize = 50;
  let limit = pageSize;
  let stopped = false;
  let busy = false;
  let timer;
  let signature;
  let recordingSince = null;
  let preferencesRequest = 0;

  const readPreferences = () => new Promise((resolve, reject) => {
    const messageId = 'task-history-preferences-' + ++preferencesRequest;
    const finish = () => {
      clearTimeout(timeout);
      window.removeEventListener('message', onMessage);
    };
    const onMessage = ({ source, data }) => {
      if (source !== window.parent || data?.messageId !== messageId) return;
      if (data.type === 'PLUGIN_MESSAGE_RESPONSE') {
        finish();
        resolve(data.result);
      } else if (data.type === 'PLUGIN_MESSAGE_ERROR') {
        finish();
        reject(new Error('Could not read history preferences'));
      }
    };
    const timeout = setTimeout(() => {
      finish();
      reject(new Error('History preferences request timed out'));
    }, 10000);
    window.addEventListener('message', onMessage);
    window.parent.postMessage({
      type: 'PLUGIN_MESSAGE',
      messageId,
      message: { type: 'taskHistory:getPreferences' },
    }, '*');
  });

  const text = (tag, content) => {
    const node = document.createElement(tag);
    node.textContent = content;
    return node;
  };
  const row = (event) => {
    const view = format.event(event);
    const item = document.createElement('li');
    item.dataset.eventId = event.id;
    const change = text('span', view.before + ' → ' + view.after);
    change.title = change.textContent;
    const time = text('time', format.compactInstant(event.occurredAt));
    time.title = view.time;
    item.append(text('strong', view.field), change, time);
    return item;
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(load, 2000);
  };

  const read = async (key) => {
    const raw = await PluginAPI.loadSyncedData(key);
    if (!raw) throw new Error('History entry could not be read');
    const event = JSON.parse(raw);
    if (history.key(context.taskId, event) !== key) throw new Error('Invalid history entry');
    return event;
  };

  const load = async () => {
    if (stopped || busy || document.hidden) return;
    clearTimeout(timer);
    busy = true;
    more.disabled = true;
    try {
      const [keys, preferences, task] = await Promise.all([
        PluginAPI.listSyncedDataKeys(history.prefix(context.taskId)),
        readPreferences(),
        PluginAPI.getSelectedTask(),
      ]);
      if (stopped) return;
      if (language !== preferences.language) {
        language = preferences.language;
        format = TaskHistoryFormat.forLanguage(language);
        document.documentElement.lang = language;
      }
      const messages = format.messages;
      keys.sort();
      const oldestKey = keys[0];
      if (preferences.order === 'newest') keys.reverse();
      const visible = keys.slice(0, limit);
      const createdAt = task?.id === context.taskId ? task.created : null;
      const next = JSON.stringify([language, createdAt, oldestKey, keys.length, visible]);
      if (next !== signature) {
        const events = await Promise.all(visible.map(read));
        if (stopped) return;
        const oldestEvent = events.find((event) => history.key(context.taskId, event) === oldestKey) ??
          (oldestKey ? await read(oldestKey) : null);
        if (stopped) return;
        if (oldestEvent) {
          recordingSince = Math.min(recordingSince ?? oldestEvent.observedAt, oldestEvent.observedAt);
        }
        list.replaceChildren(...events.map(row));
        document.querySelector('#created').textContent = messages.created + ': ' + format.instant(createdAt);
        document.querySelector('#boundary').textContent = oldestEvent
          ? messages.observedSince + ' ' + format.instant(recordingSince) + '. ' + messages.missingChanges
          : '';
        const empty = document.querySelector('#empty');
        empty.textContent = messages.empty;
        empty.hidden = keys.length > 0;
        list.setAttribute('aria-label', messages.changes);
        document.querySelector('#status').textContent = keys.length > 0
          ? messages.showing.replace('{visible}', visible.length).replace('{total}', keys.length)
          : '';
        more.textContent = messages.more;
        retry.textContent = messages.retry;
        more.hidden = visible.length >= keys.length;
        signature = next;
      }
      error.textContent = '';
      retry.hidden = true;
    } catch {
      if (!stopped) {
        error.textContent = format.messages.loadError;
        retry.hidden = false;
      }
    } finally {
      busy = false;
      more.disabled = false;
      schedule();
    }
  };

  if (!context?.taskId) {
    error.textContent = format.messages.incompatibleView;
    return;
  }
  window.addEventListener('pagehide', () => { stopped = true; clearTimeout(timer); }, { once: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void load(); });
  more.addEventListener('click', () => { limit += pageSize; void load(); });
  retry.addEventListener('click', load);
  void load();
})();
