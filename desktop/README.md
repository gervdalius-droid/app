# Dėdės Baldai — desktop app (macOS, Windows)

A window onto https://app.dedesbaldai.lt: the hub and every app, no address bar, sign-in kept.
The apps are the web pages, so a change on the site shows up in the desktop app at once; this
wrapper needs rebuilding only when the wrapper itself changes (`main.js`, icons).

- `main.js` — the window, the link rules (app.dedesbaldai.lt inside, everything else in the browser;
  a hub tile → its own window), camera / notifications for our site only, Lithuanian menu, offline page.
- `offline.html` — shown when the site can't be reached; tries again every 15 s.
- `afterPack.js` — puts the icon and name into the Windows .exe (no Wine needed).
- `installer.nsi` — the Windows installer (per user, no admin rights), built with `makensis`.
- `selftest.js` — `DB_SELFTEST=1` runs the link checks and quits (not packed into the app).

Build (Linux):

    npm i
    npx electron-builder --win --x64 --dir && makensis installer.nsi           # → dist/Dedes-Baldai-<v>-Windows.exe
    npx electron-builder --mac --arm64 --x64 --dir                               # → dist/mac-arm64, dist/mac
    # rename "Dedes Baldai.app" → "Dėdės Baldai.app", ad-hoc sign: rcodesign sign "<app>", then: zip -qry <name>.zip "Dėdės Baldai.app"

Unsigned (no Apple / Microsoft certificate): macOS asks once (System Settings › Privacy & Security ›
Open Anyway), Windows SmartScreen once (More info › Run anyway).
