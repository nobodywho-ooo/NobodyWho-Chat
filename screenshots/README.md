# Store screenshots and store texts

Store screenshots without downloading any model: a **demo mode** fills the app
with fake conversations and fake installed models. Each scene is opened on a
simulator / emulator, captured, then placed in a device frame under a title on
a gradient.

```
make screenshots           # everything: iOS + Android, every device and language
make screenshots-ios       # iPhone Air, iPad 13", iPhone Duo
make screenshots-android   # Pixel
```

Each one builds the app, captures (→ `screenshots/raw/<device>/<locale>/<scene>.png`)
and composes (→ `screenshots/output/<device>/<locale>/<n>_<scene>.png`). Unfold
the iPhone Duo simulator first.

The steps on their own, for a partial run:

```
make screenshots-ios-build        # Release .app for the simulator
make screenshots-android-build    # Release .apk
make screenshots-capture          # every device, or narrow it down with ARGS
make screenshots-compose          # reuses raw/: enough after editing titles or config.json
```

Narrow any of them down with `ARGS`, e.g.
`make screenshots-ios ARGS="--locales fr es --scenes web"` or
`make screenshots-capture ARGS="--devices iphone-air --locales fr"`.

With [Maestro](https://maestro.dev) installed, `capture.py` launches each
scene through `.maestro/screenshot-scene.yaml`; without it, directly
(`simctl launch` / `adb am start`) with the same arguments. On iOS it then
waits for the app's ready signal (demo mode writes `Documents/demo-ready` once
the scene is on screen) plus 3 s for images and the catalogue. On Android,
whose release app files can't be read, it waits a fixed `--wait` (12 s; 2.5×
that for the first shot after an install).

Requirements: Xcode, the Android SDK for the Pixel, Pillow
(`python3 -m pip install -r screenshots/requirements.txt`), Maestro optional.

## Scenes

In store order:

| # | Scene    | Opens on                                  | Chat model (header)                                 |
| - | -------- | ----------------------------------------- | --------------------------------------------------- |
| 1 | `chat`   | the Zanzibar conversation                 | LFM3 1.7B                                           |
| 2 | `models` | the Models screen (live catalogue v1.5.0) | –                                                   |
| 3 | `image`  | the Nyhavn photo conversation             | Qwen3.5 800M                                        |
| 4 | `web`    | the Anthropic IPO search, steps expanded  | Apple Intelligence 20B (iOS), Gemma 4 E2B (Android) |
| 5 | `voice`  | the voice assistant, "Tap to speak"       | –                                                   |

The Models screen downloads the real catalogue, so the simulator needs a
network connection. Demo mode shows LFM3, Qwen3.5 800M, Supertonic 3,
Whisper Base, Silero VAD and EmbeddingGemma 2 as installed (entries copied
from the catalogue into `app/services/demo/fixtures/models.json`).

## What to edit

| What                                    | Where                                                           |
| --------------------------------------- | --------------------------------------------------------------- |
| Conversation texts, per language        | `app/services/demo/fixtures/<lang>.json`                        |
| Installed models / model per scene      | `app/services/demo/demoMode.ts`                                 |
| Photo of the `image` conversation       | `screenshots/fixtures/photo.jpg`, then `make screenshots-replace-chat-photo` |
| Title above each screenshot             | `screenshots/captions/<lang>.json`                              |
| Devices, sizes, frames, gradients, font | `screenshots/config.json`                                       |

Fixtures and the photo are bundled into the app: after editing them, run the
full command again (`make screenshots-ios`, which rebuilds). Captions and config
only need `make screenshots-compose`.

In a fixture, each conversation scene (`chat`, `image`, `web`) is one
conversation:

