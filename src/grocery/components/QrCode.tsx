import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * Which modules of the QR code for `text` are dark, row by row, as runs:
 * [dark?, length] pairs, so a row is a few boxes rather than one per module.
 */
export function qrRows(text: string): [boolean, number][][] {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const size = code.getModuleCount();
  const rows: [boolean, number][][] = [];
  for (let row = 0; row < size; row++) {
    const runs: [boolean, number][] = [];
    for (let col = 0; col < size; col++) {
      const dark = code.isDark(row, col);
      const last = runs[runs.length - 1];
      if (last && last[0] === dark) {
        last[1]++;
      } else {
        runs.push([dark, 1]);
      }
    }
    rows.push(runs);
  }
  return rows;
}

/** A QR code, always black on white (with a quiet zone) so cameras read it. */
export default function QrCode({
  value,
  size = 220,
  label,
}: {
  value: string;
  size?: number;
  label: string;
}) {
  const rows = useMemo(() => qrRows(value), [value]);
  // Four modules of white around it, as the standard asks.
  const cell = Math.floor(size / (rows.length + 8));
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[styles.code, { padding: cell * 4 }]}
    >
      {rows.map((runs, row) => (
        <View key={row} style={[styles.row, { height: cell }]}>
          {runs.map(([dark, length], index) => (
            <View
              key={index}
              style={[
                dark ? styles.dark : styles.light,
                { width: cell * length },
              ]}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  code: { backgroundColor: '#fff', alignSelf: 'center' },
  row: { flexDirection: 'row' },
  dark: { backgroundColor: '#000' },
  light: { backgroundColor: '#fff' },
});
