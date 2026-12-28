# SpaceScreen

Safari-style separate macOS Space video fullscreen for Brave & Chromium.

Instead of pushing your entire Brave window (and all open tabs) into a fullscreen Space, SpaceScreen keeps a clean placeholder tab right inside your original window and tab group (*"Click in this area to exit full screen"*), plays the video in a chromeless fullscreen macOS Space (`type: "popup"`), and snaps the video tab straight back into its exact slot when you exit.

## Security & Privacy Guarantees

- **Zero network permissions:** No `host_permissions`, no `<all_urls>`, no external requests, no analytics.
- **Minimal MV3 APIs:** `tabs`, `tabGroups`, `storage` (session-only), `activeTab`, `scripting`.
- **100% local & native:** Does not patch `Brave Browser.app`, preserves Apple code signing, Widevine DRM, and automatic browser updates.

## Installation (Brave / Chromium)

1. Open `brave://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select this repository folder (`~/Developer/SpaceScreen`)

## Usage

- Press **`⌥ + ⇧ + F`** (`Alt + Shift + F`) or click the SpaceScreen toolbar icon on any video tab.
- The video opens in a frameless, dedicated macOS fullscreen Space while your remaining tabs stay untouched in your original desktop Space.
- In your main Brave window, a Safari-style placeholder tab stays in the exact same position and **Tab Group** showing **"Click in this area to exit full screen"** (with a button to jump back to the fullscreen Space).
- Click the placeholder area, press **`Esc`**, press **`⌥ + ⇧ + F`**, or exit macOS fullscreen to return the video tab right into its original slot.
- Customize the shortcut anytime at `brave://extensions/shortcuts`.

## License

MIT