- `thinking` on an assistant message fills the "Thoughts" block.
- `webSources` + `webSearchMs` show the web search block: one row per source,
  in order, after "Deciding what to search for" and "Searching “<query>”" (the
  source's `query`). The answer names them as `Source 1`, `Source 2` (or `[1]`)
  by their `sourceNumber`, and the most cited one gets the pill under the
  answer. Keep the word "Source" in every language: that is what the app
  matches.
- `"image": true` on a user message attaches the demo photo.
- `history` only fills the conversation list (sidebar on iPad / iPhone Duo).

Titles: `\n` breaks the line, `<b>…</b>` is bold (it may span lines).
Backgrounds alternate in scene order through `style.backgrounds` in
`config.json`: white → `#F1C4B1` with dark text, then `#B44618` → `#EBEFF4` with
white text.

## How demo mode works

`app/services/demo` switches on at launch when the app gets the launch
arguments `demoScene` and `demoLocale`, **and only on a simulator or
emulator**, so real users can never hit it. It then inserts the models above
(their engines load nothing: `DemoChatEngine` answers any new message with the
fixture's `cannedReply`), replaces the conversations,
writes the photo, sets the app language, and opens the scene. Every other
conversation on the simulator is deleted, so the list only shows the
fixtures. The sidebar (iPad, iPhone Duo) starts closed, except on the Models
screen.

A relaunch without arguments keeps the demo running (no re-seed). To leave
demo mode, erase the app (`xcrun simctl uninstall booted ai.nobodywho.mobile`).

On iOS the arguments are read from `NSUserDefaults` (launch arguments land in
it); on Android `MainActivity` copies the `demo*` intent extras to
`demo-launch.json`, which JS reads once.

To open a scene by hand:

```
xcrun simctl launch booted ai.nobodywho.mobile -demoScene web -demoLocale fr -AppleLanguages "(fr)"
adb shell am start -n ai.nobodywho.mobile/.MainActivity --es demoScene web --es demoLocale fr
```

## Devices

| Key          | Device                          | Output                  | Store slot         |
| ------------ | ------------------------------- | ----------------------- | ------------------ |
| `iphone-air` | iPhone Air simulator            | 1206 × 2622             | iPhone 6.1" / 6.3" |
| `ipad-13`    | iPad Pro 13-inch (M5) simulator | 2064 × 2752             | iPad 12.9" / 13"   |
| `iphone-duo` | iPhone Duo simulator, unfolded  | 2853 × 2007 (landscape) | iPhone Duo         |
| `pixel`      | AVD `Pixel_9_Pro_3`             | 1440 × 2560             | Play phone (9:16)  |

The iPhone Duo is captured from its inner screen (`"display": "inner"`), so
unfold the simulator before the run: open, its inner screen is landscape and
shows the sidebar. The cover screen (1398 × 2034) is the other accepted size:
set `"display": "cover"`, fold it, and change the canvas.

The status bar is set to 9:41, full battery and signal (`simctl status_bar` on
iOS, System UI demo mode on Android). The clock follows the simulator's
region format, so it can read "09.41".

## Frames

`compose.py` draws the frames (rounded bezel, metal rim, Dynamic Island or
camera hole), so no assets are needed. To use real device art instead (Apple's
product bezels from developer.apple.com/design/resources, Google's Pixel
frames), save the PNG with a transparent screen under `screenshots/frames/` and
set it on the device in `config.json`:

```json
"frame": { "image": "frames/iphone-air.png", "screen": [x, y, width, height] }
```

`screen` is the screen rectangle inside that PNG, in pixels.

## Store texts

In fastlane's layout, so `fastlane deliver` / `fastlane supply` can upload
them:

| Store       | Folder                                | Files                                                                           |
| ----------- | ------------------------------------- | ------------------------------------------------------------------------------- |
| App Store   | `fastlane/metadata/<locale>/`         | `promotional_text.txt`, `description.txt`, `keywords.txt`, `release_notes.txt`  |
| Google Play | `fastlane/metadata/android/<locale>/` | `full_description.txt`, `short_description.txt`, `changelogs/<versionCode>.txt` |

English (`en-US`) is the source. Edit it, then have the other locales
(`da`/`da-DK`, `fr-FR`, `es-ES`, `pt-PT`) translated to match. F-Droid reads
the same Android folder. Check the stores' length limits with:

```
python3 screenshots/scripts/check_store_text.py
```

The screenshots in `output/` are plain PNGs per device and language: drag them
into App Store Connect / Play Console, or copy them into fastlane's
`screenshots/` folders to upload them with the texts.
