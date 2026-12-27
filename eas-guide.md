# EAS Build Guide

## 1. Install and Log In

```bash
npm install -g eas-cli
eas login
```

## 2. Check Project Link

```bash
eas whoami
eas project:info
```

Only run `eas build:configure` if you ever need to recreate `eas.json`. This project is already linked in `app.json`.

## 3. Build Commands

Preview APK (internal testing):

```bash
eas build --platform android --profile preview
```

Development client APK:

```bash
eas build --platform android --profile development
```

Production build (AAB, auto-increments version):

```bash
eas build --platform android --profile production
```

Run locally instead of in the cloud (requires Android SDK / Docker):

```bash
eas build --platform android --profile preview --local
```

## 4. Check Status and Download

```bash
eas build:list --platform android --limit 5
eas build:view <BUILD_ID>
```

## 5. Submit to Play Store (Production)

Requires a local `./google-services.json` (do not commit it):

```bash
eas submit --platform android --profile production
```

## Build Profiles (`eas.json`)

- `preview`: internal APK using Node `22.14.0`
- `development`: internal dev client APK using Node `22.14.0`
- `production`: Play Store build with `autoIncrement: true` using Node `22.14.0`
