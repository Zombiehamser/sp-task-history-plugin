const { test, expect } = require('@playwright/test');
const path = require('node:path');
const manifest = require('../../manifest.json');

const zip = (name) => path.resolve(__dirname, '../../dist', name);
const frame = (page) => page.frameLocator('task-detail-panel iframe[data-plugin-id="task-history"]');
const historyHeader = (page) => page.locator('task-detail-panel mat-expansion-panel-header')
  .filter({ hasText: /Change history|История изменений/ });
const row = (page, id) => page.locator(`task[id="t-${id}"]`).first();
// A CI app artifact can omit optional bundled providers. Keep strict error
// checking by default; an isolated run can name only the missing manifests.
const omittedBundles = new Set((process.env.SP_HISTORY_MISSING_BUNDLED_PLUGINS || '').split(',').filter(Boolean));
function collectErrors(page, errors) {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const url = message.location().url;
    const match = url?.match(/\/assets\/bundled-plugins\/([^/]+)\/manifest\.json$/);
    if (match && omittedBundles.has(match[1]) && message.text().includes('404 (Not Found)')) {
      console.log(`CI artifact omitted bundled manifest: ${match[1]}`);
      return;
    }
    errors.push(`${message.text()} (${url || 'unknown source'})`);
  });
}

async function toggleDetails(page, id) {
  const task = row(page, id);
  // A parent's bounding box includes its nested subtask rows. Hover the
  // parent's own first line, not the center of the entire subtree.
  await task.hover({ position: { x: 20, y: 20 } });
  const button = task.locator('.show-additional-info-btn').first();
  expect(await button.evaluate((element) => element.closest('task').id)).toBe(`t-${id}`);
  await button.click();
}

async function openHistory(page) {
  const header = historyHeader(page);
  await expect(header).toBeVisible();
  if ((await header.getAttribute('aria-expanded')) === 'false') await header.click();
}

async function openPluginSettings(page) {
  await page.goto('/#/config');
  await page.getByRole('tab', { name: 'Plugins', exact: false }).click();
  const community = page.getByRole('tab', { name: 'Community', exact: true });
  const upload = page.locator('plugin-management input[type=file]');
  await community.or(upload).first().waitFor({ state: 'attached' });
  if (await community.isVisible()) await community.click();
}

async function install(page, filename, name) {
  await openPluginSettings(page);
  await page.locator('plugin-management input[type=file]').setInputFiles(zip(filename));
  await page.locator('dialog-confirm button[e2e="confirmBtn"]').click();
  const card = page.locator('plugin-management :is(mat-card, li.plugin-row)').filter({ hasText: name });
  await expect(card).toBeVisible();
  const toggle = card.getByRole('switch');
  if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  return card;
}

async function openHistoryConfig(page, card) {
  await openPluginSettings(page);
  await card.locator('button').filter({ has: page.locator('mat-icon', { hasText: /^settings$/ }) }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: manifest.name });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function saveHistoryConfig(dialog, direction) {
  await dialog.getByRole('combobox', { name: 'Event order' }).selectOption({ label: direction });
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      for (const key of ['SUP_ONBOARDING_PRESET_DONE', 'SUP_ONBOARDING_HINTS_DONE', 'SUP_IS_SHOW_TOUR', 'SUP_EXAMPLE_TASKS_CREATED']) {
        localStorage.setItem(key, 'true');
      }
    } catch { /* Opaque frames have no local storage. */ }
  });
});


