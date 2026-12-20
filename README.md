# Shoplist

Shared shopping lists, live for everyone on them. A [**React Native**](https://reactnative.dev) app, bootstrapped using [`@react-native-community/cli`](https://github.com/react-native-community/cli), with a sync server on Cloudflare in `worker/`.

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

# Android builds

The **Android build** workflow (GitHub Actions) builds a release APK to install on a phone.

- **Releases:** push a version tag and the APK is published as a [GitHub Release](../../releases), with notes generated from the commits since the last one. A tag with a suffix, such as `v1.1.0-beta.1`, makes a pre-release.

  ```sh
  git tag v1.0.0 && git push origin v1.0.0
  ```

  To install, open the release on an Android phone (signed in to GitHub, as the repo is private) and tap the APK.
- **Test builds:** **Run workflow** on the Actions tab builds without a release; the APK is attached to the run as `android-1.0.<run>` for 30 days.

The version code is the run number, so each build installs over the last. The version name is the tag without its `v` (`v1.0.0` → 1.0.0), or `1.0.<run>` for test builds.

## Release key (once)

Until the release key is set up, builds are signed with the debug key: they install fine, but Google Play will not take them. To set it up:

1. Create the key, somewhere outside this repo, and choose a strong password:

   ```sh
   keytool -genkeypair -v -storetype PKCS12 -keystore lists-release.keystore \
     -alias lists -keyalg RSA -keysize 2048 -validity 10000
   ```

2. **Back up the keystore file and its password** (a password manager is a good place). If they are lost, the app on Google Play can no longer be updated, unless Play App Signing is on and Google resets the upload key.
3. Add four repository secrets (GitHub → Settings → Secrets and variables → Actions):

   | Secret | Value |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | output of `base64 -i lists-release.keystore` |
   | `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
   | `ANDROID_KEY_ALIAS` | `lists` |
   | `ANDROID_KEY_PASSWORD` | the key password (with PKCS12, the same as the keystore password) |

To sign release builds on your own machine too, put `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` in `~/.gradle/gradle.properties` (never in this repo).

# Shared lists

The app opens on your **lists** (groceries, hardware store, …), shared live with the people you invite. The server is the Cloudflare Worker in `worker/`; see [worker/README.md](worker/README.md) to deploy it.

```sh
cd worker && cp .dev.vars.example .dev.vars   # once; fill in the random values
npm run dev                                   # http://localhost:8787
```

- **Sign-in:** with an email address; the server sends a six-digit code by email (Resend). Sign-in by mobile number (SMS through Twilio) is built but switched off for now: see `PHONE_SIGN_IN` in the [worker README](worker/README.md). New accounts are asked for a name. The session is kept in the iOS Keychain or Android Keystore. Sign out under **Profile → Account**.
- **Local server:** `npm run dev` in `worker/` sends nothing: the code shows on the sign-in screen and in the terminal. Its accounts and lists are separate from the live ones.
- **Sync servers** (`src/grocery/config.ts`): release builds always use the live Worker. Debug builds start on Local and can switch under **Profile → Developer · Sync server**. Each server has its own sign-in, and each account its own cached lists and offline changes on the phone.
- On Local, the iOS simulator connects to `localhost` and the Android emulator to `10.0.2.2`. For a physical phone, use your computer's LAN address in `config.ts`.
- **Templates:** **Start from a template** under the new-list box makes a list with its items ready: weekly shop, party, barbecue, baking, camping, beach day, first aid kit or new home. Or copy one of your lists (what it is waiting for, and its staples).
- **Search:** **Search** on the Lists screen finds items on every list: what is waiting to be bought, then when other things were last bought. Tap a result to open its list.
- **Lists:** pick a type (🛒 Grocery, the default; 🔨 Hardware, 💊 Pharmacy, 👕 Clothing, 🎁 Gifts or 📝 Other), type a name and tap Create; you own it. Change a list's type in **Edit** by tapping its icon. Rename a list by tapping its title inside the list, or in **Edit**. Tap **Edit** to reorder lists with ↑/↓ or **Sort A–Z** (the order is yours alone), and to delete the lists you own or leave the ones shared with you. A deleted list disappears for everyone, but its items and history stay on the server for audit.
- **Sharing:** in a list, tap **Share** and enter someone's email or number. If they already have an account, they see the list at once; otherwise when they first sign in with that address. No message is sent to them. Or tap **Make an invite link**: show its QR code, or **Share link**. Anyone who opens it (and signs in) joins, for 14 days; there is one link per list at a time, and making a new one, or **Turn off link**, stops the old one. Anyone on a list can invite; only the owner can remove people.
- **Sections** (grocery lists only): items are grouped by store section (produce, dairy, frozen, …), guessed from their names, with the sections in the order this list's past trips went through the store. Drag an item by its ≡ handle into another section (while dragging, empty sections appear at the bottom to drop into), or pick one in the item editor. It changes for everyone, and that name goes to the same section next time it is added to this list. Turn grouping off for one list with its **Group by section** switch (for everyone on it), or for every list on your phone in **Profile → Lists**.
- **Items:** outside shopping mode, tap an item to edit its name, quantity, note, price and section. Drag an item by its ≡ handle to put it in another place in its section (or the list); the list scrolls when you hold it near the top or bottom.
- **Prices:** an item's price shows on its row, with the total to buy under the list (and what is in your cart while shopping). Prices go into the history with the trip.
- **Staples:** turn on **Staple on this list** in the item editor for things the list always needs (🔁 on the row). **🔁 Staples (n)** under the add box then adds the ones not on the list with one tap.
- **I'll get it:** in the item editor, tap **🙋 I'll get it** so everyone sees the item is yours to buy. Whoever claimed it, or the list's owner, can free it up. Long-press to select items, then **Delete** them or **Move** them to another list (or a new one); who added each item is kept. Deleting and moving can be undone for 5 seconds from the bar at the bottom.
- **Typing:** each word is an item: "milk eggs bread" adds three. Commas, semicolons and new lines separate items too. A number goes with the word after it: "2 milk", "3 cans of beans", "2lb apples"; "milk x2" works too.
- **Suggestions:** with the box empty, **Buy again** offers what you buy most often (from the history of every list of the same type); while typing, past items that match. Tap one to add it.
- **Duplicates:** a name already on the list is not added again, and the app says so.
- **Voice:** in a list, tap the mic and speak ("milk, eggs and bread"). The box shows what was heard as "milk, eggs, bread", and the items are added after each pause on Android, or when you tap the stop button on iOS. To wait longer, choose **Profile → Voice input**: add after 1, 2, 3 or 5 seconds of quiet (phrases said in between are joined), or only when you tap stop. The mic keeps listening until you tap stop (or after a minute without speech). Spoken items keep their spaces ("ice cream" stays one item), and quantities can be said too ("two bags of rice"); spoken "and" splits names, so rename "mac and cheese" afterwards.
- **Shopping mode** (per list): tap *Start shopping*, then tap items as they go in the cart (they disappear for everyone). Everyone else on the list sees "🛒 Sam is shopping" on the list and on the Lists screen until you finish. Tap *Done shopping* to save them to that list's **History**, grouped by date, with times shown when a date has more than one trip. Each trip shows 3 items; tap it for all of them. **History** on the Lists screen shows every list's trips together. The list's owner, or whoever did the shopping, can delete a trip or long-press its items to delete some; they disappear for everyone but stay on the server for audit.
- **Profile** (top right of the lists): your name, your account, and light, dark or system appearance. **Delete account** removes you from every list (lists only you were on are deleted), signs you out, and removes your sign-in data; what you added or bought stays on shared lists under "Former member".
- Changes made offline are queued on the phone and sent when it reconnects.
- Lists from before sign-in have no owner; give them to your account with `/admin/claim` (see the worker README). The old Node server's data is kept in `server/data/`.
- Tests: `npm test` here; `npm test` in `worker/` for the server. `npm run test:coverage` adds a coverage report (`coverage/lcov-report/index.html`) and fails if coverage drops below 80% (statements, branches, functions or lines; set in `jest.config.js`).
- CI (GitHub Actions) runs these on every push to main and on pull requests. Each run's summary page shows a coverage table, and the full report is attached as the `coverage-report` artifact.
