const { test } = require('node:test');
const assert = require('node:assert/strict');
const { forLanguage } = require('../src/format.js');
const format = forLanguage('en');

test('instants use the device timezone while calendar days stay fixed', () => {
  const previous = process.env.TZ;
  const instant = Date.parse('2026-10-30T22:15:00Z');
  try {
    for (const [zone, day, time] of [
      ['America/Los_Angeles', '30 Oct', '15:15'],
      ['Pacific/Kiritimati', '31 Oct', '12:15'],
      ['Europe/Moscow', '31 Oct', '01:15'],
    ]) {
      process.env.TZ = zone;
      const local = forLanguage('en');
      assert.ok(local.instant(instant).includes(day + ' 2026'));
      assert.ok(local.instant(instant).endsWith(time + ':00'));
      assert.equal(local.compactInstant(instant), day + ' ' + time);
      assert.equal(local.day('2026-11-01'), '01 Nov 2026');
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
test('completion, reopening and refusal have distinct labels', () => {
  assert.equal(format.value({ kind: 'status', value: 'open' }), 'Open');
  assert.equal(format.value({ kind: 'status', value: 'done' }), 'Done');
  assert.equal(format.value({ kind: 'status', value: 'wontDo' }), 'Won\'t do');
});
test('opted-in priority and note values use their real labels and preserve text', () => {
  assert.equal(format.value({ kind: 'priority', value: 3 }), 'High');
  assert.equal(format.value({ kind: 'text', value: 'Строка 1\n<строка 2>' }), 'Строка 1\n<строка 2>');
});
test('unknown values are distinct from clearing a date', () => {
  assert.equal(format.value({ kind: 'none' }), 'Not set');
  assert.equal(format.value({ kind: 'unknown' }), 'Unknown');
  assert.equal(format.value(null), 'Unknown');
  assert.equal(format.day('2026-02-30'), 'Unknown');
  assert.equal(format.instant(Infinity), 'Unknown');
  assert.equal(format.instant(1e100), 'Unknown');
});
test('detection time does not masquerade as author event time', () => {
  const result = format.event({ field: 'schedule', before: { kind: 'unknown' }, after: { kind: 'day', value: '2026-11-01' }, occurredAt: 0, detectedAt: Date.parse('2026-10-30T12:00:00Z'), timeSource: 'detection' });
  assert.match(result.time, /^Detected:/);
  assert.equal(result.before, 'Unknown');
  assert.equal(result.after, '01 Nov 2026');
  assert.equal(format.event({ field: 'deadline', occurredAt: null }).time, 'Change time unknown');
});

test('Russian formats event labels and dates without translating the recorded text', () => {
  const ru = forLanguage('ru');
  const event = ru.event({
    field: 'title', before: { kind: 'text', value: 'Original' },
    after: { kind: 'text', value: 'Новое название' }, occurredAt: null,
  });
  assert.deepEqual(event, {
    field: 'Название', before: 'Original', after: 'Новое название', time: 'Время изменения неизвестно',
  });
  assert.equal(ru.value({ kind: 'priority', value: 3 }), 'Высокий');
  assert.match(ru.day('2026-11-01'), /01 нояб/);
  assert.equal(forLanguage(undefined).messages.header, 'Change history');
});
