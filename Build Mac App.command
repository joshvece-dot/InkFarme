#!/bin/bash
# Double-click to build Inkframe Studio as a .dmg on this Mac.
cd "$(dirname "$0")" || exit 1
echo "== Inkframe Studio: building the Mac app =="
if ! command -v npm >/dev/null 2>&1; then
  for p in /usr/local/bin /opt/homebrew/bin "$HOME/.nvm/versions/node/"*/bin; do [ -x "$p/npm" ] && export PATH="$p:$PATH" && break; done
fi
if ! command -v npm >/dev/null 2>&1; then
  osascript -e 'display dialog "Building Inkframe needs Node.js (free). Install the LTS version from nodejs.org, then double-click “Build Mac App” again." buttons {"OK", "Open nodejs.org"} default button 2' -e 'if button returned of result is "Open nodejs.org" then open location "https://nodejs.org/en/download"' >/dev/null 2>&1
  exit 1
fi
ARCH=$(uname -m); [ "$ARCH" = "arm64" ] && FLAG=--arm64 || FLAG=--x64
echo "Node $(node -v) · building for $ARCH (this downloads Electron the first time, a few minutes)…"
npm install --no-audit --no-fund || { echo "npm install failed — check your internet connection and try again."; read -n1 -r -p "Press any key to close"; exit 1; }
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dmg $FLAG --publish never || { echo "Build failed — see the messages above."; read -n1 -r -p "Press any key to close"; exit 1; }
DMG=$(ls -t dist/*.dmg 2>/dev/null | head -1)
echo; echo "Done: $DMG"
[ -n "$DMG" ] && open -R "$DMG" && open "$DMG"
