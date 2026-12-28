# SpaceScreen

Safari-style separate macOS Space video fullscreen for Brave & Chromium — automatic on every video site.

Press **`F`** or click the player's own fullscreen button on **YouTube, Twitch, Netflix, HBO Max, Jellyfin**, or any HTML5 video site. Instead of dragging your entire Brave window (and all open tabs) into fullscreen, SpaceScreen:

1. Keeps a Safari-style placeholder tab right inside your original window and **Tab Group** (*"Click in this area to exit full screen"*).
2. Opens only the video in a frameless (`type: "popup"`) window using the **native smooth macOS Space slide animation** (both entering and exiting).
3. Returns the video tab right back into its exact original slot when you press **`Esc`**, press **`F`**, click the placeholder area, click the player's exit-fullscreen button, or press **`⌥ + ⇧ + F`**.

## Security & Privacy Guarantees

- **Zero network requests:** No external fetches, no telemetry, no analytics, no background servers.
- **Why `<all_urls>` content scripts?** Required strictly locally so pressing `F` or clicking the player's native fullscreen button is intercepted on every site, including self-hosted servers like Jellyfin (`http://...`).
- **100% local & native:** Never modifies `Brave Browser.app`, preserving Apple code signing, Widevine DRM, and browser auto-updates.

## Installation (Brave / Chromium)

1. Open `brave://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select `~/Developer/SpaceScreen`
4. Reload any already-open video tabs once (`Cmd + R`).

*(Note: Developer mode stays enabled for unpacked local extensions and does not open any network exposure; disabling it requires publishing as an Unlisted extension on the Chrome Web Store.)*

## Usage

- **Automatic:** Press **`F`** or click the native fullscreen button on any video player.
- **Manual fallback:** Press **`⌥ + ⇧ + F`** (`Alt + Shift + F`) or click the SpaceScreen toolbar icon.
- **Exit:** Click the placeholder tab (*"Click in this area to exit full screen"*), press **`Esc`**, press **`F`**, click the player's exit button, or exit macOS fullscreen.
- Customize the manual shortcut anytime at `brave://extensions/shortcuts`.

## License

MIT
