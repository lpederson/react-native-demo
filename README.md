This is a new [**React Native**](https://reactnative.dev) project, bootstrapped using [`@react-native-community/cli`](https://github.com/react-native-community/cli).

# Getting Started

> **Note**: Make sure you have completed the [Set Up Your Environment](https://reactnative.dev/docs/set-up-your-environment) guide before proceeding.

## Step 1: Start Metro

First, you will need to run **Metro**, the JavaScript build tool for React Native.

To start the Metro dev server, run the following command from the root of your React Native project:

```sh
# Using npm
npm start

# OR using Yarn
yarn start
```

## Step 2: Build and run your app

With Metro running, open a new terminal window/pane from the root of your React Native project, and use one of the following commands to build and run your Android or iOS app:

### Android

```sh
# Using npm
npm run android

# OR using Yarn
yarn android
```

### iOS

For iOS, remember to install CocoaPods dependencies (this only needs to be run on first clone or after updating native deps).

The first time you create a new project, run the Ruby bundler to install CocoaPods itself:

```sh
bundle install
```

Then, and every time you update your native dependencies, run:

```sh
bundle exec pod install
```

For more information, please visit [CocoaPods Getting Started guide](https://guides.cocoapods.org/using/getting-started.html).

```sh
# Using npm
npm run ios

# OR using Yarn
yarn ios
```

If everything is set up correctly, you should see your new app running in the Android Emulator, iOS Simulator, or your connected device.

This is one way to run your app — you can also build it directly from Android Studio or Xcode.

## Step 3: Modify your app

Now that you have successfully run the app, let's make changes!

Open `App.tsx` in your text editor of choice and make some changes. When you save, your app will automatically update and reflect these changes — this is powered by [Fast Refresh](https://reactnative.dev/docs/fast-refresh).

When you want to forcefully reload, for example to reset the state of your app, you can perform a full reload:

- **Android**: Press the <kbd>R</kbd> key twice or select **"Reload"** from the **Dev Menu**, accessed via <kbd>Ctrl</kbd> + <kbd>M</kbd> (Windows/Linux) or <kbd>Cmd ⌘</kbd> + <kbd>M</kbd> (macOS).
- **iOS**: Press <kbd>R</kbd> in iOS Simulator.

## Congratulations! :tada:

You've successfully run and modified your React Native App. :partying_face:

### Now what?

- If you want to add this new React Native code to an existing application, check out the [Integration guide](https://reactnative.dev/docs/integration-with-existing-apps).
- If you're curious to learn more about React Native, check out the [docs](https://reactnative.dev/docs/getting-started).

# Troubleshooting

If you're having issues getting the above steps to work, see the [Troubleshooting](https://reactnative.dev/docs/troubleshooting) page.

# Learn More

To learn more about React Native, take a look at the following resources:

- [React Native Website](https://reactnative.dev) - learn more about React Native.
- [Getting Started](https://reactnative.dev/docs/environment-setup) - an **overview** of React Native and how setup your environment.
- [Learn the Basics](https://reactnative.dev/docs/getting-started) - a **guided tour** of the React Native **basics**.
- [Blog](https://reactnative.dev/blog) - read the latest official React Native **Blog** posts.
- [`@facebook/react-native`](https://github.com/facebook/react-native) - the Open Source; GitHub **repository** for React Native.

# Shared lists

The **Lists** card on the dashboard opens your lists (groceries, hardware store, …), shared live with the people you invite. The server is the Cloudflare Worker in `worker/`; see [worker/README.md](worker/README.md) to deploy it.

```sh
cd worker && cp .dev.vars.example .dev.vars   # once; fill in the random values
npm run dev                                   # http://localhost:8787
```

- **Sign-in:** with an email address or a mobile number (with its country code). The server sends a six-digit code by email (Resend) or SMS (Twilio). New accounts are asked for a name. The session is kept in the iOS Keychain or Android Keystore. Sign out under **Profile → Account**.
- **Local server:** `npm run dev` in `worker/` sends nothing: the code shows on the sign-in screen and in the terminal. Its accounts and lists are separate from the live ones.
- **Sync servers** (`src/grocery/config.ts`): release builds always use the live Worker. Debug builds start on Local and can switch under **Profile → Developer · Sync server**. Each server has its own sign-in, and each account its own cached lists and offline changes on the phone.
- On Local, the iOS simulator connects to `localhost` and the Android emulator to `10.0.2.2`. For a physical phone, use your computer's LAN address in `config.ts`.
- **Lists:** type a name and tap Create; you own it. Rename a list by tapping its title inside the list, or in **Edit**. Tap **Edit** to reorder lists with ↑/↓ or **Sort A–Z** (the order is yours alone), and to delete the lists you own or leave the ones shared with you. A deleted list disappears for everyone, but its items and history stay on the server for audit.
- **Sharing:** in a list, tap **Share** and enter someone's email or number. If they already have an account, they see the list at once; otherwise when they first sign in with that address. No message is sent to them. Anyone on a list can invite; only the owner can remove people.
- **Items:** outside shopping mode, tap an item to fix its name, or long-press to select items and delete several at once.
- **Voice:** in a list, tap the mic and speak ("milk, eggs and bread"). The text fills the box as "milk, eggs, bread", so you can fix mistakes before tapping Add.
- **Shopping mode** (per list): tap *Start shopping*, then tap items as they go in the cart (they disappear for everyone). Tap *Done shopping* to save them to that list's **History**, grouped by date, with times shown when a date has more than one trip. Each trip shows 3 items; tap it for all of them. **History** on the Lists screen shows every list's trips together. The list's owner, or whoever did the shopping, can delete a trip or long-press its items to delete some; they disappear for everyone but stay on the server for audit.
- **Profile** (👤 on the dashboard): your name, your account, and light, dark or system appearance.
- Changes made offline are queued on the phone and sent when it reconnects.
- Lists from before sign-in have no owner; give them to your account with `/admin/claim` (see the worker README). The old Node server's data is kept in `server/data/`.
- Tests: `npm test` here; `npm test` in `worker/` for the server. `npm run test:coverage` adds a coverage report (`coverage/lcov-report/index.html`) and fails if coverage drops below 80% (statements, branches, functions or lines; set in `jest.config.js`).
- CI (GitHub Actions) runs these on every push to main and on pull requests. Each run's summary page shows a coverage table, and the full report is attached as the `coverage-report` artifact.
