const TaskHistoryRecord = (() => {
  const fields = {
    status: ['isDone', 'doneOn', 'wontDoOn'],
    schedule: ['dueDay', 'dueWithTime'],
    deadline: ['deadlineDay', 'deadlineWithTime'],
    title: ['title'],
    priority: ['priority'],
    notes: ['notes'],
  };
  const options = {
    status: 'recordStatus', schedule: 'recordSchedule', deadline: 'recordDeadline',
    title: 'recordTitle', priority: 'recordPriority', notes: 'recordNotes',
  };
  const recordingDefaults = {
    recordStatus: true, recordSchedule: true, recordDeadline: true,
    recordTitle: false, recordPriority: false, recordNotes: false,
  };
  const none = { kind: 'none' };
  const when = (time, day) =>
    Number.isFinite(time) ? { kind: 'time', value: time }
      : day ? { kind: 'day', value: day } : none;
  const text = (value) => {
    if (!value) return none;
    // Keep one event safely below the host's per-entry size limit.
    const limit = 8000;
    return value.length > limit
      ? { kind: 'text', value: value.slice(0, limit), truncated: true }
      : { kind: 'text', value };
  };
  const snapshot = (task) => ({
    status: {
      kind: 'status',
      value: !task.isDone ? 'open'
        : task.wontDoOn != null && task.wontDoOn === task.doneOn ? 'wontDo' : 'done',
    },
    schedule: when(task.dueWithTime, task.dueDay),
    deadline: when(task.deadlineWithTime, task.deadlineDay),
    title: task.title || '',
    priority: ({ low: 1, medium: 2, high: 3 })[task.priority] ?? task.priority ?? null,
    notes: task.notes || '',
  });
  const value = (field, raw) => {
    if (raw === undefined) return { kind: 'unknown' };
    if (field === 'title' || field === 'notes') return text(raw);
    if (field === 'priority') {
      return [1, 2, 3].includes(raw) ? { kind: 'priority', value: raw } : none;
    }
    return raw;
  };
  const changed = (previous, current, patch) =>
    Object.entries(fields).flatMap(([field, keys]) => {
      if (!keys.some((key) => Object.hasOwn(patch, key))) return [];
      if (JSON.stringify(previous?.[field]) === JSON.stringify(current[field])) return [];
      return [{ field, before: value(field, previous?.[field]), after: value(field, current[field]) }];
    });
  const enabled = (field, config) =>
    (config?.[options[field]] ?? recordingDefaults[options[field]]) === true;
  const prefix = (taskId) => 'history/' + encodeURIComponent(taskId) + '/';
  const key = (taskId, event) =>
    prefix(taskId) + String(event.occurredAt).padStart(13, '0') + '-' + event.id;

  return { snapshot, changed, enabled, prefix, key, recordingDefaults };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = TaskHistoryRecord;
