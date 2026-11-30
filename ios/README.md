# TodooCard for iOS

An early native iOS companion for preparing and sending six-color images to TodooCard e-paper cards.

## Current scope

- SwiftUI workspace with card tabs and a photo preview.
- System photo picker; selecting a photo never starts a transfer automatically.
- CoreBluetooth device discovery, connection and the prepared D transfer flow (`FEF0/FEF1/FEF2`, with `FDF0/FDF1/FDF2` fallback).
- Six-color palette conversion, panel orientation and QuickLZ 1.5 L3 payload generation shared in the `TodooCardCore` package.
- GitHub Actions builds and runs the core fixture tests on macOS.

This is an initial iOS foundation, not feature parity with Android yet. iOS does not expose the BLE MAC address; the app identifies peripherals by CoreBluetooth UUID/name. Cloud-backed cards, plans, widgets, background scheduled Bluetooth transfer, and TestFlight signing/upload are not included yet. iOS suspends ordinary apps in the background, so scheduled BLE sends cannot be promised while the app is suspended.

## Build

Install Xcode and XcodeGen on macOS, then run:

```sh
cd ios
xcodegen generate
xcodebuild build -project TodooCard.xcodeproj -scheme TodooCard -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO
```

To distribute through TestFlight, configure the app's signing team and App Store Connect record in Xcode. Never commit Apple signing certificates, private keys, or app-specific passwords.
