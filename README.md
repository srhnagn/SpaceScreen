# SpaceScreen

Safari-style separate macOS Space video fullscreen for Brave & Chromium.

Instead of pushing your entire Brave window (and all open tabs) into a fullscreen Space, SpaceScreen detaches only the active video tab into its own macOS fullscreen Space, expands the player to fill the viewport, and snaps the tab right back into its original window and tab group when you exit.

## Security & Privacy Guarantees

- **Zero network permissions:** No `host_permissions`, no `<all_urls>`, no external requests, no analytics.
- **Minimal MV3 APIs:** `tabs`, `tabGroups`, `storage` (session-only), `activeTab`, `scripting`.
- **100% local & native:** Does not patch `Brave Browser.app`, preserves Apple code signing, Widevine DRM, and automatic browser updates.

## Installation (Brave / Chromium)

1. Open `brave://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select this repository folder (`~/Developer/SpaceScreen`)

## Usage

- Press **`⌥ + ⇧ + F`** (`Alt + Shift + F`) or click the SpaceScreen toolbar icon on any tab.
- The active tab moves to a dedicated macOS fullscreen Space while your remaining tabs stay untouched in your original desktop Space.
- Press **`Esc`**, **`⌥ + ⇧ + F`**, or exit macOS fullscreen to return the tab to its exact previous window, position, pinned state, and tab group.
- Customize the shortcut anytime at `brave://extensions/shortcuts`.

## License

MIT
