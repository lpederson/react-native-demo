import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { GroceryList } from '../core/types';
import { formatDay, localDateKey } from '../historyGroups';
import { itemLabel } from '../parseInput';
import { searchLists } from '../search';
import { useColors } from '../../theme';

/**
 * Finds items on every list: what is waiting to be bought, and when other
 * things were last bought. Tap a result to open its list.
 */
export default function SearchView({
  lists,
  onOpenList,
}: {
  lists: GroceryList[];
  onOpenList: (listId: string) => void;
}) {
  const colors = useColors();
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchLists(lists, query), [lists, query]);

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <TextInput
        accessibilityLabel="Search all lists"
        value={query}
        onChangeText={setQuery}
        placeholder="Search all lists, e.g. milk"
        placeholderTextColor={colors.muted}
        autoFocus
        autoCorrect={false}
        returnKeyType="search"
        clearButtonMode="while-editing"
        style={[
          styles.input,
          { color: colors.text, backgroundColor: colors.card },
        ]}
      />
      {query.trim() !== '' && results.length === 0 && (
        <Text style={[styles.empty, { color: colors.muted }]}>
          Nothing on your lists or in their history matches “{query.trim()}”.
        </Text>
      )}
      {results.length > 0 && (
        <View style={[styles.group, { backgroundColor: colors.card }]}>
          {results.map((result, index) => {
            const where = result.status.waiting
              ? `To buy on ${result.listName}`
              : `Bought ${formatDay(localDateKey(result.status.boughtAt))} · ${
                  result.listName
                }`;
            return (
              <Pressable
                key={result.key}
                accessibilityRole="button"
                accessibilityHint={`Opens ${result.listName}`}
                onPress={() => onOpenList(result.listId)}
                style={({ pressed }) => [
                  styles.row,
                  index > 0 && {
                    borderTopColor: colors.border,
                    borderTopWidth: StyleSheet.hairlineWidth,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.name, { color: colors.text }]}>
                  {itemLabel(result)}
                </Text>
                {result.note ? (
                  <Text style={[styles.note, { color: colors.text }]}>
                    {result.note}
                  </Text>
                ) : null}
                <Text
                  style={[
                    styles.meta,
                    {
                      color: result.status.waiting
                        ? colors.accent
                        : colors.muted,
                    },
                  ]}
                >
                  {where}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  input: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    fontSize: 17,
  },
  empty: { marginTop: 24, fontSize: 15, textAlign: 'center' },
  group: { marginTop: 16, borderRadius: 10, overflow: 'hidden' },
  row: { paddingHorizontal: 16, paddingVertical: 12 },
  pressed: { opacity: 0.5 },
  name: { fontSize: 17 },
  note: { marginTop: 2, fontSize: 14, fontStyle: 'italic' },
  meta: { marginTop: 2, fontSize: 13 },
});
