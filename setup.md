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

The repo includes `.npmrc` with `legacy-peer-deps=true`, so a plain `npm install` handles peer dependencies automatically.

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

Run on Android (required for the local `modules/youtube-media` native module):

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

- Because this project includes a local Expo native module (`modules/youtube-media`), YouTube features require a development build or APK rather than Expo Go.
- Generated folders (`node_modules/`, `.expo/`, `dist/`, `android/`) are ignored in `.gitignore` and do not need to be committed.
