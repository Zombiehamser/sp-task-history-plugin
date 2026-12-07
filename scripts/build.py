"""Собрать ZIP плагина без сторонних зависимостей."""
import json
import sys
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
package = json.loads((root / "package.json").read_text(encoding="utf-8"))
assert manifest["version"] == package["version"]
translations = {
    language: (root / "src" / "i18n" / f"{language}.json").read_text(encoding="utf-8")
    for language in manifest["i18n"]["languages"]
}
strings = {language: json.loads(content) for language, content in translations.items()}
assert all(messages.keys() == strings["en"].keys() for messages in strings.values())
inline_strings = "const TaskHistoryStrings = " + json.dumps(strings, ensure_ascii=False).replace("<", "\\u003c") + ";"
settings_css = (root / "src/settings.css").read_text(encoding="utf-8")
html = (root / "src/index.template.html").read_text(encoding="utf-8")
html = html.replace("{{STRINGS_SCRIPT}}", inline_strings)
for key, filename in [("FORMAT_SCRIPT", "format.js"), ("RECORD_SCRIPT", "record.js"), ("VIEW_SCRIPT", "view.js")]:
    html = html.replace("{{" + key + "}}", (root / "src" / filename).read_text(encoding="utf-8"))
files = {
    "manifest.json": json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
    "plugin.js": inline_strings + "\nconst TaskHistorySettingsCss = " + json.dumps(settings_css) + ";\n" + "\n".join(
        (root / "src" / filename).read_text(encoding="utf-8")
        for filename in ("record.js", "settings.js", "plugin.js")
    ),
    "index.html": html,
    manifest["icon"]: (root / "src" / manifest["icon"]).read_text(encoding="utf-8"),
    "LICENSE": (root / "LICENSE").read_text(encoding="utf-8"),
    **{f"i18n/{language}.json": content for language, content in translations.items()},
}
def write_archive(destination, contents):
    destination.parent.mkdir(exist_ok=True)
    with ZipFile(destination, "w") as archive:
        for name, content in sorted(contents.items()):
            info = ZipInfo(name, date_time=(2026, 10, 30, 0, 0, 0))
            info.compress_type = ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, content.encode("utf-8"))
    print(destination)

write_archive(root / "dist" / f"task-history-{manifest['version']}.zip", files)
if "--test-control" in sys.argv:
    # Only an isolated E2E profile installs this fixture. It exposes the PUBLIC
    # API for test commands; no internal store/DOM integration is used.
    control = {
        "id": "task-history-test-control", "name": "History Test Control",
        "version": "1.0.0", "manifestVersion": 1, "minSupVersion": "19.3.1",
        "isSkipMenuEntry": True, "hooks": [],
        "permissions": ["getTasks", "addTask", "updateTask", "selectTask", "triggerSync"],
    }
    write_archive(root / "dist" / "test-control.zip", {
        "manifest.json": json.dumps(control),
        "plugin.js": "window.__historyTestAPI = PluginAPI;",
    })
