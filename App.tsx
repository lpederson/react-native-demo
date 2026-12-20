/**
 * @format
 */

import { useEffect, useState } from 'react';
import {
  Linking,
  StatusBar,
  StyleSheet,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from './src/auth/AuthContext';
import ListsScreen from './src/screens/ListsScreen';
import { loadServerTarget } from './src/grocery/config';
import { joinCodeFrom, setPendingJoin } from './src/grocery/pendingJoin';
import ProfileScreen from './src/screens/ProfileScreen';
import WelcomeScreen from './src/screens/WelcomeScreen';
import { loadGroupingPreference } from './src/storage/groupingPreference';
import { loadVoicePreference } from './src/storage/voicePreference';
import { checkAndMarkFirstLaunch } from './src/storage/launchState';
import {
  applyThemePreference,
  loadThemePreference,
} from './src/storage/themePreference';

type Screen = 'loading' | 'welcome' | 'lists' | 'profile';

function App() {
  const isDarkMode = useColorScheme() === 'dark';
  // Decided once per app start: the welcome screen shows on the first launch
  // only, until "Get started"; later launches open on the lists.
  const [screen, setScreen] = useState<Screen>('loading');

  useEffect(() => {
    // Apply the saved light/dark choice before the first screen shows, so
    // it does not flash in the system scheme.
    loadThemePreference()
      .then(applyThemePreference)
      .catch(error => console.warn('Could not read appearance setting', error))
      // Which sync server the lists use (switchable in debug builds).
      .then(loadServerTarget)
      .catch(error => console.warn('Could not read sync server setting', error))
      .then(loadGroupingPreference)
      .catch(error => console.warn('Could not read grouping setting', error))
      .then(loadVoicePreference)
      .catch(error => console.warn('Could not read voice setting', error))
      .then(checkAndMarkFirstLaunch)
      .then(isFirstLaunch => setScreen(isFirstLaunch ? 'welcome' : 'lists'))
      .catch(error => {
        console.warn('Could not read launch state', error);
        setScreen('lists');
      });
  }, []);

  // Invite links (shoplist://join/CODE): the lists join once signed in.
  useEffect(() => {
    const open = (url: string | null | undefined) => {
      const code = joinCodeFrom(url);
      if (code) {
        setPendingJoin(code);
        setScreen(current => (current === 'profile' ? 'lists' : current));
      }
    };
    Linking.getInitialURL()
      .then(open)
      .catch(() => {});
    const subscription = Linking.addEventListener('url', event =>
      open(event.url),
    );
    return () => subscription.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      {screen === 'welcome' && (
        <WelcomeScreen onContinue={() => setScreen('lists')} />
      )}
      {(screen === 'lists' || screen === 'profile') && (
        // Mounted after the server choice is read, so it loads the right
        // account; kept across screens so the session is read once.
        <AuthProvider>
          {screen === 'lists' && (
            <ListsScreen onOpenProfile={() => setScreen('profile')} />
          )}
          {screen === 'profile' && (
            <ProfileScreen onBack={() => setScreen('lists')} />
          )}
        </AuthProvider>
      )}
      {screen === 'loading' && (
        <View
          style={[styles.fill, isDarkMode ? styles.darkBg : styles.lightBg]}
        />
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  lightBg: { backgroundColor: '#fff' },
  darkBg: { backgroundColor: '#000' },
});

export default App;
