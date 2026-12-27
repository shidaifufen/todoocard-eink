# TodooCard iOS

Native SwiftUI client for preparing, editing, and sending six-color cards to TodooCard e-paper hardware.

## Included

- Card library with add, remove, search, reorder, local persistence, manual text editing, and GitHub/raw JSON import.
- Daily quote, poem, weather, history, Chinese holiday countdown, English vocabulary, music, movie, series, manga, photo, todo, and custom cards.
- Manual online refresh, multi-source fallback, per-category provider selection, and local cached content.
- iOS Photos picker, image crop zoom/pan, exposure/contrast/saturation, speckle snap, full card preview, and manual send.
- iOS share extension for importing images from other apps, plus a random-card home-screen widget that opens the app and attempts the configured foreground push.
- Cloud template import with editable custom fields, configurable card nodes, and user-defined HTTPS JSON feeds with field bindings.
- Official layouts use a three-level picker for card type, style branch, and pinned version from the shared public catalog. The chosen release can be previewed and imported as a local copy.
- CoreBluetooth discovery, secure connection check, D-profile transfer, block acknowledgements, transfer progress, and failure/success history.
- Fixed-time plans with category selection, random selection, weekday selection, local reminders, and foreground execution. iOS cannot guarantee scheduled Bluetooth sends while the app is suspended; reminders open the app for the transfer.
- System/light/dark appearance, default card selection, and local settings.
- Shared Swift core for six-color mapping, panel orientation, QuickLZ 1.5 L3, and verified Android golden payload fixtures.

## Build and test

On macOS with Xcode and XcodeGen:

```sh
cd ios
xcodegen generate
swift test --package-path TodooCardCore
xcodebuild build -project TodooCard.xcodeproj -scheme TodooCard -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO
```

GitHub Actions runs the core tests and builds the simulator app on macOS. This repository does not contain Apple signing material. For TestFlight, configure signing, the App Group capability `group.com.shidaifufen.todocard`, and an App Store Connect record in Xcode. Do not commit certificates, private keys, or app-specific passwords.

## Platform notes

CoreBluetooth intentionally displays the OS peripheral identifier/name because iOS does not expose BLE MAC addresses to apps. App Store/TestFlight distribution requires Apple signing and a real-device test; CI simulator success does not verify the physical BLE connection. Background BLE work is opportunistic and cannot provide a guaranteed wall-clock schedule.

