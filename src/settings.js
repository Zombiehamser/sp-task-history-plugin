function createTaskHistorySettings(onSave) {
  const defaults = { language: 'en', order: 'newest', ...TaskHistoryRecord.recordingDefaults };
  let host;
  let disposed = false;

  const dispose = () => {
    disposed = true;
    host?.remove();
  };

  const open = async () => {
    if (disposed || host) return;
    host = document.createElement('div');
    const config = await PluginAPI.getConfig();
    if (disposed) return;

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = TaskHistorySettingsCss;
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-labelledby', 'settings-title');
    dialog.innerHTML = `
      <h2 id="settings-title" data-label="settings"></h2>
      <form>
        <fieldset>
          <label class="select"><span data-label="language"></span>
            <select name="language" autofocus>
              <option value="en" lang="en">English</option>
              <option value="ru" lang="ru">Русский</option>
            </select>
          </label>
          ${Object.keys(TaskHistoryRecord.recordingDefaults).map((name) =>
            `<label class="check"><input type="checkbox" name="${name}"${name === 'recordNotes' ? ' aria-describedby="notes-hint"' : ''}>
              <span data-label="${name}"></span></label>`,
          ).join('')}
          <p id="notes-hint" data-label="notesHint"></p>
          <label class="select"><span data-label="order"></span>
            <select name="order">
              <option value="newest" data-label="newest"></option>
              <option value="oldest" data-label="oldest"></option>
            </select>
          </label>
        </fieldset>
        <p class="error" role="alert" hidden data-label="settingsError"></p>
        <footer>
          <button type="button" data-label="cancel"></button>
          <button type="submit" data-label="save"></button>
        </footer>
      </form>`;
    shadow.append(style, dialog);

    const form = dialog.querySelector('form');
    const controls = Object.entries(defaults).map(([name, fallback]) => {
      const input = form.elements.namedItem(name);
      if (typeof fallback === 'boolean') input.checked = (config?.[name] ?? fallback) === true;
      else if ([...input.options].some((option) => option.value === config?.[name])) input.value = config[name];
      return [name, input];
    });
    const values = () => Object.fromEntries(controls.map(([name, input]) =>
      [name, input.type === 'checkbox' ? input.checked : input.value],
    ));
    const initial = values();
    const language = form.elements.namedItem('language');
    const localize = () => {
      dialog.lang = language.value;
      const labels = TaskHistoryStrings[language.value];
      for (const element of dialog.querySelectorAll('[data-label]')) {
        element.textContent = labels[element.dataset.label];
      }
    };
    language.addEventListener('change', localize);
    localize();

    const fieldset = dialog.querySelector('fieldset');
    const error = dialog.querySelector('.error');
    const buttons = dialog.querySelectorAll('button');
    dialog.addEventListener('close', () => {
      host.remove();
      host = undefined;
    }, { once: true });
    dialog.addEventListener('cancel', (event) => {
      if (fieldset.disabled) event.preventDefault();
    });
    dialog.querySelector('[data-label="cancel"]').addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (fieldset.disabled) return;
      const changes = Object.fromEntries(Object.entries(values()).filter(([name, value]) => value !== initial[name]));
      if (!Object.keys(changes).length) {
        dialog.close();
        return;
      }
      fieldset.disabled = true;
      for (const button of buttons) button.disabled = true;
      error.hidden = true;
      try {
        const latest = await PluginAPI.getConfig();
        if (disposed) return;
        // Same unkeyed entry and shape as the native form used in 0.4.0.
        await PluginAPI.persistDataSynced(JSON.stringify({ config: { ...latest, ...changes }, savedAt: Date.now() }));
        if (disposed) return;
        await onSave();
        if (!disposed) dialog.close();
      } catch {
        error.hidden = false;
      } finally {
        fieldset.disabled = false;
        for (const button of buttons) button.disabled = false;
      }
    });
    document.body.append(host);
    dialog.showModal();
  };

  return { open, dispose };
}
