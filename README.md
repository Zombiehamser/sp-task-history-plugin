# Task History for Super Productivity

[Русская версия](README.ru.md)

See how a task changed in [Super Productivity](https://super-productivity.com). Open **Change history** in the task details to see its creation date and one row per recorded change.

[Download the latest release](https://github.com/Zombiehamser/sp-task-history-plugin/releases/latest) · [All releases](https://github.com/Zombiehamser/sp-task-history-plugin/releases) · [MIT license](LICENSE)

## Features

- Records changes to status, planned dates and deadlines. You can also enable title, priority and note history.
- Automatically updates the collapsible block below the task's tags. Choose newest or oldest events first.
- Offers English by default and Russian in the plugin settings. Changing the language immediately translates the whole settings dialog.
- Keeps recorded events without automatic expiry. The plugin does not reconstruct changes from before it was enabled or while it was off.
- Uses Super Productivity's built-in sync when enabled. Enable the plugin on each device where you want it to record changes.

![Change history with sample task events](docs/images/task-history-en.png)

## Install or update

1. Use Super Productivity **20.3.2 or later**. Download the ZIP from the [latest release](https://github.com/Zombiehamser/sp-task-history-plugin/releases/latest).
2. Open **Settings → Plugins → Community → Install from file** and choose the ZIP. Install the new ZIP over an existing Task History installation to keep its data. Uninstalling the plugin can remove its history.
3. Enable **Task History**, open a task's additional information and expand **Change history**.
4. Open the gear on the plugin card to change the language, tracked fields or event order. Select **Save** (or **Сохранить**) to apply the selected language to the history block.

## Privacy

The plugin makes no direct requests to external services. Super Productivity includes recorded history in its sync and backups when configured. If you enable note history, previous and new note text can be included.

Deleting a task keeps its recorded history, including any note text recorded while note tracking was enabled. These records remain in plugin storage and in configured sync and backups. Once the task is deleted, its history is no longer accessible in the task details.

## Build from source

Requires Node.js 18+ and Python 3.

```sh
npm test
npm run build
```

Install the versioned ZIP in `dist/`. The browser tests use Chromium and an isolated copy of the app. To run them after installing Playwright, set `SP_HISTORY_APP_URL`. Set `SP_HISTORY_WEBDAV_URL` to an isolated Super Productivity E2E WebDAV server to include the two-client test.

[Report an issue](https://github.com/Zombiehamser/sp-task-history-plugin/issues) with your app version, platform and reproduction steps using sample tasks.
