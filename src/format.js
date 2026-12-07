(() => {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const strings = isNode
    ? { en: require('./i18n/en.json'), ru: require('./i18n/ru.json') }
    : TaskHistoryStrings;

  const forLanguage = (language) => {
    const messages = language === 'ru' ? strings.ru : strings.en;
    const locale = language === 'ru' ? 'ru-RU' : 'en-GB';
    const instantFormat = new Intl.DateTimeFormat(locale, {
      timeZone: 'Europe/Moscow', year: 'numeric', month: 'short', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const compactInstantFormat = new Intl.DateTimeFormat(locale, {
      timeZone: 'Europe/Moscow', month: 'short', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    });
    const dayFormat = new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC', year: 'numeric', month: 'short', day: '2-digit',
    });
    const priority = { 1: messages.low, 2: messages.medium, 3: messages.high };
    const status = { open: messages.open, done: messages.done, wontDo: messages.wontDo };
    const fields = {
      status: messages.status, schedule: messages.schedule, deadline: messages.deadline,
      title: messages.title, priority: messages.priority, notes: messages.notes,
    };

    const instant = (value, formatter = instantFormat) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return messages.unknown;
      try { return formatter.format(value); } catch { return messages.unknown; }
    };
    const compactInstant = (value) => instant(value, compactInstantFormat).replace(',', '');
    const day = (value) => {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return messages.unknown;
      const date = new Date(`${value}T00:00:00Z`);
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return messages.unknown;
      return dayFormat.format(date);
    };
    const value = (entry) => {
      if (!entry || typeof entry !== 'object') return messages.unknown;
      switch (entry.kind) {
        case 'none': return messages.none;
        case 'day': return day(entry.value);
        case 'time': return instant(entry.value);
        case 'text': return typeof entry.value !== 'string' ? messages.unknown
          : entry.truncated ? `${entry.value}… [${messages.truncated}]` : entry.value;
        case 'priority': return Object.hasOwn(priority, entry.value) ? priority[entry.value] : messages.unknown;
        case 'status': return Object.hasOwn(status, entry.value) ? status[entry.value] : messages.unknown;
        default: return messages.unknown;
      }
    };
    const event = (entry) => ({
      field: Object.hasOwn(fields, entry.field) ? fields[entry.field] : messages.change,
      before: value(entry.before),
      after: value(entry.after),
      time: entry.timeSource === 'detection'
        ? `${messages.detected}: ${instant(entry.detectedAt)}`
        : entry.timeSource === 'unknown' || entry.occurredAt == null
          ? messages.unknownTime
          : instant(entry.occurredAt),
    });
    return { messages, instant, compactInstant, day, value, event };
  };

  const api = { forLanguage };
  if (isNode) module.exports = api;
  else globalThis.TaskHistoryFormat = api;
})();
