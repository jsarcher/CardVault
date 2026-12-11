# CardVault — Membership Cards PWA

An offline-first mobile web app (PWA) for storing membership cards with front & back camera photos, notes, and an A–Z thumbnail library.

## Features
- **A–Z Thumbnail Library**: Open the app to see all cards grouped and sorted A–Z with front thumbnails, letter quick-jump pills, and search across names and notes.
- **Guided `+` Camera Workflow**: Tap `+` to capture:
  1. **Front of card** (live camera viewfinder with card alignment guide, or native phone camera / photo gallery)
  2. **Back of card** (with optional Skip)
  3. **Card Name & Notes**
- **Card Viewer & Scan Mode**: Tap any card to flip between Front & Back, read Notes, edit or delete the card, or open **Fullscreen / Scan Mode** on a bright white background for store barcode scanners.
- **Offline Storage & Backup**: Stored locally on your device in IndexedDB (`cardvault_db`) with JSON Export/Import backup.

## Using on Your Mobile Phone

> **Important for Live Camera & PWA Install:** Mobile browsers (`iOS Safari` and `Android Chrome`) require **HTTPS** for live `getUserMedia` camera previews and home-screen PWA installation.

1. **Deploy to any free static HTTPS host** (no build step required — just upload this folder):
   - **GitHub Pages**, **Netlify Drop**, or **Cloudflare Pages**.
2. **Open the HTTPS URL on your phone:**
   - **iPhone (Safari):** Tap **Share** → **Add to Home Screen**.
   - **Android (Chrome):** Tap **⋮** → **Install app** (or **Add to Home screen**).

## Local Preview on Windows

Double-click **`start-app.bat`** in this folder (it launches `serve.ps1` with `-ExecutionPolicy Bypass`, automatically picks an available port starting at `8080`, and opens your browser).
