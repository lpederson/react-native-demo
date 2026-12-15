import { useColorScheme } from 'react-native';

const light = {
  background: '#f2f2f7',
  card: '#fff',
  text: '#000',
  muted: '#888',
  border: '#d1d1d6',
  accent: '#007aff',
  accentText: '#fff',
  shopping: '#34c759',
  danger: '#ff3b30',
};

const dark: typeof light = {
  background: '#000',
  card: '#1c1c1e',
  text: '#fff',
  muted: '#8e8e93',
  border: '#38383a',
  accent: '#0a84ff',
  accentText: '#fff',
  shopping: '#30d158',
  danger: '#ff453a',
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}
