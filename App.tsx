/**
 * @format
 */

import { useEffect, useState } from 'react';
import { StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import DashboardScreen from './src/screens/DashboardScreen';
import HelloWorldScreen from './src/screens/HelloWorldScreen';
import { checkAndMarkFirstLaunch } from './src/storage/launchState';

type InitialScreen = 'loading' | 'hello' | 'dashboard';

function App() {
  const isDarkMode = useColorScheme() === 'dark';
  // Decided once per app start, so the hello screen stays up for the whole
  // first session and the dashboard shows from the next launch onwards.
  const [screen, setScreen] = useState<InitialScreen>('loading');

  useEffect(() => {
    checkAndMarkFirstLaunch()
      .then(isFirstLaunch => setScreen(isFirstLaunch ? 'hello' : 'dashboard'))
      .catch(error => {
        console.warn('Could not read launch state', error);
        setScreen('dashboard');
      });
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      {screen === 'hello' && <HelloWorldScreen />}
      {screen === 'dashboard' && <DashboardScreen />}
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
