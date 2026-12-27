# SaveGrab Setup

## Prerequisites

- Node.js 22+ (recommended for EAS builds and running tests with `--experimental-strip-types`)
- npm
- Android Studio / Android SDK (for running on an emulator or building locally)
- Expo CLI / EAS CLI (optional, for cloud APK builds)

## Install Dependencies

```bash
npm install
```

## Run Tests

```bash
npm test
```

Runs the unit tests in `tests/` (`instagram.test.mjs` and `youtube.test.mjs`).

## Run the App

Start the Metro bundler:

```bash
npm start
```

Run on Android:

```bash
npm run build:android
```

You can also start directly on a target:

```bash
npm run android
npm run ios
npm run web
```

## Notes

- Generated folders (`node_modules/`, `.expo/`, `dist/`, `android/`) are ignored in `.gitignore` and do not need to be committed.
