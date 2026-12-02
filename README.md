# Inkframe Studio — desktop app

This folder builds Inkframe Studio as a normal installable app:

- **Mac:** `.zip` from GitHub (one for Apple silicon, `-arm64-mac.zip`, one for Intel, `-mac.zip`), or a `.dmg` if you build on your Mac
- **Windows:** `.exe` installer (x64 + ARM)
- **Linux:** `.AppImage`

The app opens in its own window and works fully offline. It is separate from the browser version: projects are saved as `.inkframe.json` files, never in browser storage, and nothing saves automatically — **File → Save** (Cmd/Ctrl+S) writes the file, asking for a name and folder the first time. New projects start in your **projects folder** (Documents/Inkframe until you pick another with **File → Choose projects folder…**). The app only reads and writes inside that folder and files you choose yourself in an Open or Save window.

Claude drawing (prompting frames) is not available in the standalone app — use Inkframe on claude.ai for that. Everything else works.

---

## Quickest on a Mac — double-click

1. Install [Node.js](https://nodejs.org) (LTS) if you don't have it.
2. Unzip this folder, then **right-click `Build Mac App.command` → Open → Open** (the right-click is only needed the first time, because the file came from the internet).
3. A Terminal window builds the app (a few minutes the first time). When it finishes, the `.dmg` opens: drag **Inkframe Studio** into **Applications**.

The first time you open the app, right-click it in Applications → **Open** → **Open** (it isn't signed with an Apple developer certificate).

## Option A — let GitHub build it (no setup on your computer)

1. Create a new repository on GitHub and upload everything in this folder (including the hidden `.github` folder).
2. Open the repository's **Actions** tab → **Build Inkframe Studio** → **Run workflow**.
3. After about 5–10 minutes, open the finished run and download **Inkframe-Studio-macOS**, **-Windows** or **-Linux** from the *Artifacts* section. Unzip it to get the installer. On a Mac, unzip the app and drag **Inkframe Studio** into Applications.

**If the Mac build sits at “Waiting for a runner” / “Job is about to start running on the hosted runner”** and is cancelled after about 15 minutes, GitHub never managed to start a Mac for it — none of our build ran. **Run workflow** has a **Mac build** choice: pick a different Mac (macos-14, macos-15 or macos-13 are separate queues), or **skip** to build Windows and Linux only. You can always build the Mac app on your own Mac instead (below).

Pushing a tag such as `v1.18.0` also triggers a build.

## Option B — build on your own computer

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm start            # try it without building an installer
npm run dist:mac     # → dist/Inkframe Studio-1.18.0-universal.dmg
npm run dist:win     # → dist/Inkframe Studio Setup 1.18.0.exe
npm run dist:linux   # → dist/Inkframe Studio-1.18.0.AppImage
```

Build each installer on its own system (Mac installers on a Mac, and so on).

## First launch

The app isn't code-signed, so the first launch needs one extra step:

- **Mac:** right-click the app → **Open** → **Open**. (Or System Settings → Privacy & Security → *Open Anyway*.)
- **Windows:** on the blue SmartScreen box, click **More info** → **Run anyway**.

To sign it properly you need an Apple Developer ID / Windows code-signing certificate; electron-builder picks them up from the `CSC_LINK` and `CSC_KEY_PASSWORD` environment variables.

## Updates (automatic)

Every time the workflow runs it also publishes a **GitHub Release** named after the version in `package.json` (for example `v1.20.0`), with the installers attached. The installed apps check for a newer release when they start (and from **Help → Check for updates…**):

- **Most updates** only change the studio: the app downloads it quietly and asks to restart. Nothing to reinstall.
- **When the desktop app itself changes** (I'll tell you when — `main.js` or `preload.js` change and the `"shell"` number in `package.json` goes up), the app downloads the new installer and opens it. On Mac, drag it into Applications and choose Replace; on Windows the installer runs and keeps your projects.

To publish an update:

1. Replace `app/index.html` with the new studio file (and any other files I mention).
2. Raise `"version"` in `package.json` (e.g. `1.20.0` → `1.21.0`).
3. **Actions → Build Inkframe Studio → Run workflow.** When it finishes, a new Release appears and every installed copy picks it up next time it opens.

**The repository must be public** for the apps to see its releases (GitHub hides private releases from apps without a login). The app code contains nothing secret, but if you want the repo private, keep a second public repo just for releases, or update by installing the new installer by hand as before.

## What's inside

| File | Purpose |
| --- | --- |
| `app/index.html` | The complete studio (single file) |
| `main.js` | Window, menu, project files (your projects folder + files you pick), and the export bridge |
| `preload.js` | Connects the studio's Save/Open/Export to that folder; Mac copy/paste in text fields |
| `build/icon.png` | App icon (converted for each platform during the build) |
| `.github/workflows/build.yml` | Builds all three installers on GitHub and publishes a Release for updates |
