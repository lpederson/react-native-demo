import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ApiError } from '../../auth/api';
import { PHONE_SIGN_IN } from '../config';
import { useColors } from '../../theme';
import type { GroceryList } from '../core/types';

const INVITE_TEXT = PHONE_SIGN_IN
  ? {
      label: 'Email or phone number to invite',
      placeholder: 'Email or +1 555…',
      footnote:
        'They sign in to the app with this email or number to see the list. Nothing is sent to them, so let them know.',
    }
  : {
      label: 'Email address to invite',
      placeholder: 'Email address',
      footnote:
        'They sign in to the app with this email address to see the list. Nothing is sent to them, so let them know.',
    };

interface Props {
  list: GroceryList;
  userId: string;
  connected: boolean;
  /** Resolves with what to tell the user; rejects with an ApiError. */
  onInvite: (contact: string) => Promise<{ joined: boolean }>;
  onRemoveMember: (userId: string) => void;
  onRevokeInvite: (inviteId: string) => void;
  onLeave: () => void;
}

/**
 * Who a list is shared with. Anyone on the list can invite; only the owner
 * can remove people. Invited addresses are only ever shown masked.
 */
export default function ShareView({
  list,
  userId,
  connected,
  onInvite,
  onRemoveMember,
  onRevokeInvite,
  onLeave,
}: Props) {
  const colors = useColors();
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    error: boolean;
  } | null>(null);
  const isOwner = list.ownerId === userId;

  const sendInvite = async () => {
    if (!contact.trim() || busy) {
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const { joined } = await onInvite(contact.trim());
      setContact('');
      setMessage({
        text: joined
          ? 'Added. They can see the list now.'
          : 'Invited. The list appears when they sign in with that address.',
        error: false,
      });
    } catch (error) {
      setMessage({
        text:
          error instanceof ApiError ? error.message : 'Could not send invite.',
        error: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const confirm = (
    title: string,
    body: string,
    action: string,
    run: () => void,
  ) =>
    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      { text: action, style: 'destructive', onPress: run },
    ]);

  const divider = (index: number) =>
    index > 0 && {
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
    };

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[styles.sectionTitle, { color: colors.muted }]}>PEOPLE</Text>
      <View style={[styles.group, { backgroundColor: colors.card }]}>
        {list.members.map((member, index) => (
          <View key={member.id} style={[styles.row, divider(index)]}>
            <Text style={[styles.rowText, { color: colors.text }]}>
              {member.name || 'No name yet'}
              {member.id === userId ? ' (you)' : ''}
            </Text>
            {member.id === list.ownerId ? (
              <Text style={[styles.badge, { color: colors.muted }]}>Owner</Text>
            ) : isOwner ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${member.name}`}
                hitSlop={6}
                onPress={() =>
                  confirm(
                    `Remove ${member.name || 'this person'}?`,
                    'They stop seeing the list. You can invite them again.',
                    'Remove',
                    () => onRemoveMember(member.id),
                  )
                }
              >
                <Text style={[styles.action, { color: colors.danger }]}>
                  Remove
                </Text>
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>

      {list.invites.length > 0 && (
        <>
          <Text style={[styles.sectionTitle, { color: colors.muted }]}>
            INVITED
          </Text>
          <View style={[styles.group, { backgroundColor: colors.card }]}>
            {list.invites.map((invite, index) => (
              <View key={invite.id} style={[styles.row, divider(index)]}>
                <View style={styles.rowText}>
                  <Text style={[styles.inviteHint, { color: colors.text }]}>
                    {invite.hint}
                  </Text>
                  <Text style={[styles.meta, { color: colors.muted }]}>
                    Invited by {invite.by.name || 'someone'} · not signed in yet
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Cancel invite for ${invite.hint}`}
                  hitSlop={6}
                  onPress={() => onRevokeInvite(invite.id)}
                >
                  <Text style={[styles.action, { color: colors.danger }]}>
                    Cancel
                  </Text>
                </Pressable>
              </View>
            ))}
          </View>
        </>
      )}

      <Text style={[styles.sectionTitle, { color: colors.muted }]}>
        INVITE SOMEONE
      </Text>
      <View style={styles.inviteRow}>
        <TextInput
          accessibilityLabel={INVITE_TEXT.label}
          value={contact}
          onChangeText={value => {
            setContact(value);
            setMessage(null);
          }}
          placeholder={INVITE_TEXT.placeholder}
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          returnKeyType="send"
          onSubmitEditing={sendInvite}
          style={[
            styles.input,
            { color: colors.text, backgroundColor: colors.card },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          disabled={!contact.trim() || busy || !connected}
          onPress={sendInvite}
          style={[
            styles.inviteButton,
            { backgroundColor: colors.accent },
            (!contact.trim() || busy || !connected) && styles.disabled,
          ]}
        >
          {busy ? (
            <ActivityIndicator color={colors.accentText} />
          ) : (
            <Text style={[styles.inviteText, { color: colors.accentText }]}>
              Invite
            </Text>
          )}
        </Pressable>
      </View>
      <Text
        accessibilityLiveRegion="polite"
        style={[
          styles.footnote,
          { color: message?.error ? colors.danger : colors.muted },
        ]}
      >
        {message?.text ??
          (connected ? INVITE_TEXT.footnote : 'Inviting needs a connection.')}
      </Text>

      {!isOwner && (
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            confirm(
              `Leave "${list.name}"?`,
              'It disappears from your lists. Anyone on it can invite you again.',
              'Leave',
              onLeave,
            )
          }
          style={[styles.leaveButton, { borderColor: colors.danger }]}
        >
          <Text style={[styles.leaveText, { color: colors.danger }]}>
            Leave list
          </Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  sectionTitle: {
    marginTop: 20,
    marginBottom: 6,
    marginLeft: 4,
    fontSize: 12,
    fontWeight: '600',
  },
  group: { borderRadius: 10, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  rowText: { flex: 1, fontSize: 17 },
  inviteHint: { fontSize: 17 },
  meta: { marginTop: 2, fontSize: 13 },
  badge: { fontSize: 15 },
  action: { fontSize: 15, fontWeight: '600' },
  inviteRow: { flexDirection: 'row', gap: 8 },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    fontSize: 17,
  },
  inviteButton: {
    paddingHorizontal: 16,
    minWidth: 80,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  inviteText: { fontSize: 17, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  footnote: { marginTop: 8, marginHorizontal: 4, fontSize: 13 },
  leaveButton: {
    marginTop: 28,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  leaveText: { fontSize: 16, fontWeight: '600' },
});
