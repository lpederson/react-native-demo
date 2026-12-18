/**
 * @format
 */

import { useEffect, useState } from 'react';
import { StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from './src/auth/AuthContext';
import DashboardScreen from './src/screens/DashboardScreen';
import ListsScreen from './src/screens/ListsScreen';
import HelloWorldScreen from './src/screens/HelloWorldScreen';
import { loadServerTarget } from './src/grocery/config';
import ProfileScreen from './src/screens/ProfileScreen';
import { checkAndMarkFirstLaunch } from './src/storage/launchState';
import {
  applyThemePreference,
  loadThemePreference,
} from './src/storage/themePreference';

type Screen = 'loading' | 'hello' | 'dashboard' | 'lists' | 'profile';

function App() {
  const isDarkMode = useColorScheme() === 'dark';
  // Decided once per app start: the hello screen shows on the first launch
  // only, until "Get started"; later launches open on the dashboard.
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
      .then(checkAndMarkFirstLaunch)
      .then(isFirstLaunch => setScreen(isFirstLaunch ? 'hello' : 'dashboard'))
      .catch(error => {
        console.warn('Could not read launch state', error);
        setScreen('dashboard');
      });
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      {screen === 'hello' && (
        <HelloWorldScreen onContinue={() => setScreen('dashboard')} />
      )}
      {screen !== 'hello' && screen !== 'loading' && (
        // Mounted after the server choice is read, so it loads the right
        // account; kept across screens so the session is read once.
        <AuthProvider>
          {screen === 'dashboard' && (
            <DashboardScreen
              onOpenLists={() => setScreen('lists')}
              onOpenProfile={() => setScreen('profile')}
            />
          )}
          {screen === 'lists' && (
            <ListsScreen onBack={() => setScreen('dashboard')} />
          )}
          {screen === 'profile' && (
            <ProfileScreen onBack={() => setScreen('dashboard')} />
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