const openTask = async (page, id) => {
  await page.goto('/#/project/INBOX_PROJECT/tasks');
  await page.waitForFunction(() => !!window.__historyTestAPI);
  const header = historyHeader(page);
  if (!(await header.isVisible())) await page.evaluate((taskId) => window.__historyTestAPI.selectTask(taskId), id);
  await expect(header).toBeVisible();
  await openHistory(page);
};
const createTask = (page) => page.evaluate(() => window.__historyTestAPI.addTask({
  title: 'Example task', projectId: 'INBOX_PROJECT',
}));
const edit = (page, id, changes) => page.evaluate(
  ({ id, changes }) => window.__historyTestAPI.updateTask(id, changes), { id, changes },
);
const waitForTask = (page, id) => expect.poll(() => page.evaluate(async (taskId) => {
  const tasks = await window.__historyTestAPI.getTasks();
  return tasks.some((task) => task.id === taskId);
}, id), { timeout: 20000 }).toBe(true);
const installBoth = async (page) => {
  await install(page, 'test-control.zip', 'History Test Control');
  await page.waitForFunction(() => !!window.__historyTestAPI);
  return install(page, 'task-history-' + manifest.version + '.zip', manifest.name);
};

test('records only enabled fields and expands an automatically updating task detail block', async ({ page }) => {
  const errors = [];
  collectErrors(page, errors);
  const card = await installBoth(page);
  const id = await createTask(page);
  await edit(page, id, { title: 'Before rename', notes: 'Before note', priority: 1 });

  const dialog = await openHistoryConfig(page, card);
  for (const name of ['Record title changes', 'Record priority changes', 'Record task note changes']) {
    const checkbox = dialog.getByRole('checkbox', { name });
    await expect(checkbox).not.toBeChecked();
    await checkbox.check();
  }
  await saveHistoryConfig(dialog, 'Oldest first');
  await page.goto('/#/project/INBOX_PROJECT/tasks');
  await toggleDetails(page, id);
  await expect(historyHeader(page)).toHaveAttribute('aria-expanded', 'false');
  expect(await historyHeader(page).evaluate((header) => {
    const panel = header.closest('task-detail-panel');
    const tags = panel.querySelector('tag-edit') ??
      Array.from(panel.querySelectorAll('.unset-fields task-detail-item')).find(
        (item) => item.querySelector('mat-icon')?.textContent.trim() === 'label',
      );
    return !!(tags?.compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);
  await expect(frame(page).locator('body')).toHaveCount(0);
  await openHistory(page);
  const history = frame(page);
  await expect(history.locator('#created')).toContainText(/Created: \d/);
  expect(await history.locator('#created').evaluate(() => 'getConfig' in window.PluginAPI)).toBe(false);
  await expect(history.locator('#empty')).toBeVisible();
  for (const change of [
    { dueDay: '2030-01-03' },
    { deadlineDay: '2030-01-04' },
    { title: 'After rename' },
    { notes: 'New note' },
    { priority: 3 },
    { isDone: true },
  ]) await edit(page, id, change);

  const rows = history.locator('li');
  await expect(rows.locator('strong')).toHaveText(['Schedule', 'Deadline', 'Title', 'Note', 'Priority', 'Status']);
  await expect(rows.filter({ hasText: 'Before rename' })).toContainText('Before rename → After rename');
  await expect(rows.filter({ hasText: 'Priority' })).toContainText('Low → High');
  await expect(rows.filter({ hasText: 'Note' })).toContainText('Before note → New note');
  await expect(rows.first().locator('time')).toHaveAttribute('title', /\d{4}, \d{2}:\d{2}:\d{2}/);
  expect(await rows.evaluateAll((items) => items.every((item) => {
    const top = item.firstElementChild.getBoundingClientRect().top;
    return Math.abs(item.lastElementChild.getBoundingClientRect().top - top) < 5;
  }))).toBe(true);
  if (process.env.SP_HISTORY_SCREENSHOT) {
    await page.locator('task-detail-panel mat-expansion-panel').filter({
      has: page.locator('mat-expansion-panel-header').filter({ hasText: 'Change history' }),
    })
      .screenshot({ path: process.env.SP_HISTORY_SCREENSHOT });
  }
  await historyHeader(page).click();
  await expect(history.locator('body')).toHaveCount(0);
  await openHistory(page);
  await expect(rows).toHaveCount(6);
  const deadline = page.locator('task-detail-panel task-detail-item').filter({
    has: page.locator('mat-icon', { hasText: /^flag$/ }),
  });
  await deadline.locator('button').filter({ has: page.locator('mat-icon', { hasText: /^close$/ }) }).click();
  await expect(rows.filter({ hasText: 'Deadline' })).toHaveCount(2);
  await expect(rows.last()).toContainText('04 Jan 2030 → Not set');
  const languageConfig = await openHistoryConfig(page, card);
  const language = languageConfig.locator('select[name="language"]');
  await expect(language).toHaveValue('en');
  await language.selectOption('ru');
  await expect(languageConfig).toHaveAttribute('lang', 'ru');
  await expect(languageConfig.getByRole('heading', { name: 'Настройки Task History' })).toBeVisible();
  await expect(languageConfig.getByRole('checkbox', { name: 'Записывать изменения названия' })).toBeChecked();
  await expect(languageConfig.getByRole('combobox', { name: 'Порядок событий' })).toHaveValue('oldest');
  await expect(languageConfig.getByRole('option', { name: 'Сначала старые' })).toBeAttached();
  await expect(languageConfig.getByText('Previous and new note text', { exact: false })).toHaveCount(0);
  if (process.env.SP_HISTORY_SETTINGS_SCREENSHOT) {
    await languageConfig.screenshot({ path: process.env.SP_HISTORY_SETTINGS_SCREENSHOT });
  }
  await languageConfig.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(languageConfig).toBeHidden();
  await page.goto('/#/project/INBOX_PROJECT/tasks');
  if (!(await historyHeader(page).isVisible())) await toggleDetails(page, id);
  await expect(historyHeader(page)).toHaveText(/История изменений/);
  await openHistory(page);
  await expect(history.locator('#created')).toContainText('Дата создания');
  await expect(rows.locator('strong')).toHaveText(['Планирование', 'Дедлайн', 'Название', 'Заметка', 'Приоритет', 'Статус', 'Дедлайн']);
  await expect(rows.last()).toContainText('Не задано');
  await expect(rows.filter({ hasText: 'Before rename' })).toContainText('Before rename → After rename');
  if (process.env.SP_HISTORY_SCREENSHOT_RU) {
    await page.locator('task-detail-panel mat-expansion-panel').filter({
      has: page.locator('mat-expansion-panel-header').filter({ hasText: 'История изменений' }),
    }).screenshot({ path: process.env.SP_HISTORY_SCREENSHOT_RU });
  }
  await page.reload();
  await openTask(page, id);
  await expect(historyHeader(page)).toHaveText(/История изменений/);
  await expect(rows).toHaveCount(7);
  const russianConfig = await openHistoryConfig(page, card);
  await expect(russianConfig.getByRole('combobox', { name: 'Язык' })).toHaveValue('ru');
  await russianConfig.getByRole('combobox', { name: 'Язык' }).selectOption('en');
  await expect(russianConfig.getByRole('heading', { name: 'Task History settings' })).toBeVisible();
  await russianConfig.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(russianConfig).toBeHidden();
  const reopened = await openHistoryConfig(page, card);
  await expect(reopened.getByRole('combobox', { name: 'Язык' })).toHaveValue('ru');
  expect(errors).toEqual([]);
});

async function configureWebDav(page, url, folder) {
  await page.goto('/#/project/INBOX_PROJECT/tasks');
  await page.locator('button.sync-btn').click();
  const signIn = page.locator('dialog-sync-setup');
  const settings = page.locator('dialog-sync-cfg');
  await expect(signIn.or(settings)).toBeVisible();
  if (await signIn.isVisible()) await signIn.locator('.e2e-other-sync-options').click();
  await settings.locator('formly-field-mat-select mat-select').click();
  await page.getByRole('option', { name: 'WebDAV' }).click();
  await settings.locator('.e2e-baseUrl input').fill(url);
  await settings.locator('.e2e-userName input').fill('admin');
  await settings.locator('.e2e-password input').fill('admin');
  await settings.locator('.e2e-syncFolderPath input').fill('/' + folder);
  await settings.locator('mat-dialog-actions button[mat-flat-button]').click();
  await page.locator('.e2e-setup-encrypt-skip').click();
  await expect(settings).toBeHidden();
  await expect(page.locator('.sync-btn mat-icon.spin')).toHaveCount(0);
}

test('two isolated clients converge across offline edits, restart and a disabled recorder', async ({ page: a, browser, baseURL, request }, testInfo) => {
  const dav = process.env.SP_HISTORY_WEBDAV_URL;
  test.skip(!dav, 'Set SP_HISTORY_WEBDAV_URL to an isolated Apache WebDAV test server');
  const folder = 'history-' + Date.now();
  const created = await request.fetch(new URL(folder, dav).href, {
    method: 'MKCOL', headers: { Authorization: 'Basic ' + Buffer.from('admin:admin').toString('base64') },
  });
  expect(created.status()).toBe(201);
  const startSecondClient = () => browser.browserType().launchPersistentContext(
    testInfo.outputPath('client-b-profile'),
    { ...testInfo.project.use.launchOptions, baseURL, locale: 'en-US', viewport: { width: 1280, height: 900 } },
  );
  let bContext = await startSecondClient();
  try {
    await bContext.addInitScript(() => {
      try {
        for (const key of ['SUP_ONBOARDING_PRESET_DONE', 'SUP_ONBOARDING_HINTS_DONE', 'SUP_IS_SHOW_TOUR', 'SUP_EXAMPLE_TASKS_CREATED']) localStorage.setItem(key, 'true');
      } catch { /* Opaque frames have no local storage. */ }
    });
    let b = bContext.pages()[0];
    await configureWebDav(a, dav, folder);
    await configureWebDav(b, dav, folder);
    const aCard = await installBoth(a);
    const bCard = await installBoth(b);
    const prefs = await openHistoryConfig(b, bCard);
    await prefs.getByRole('checkbox', { name: 'Record priority changes' }).check();
    await prefs.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(prefs).toBeHidden();

    const sync = (page) => page.evaluate(() => window.__historyTestAPI.triggerSync());
    const id = await createTask(a);
    await sync(a);
    await sync(b);
    await waitForTask(b, id);
    await openTask(a, id);
    await openTask(b, id);

    await a.context().setOffline(true);
    await edit(a, id, { dueDay: '2030-01-02' });
    await edit(a, id, { dueDay: '2030-01-03' });
    await expect(frame(a).locator('li')).toHaveCount(2);
    await edit(b, id, { priority: 3 });
    await expect(frame(b).locator('li')).toHaveCount(1);
    await sync(b);
    await a.context().setOffline(false);
    await sync(a);
    await sync(b);
    await bContext.close();
    bContext = await startSecondClient();
    b = bContext.pages()[0];
    await a.reload();
    for (const page of [a, b]) {
      await openTask(page, id);
      const rows = frame(page).locator('li');
      await expect(rows).toHaveCount(3);
      await expect(rows.locator('strong')).toHaveText(['Priority', 'Schedule', 'Schedule']);
      await expect(rows.filter({ hasText: 'Schedule' })).toHaveCount(2);
      await expect(rows.filter({ hasText: '02 Jan 2030 → 03 Jan 2030' })).toHaveCount(1);
      await expect(rows.filter({ hasText: 'Priority' })).toContainText('Not set → High');
      expect(new Set(await rows.evaluateAll((elements) => elements.map((row) => row.dataset.eventId))).size).toBe(3);
    }

    await openPluginSettings(a);
    const toggle = aCard.getByRole('switch');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await edit(a, id, { dueDay: '2030-01-05' });
    await edit(a, id, { dueDay: '2030-01-06' });
    await sync(a);
    await sync(b);
    await expect.poll(() => b.evaluate(async (taskId) =>
      (await window.__historyTestAPI.getTasks()).find((task) => task.id === taskId)?.dueDay, id))
      .toBe('2030-01-06');
    await expect(frame(b).locator('li')).toHaveCount(3);
    await expect(frame(b).locator('#boundary')).toContainText('Changes made with the plugin off may be missing.');
  } finally {
    await bContext.close();
  }
});
