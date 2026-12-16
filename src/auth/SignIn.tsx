import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
} from 'react-native';

import { useColors } from '../theme';
import { ApiError, startSignIn, verifySignIn } from './api';
import { PHONE_SIGN_IN } from '../grocery/config';
import { useAuth } from './AuthContext';

const CONTACT_TEXT = PHONE_SIGN_IN
  ? {
      label: 'Email or phone number',
      hint: "Enter your email address, or your mobile number with its country code (like +1 555 123 4567). We'll send you a code.",
      placeholder: 'you@example.com or +1 555…',
      change: 'Use a different email or number',
    }
  : {
      label: 'Email address',
      hint: "Enter your email address. We'll send you a code.",
      placeholder: 'you@example.com',
      change: 'Use a different email',
    };

type Step =
  | { step: 'contact' }
  | {
      step: 'code';
      contact: string;
      kind: 'email' | 'phone';
      devCode?: string;
    };

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong.';
}

/**
 * Sign in with an email address or phone number: the server sends a
 * six-digit code, and entering it signs in (creating the account the first
 * time). The name is asked for afterwards, by the screen that needs it.
 */
export default function SignIn() {
  const colors = useColors();
  const auth = useAuth();
  const [state, setState] = useState<Step>({ step: 'contact' });
  const [contact, setContact] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async (value: string) => {
    if (!value.trim() || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await startSignIn(auth.server, value.trim());
      setCode('');
      setState({
        step: 'code',
        contact: value.trim(),
        kind: result.kind,
        devCode: result.devCode,
      });
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (state.step !== 'code' || code.trim().length < 4 || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await verifySignIn(
        auth.server,
        state.contact,
        code.trim(),
      );
      await auth.completeSignIn(result);
    } catch (caught) {
      setError(errorText(caught));
      setBusy(false);
    }
  };

  const inputStyle = [
    styles.input,
    { color: colors.text, backgroundColor: colors.card },
  ];

  const button = (label: string, onPress: () => void, enabled: boolean) => (
    <Pressable
      accessibilityRole="button"
      disabled={!enabled || busy}
      onPress={onPress}
      style={[
        styles.button,
        { backgroundColor: colors.accent },
        (!enabled || busy) && styles.disabled,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={colors.accentText} />
      ) : (
        <Text style={[styles.buttonText, { color: colors.accentText }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      {state.step === 'contact' ? (
        <>
          <Text style={[styles.title, { color: colors.text }]}>Sign in</Text>
          <Text style={[styles.hint, { color: colors.muted }]}>
            {CONTACT_TEXT.hint}
          </Text>
          <TextInput
            accessibilityLabel={CONTACT_TEXT.label}
            value={contact}
            onChangeText={value => {
              setContact(value);
              setError(null);
            }}
            placeholder={CONTACT_TEXT.placeholder}
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            returnKeyType="send"
            onSubmitEditing={() => sendCode(contact)}
            style={inputStyle}
          />
          {button('Send code', () => sendCode(contact), !!contact.trim())}
        </>
      ) : (
        <>
          <Text style={[styles.title, { color: colors.text }]}>
            Enter the code
          </Text>
          <Text style={[styles.hint, { color: colors.muted }]}>
            {state.kind === 'email'
              ? `We emailed a code to ${state.contact}.`
              : `We texted a code to ${state.contact}.`}
          </Text>
          {state.devCode && (
            <Text style={[styles.hint, { color: colors.shopping }]}>
              Local server: nothing was sent. The code is {state.devCode}.
            </Text>
          )}
          <TextInput
            accessibilityLabel="Sign-in code"
            value={code}
            onChangeText={value => {
              setCode(value.replace(/\D/g, ''));
              setError(null);
            }}
            placeholder="123456"
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={8}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={verify}
            style={[inputStyle, styles.code]}
          />
          {button('Sign in', verify, code.trim().length >= 4)}
          <Pressable
            accessibilityRole="button"
            onPress={() => sendCode(state.contact)}
            disabled={busy}
            style={styles.link}
          >
            <Text style={[styles.linkText, { color: colors.accent }]}>
              Send a new code
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setState({ step: 'contact' });
              setError(null);
            }}
            disabled={busy}
            style={styles.link}
          >
            <Text style={[styles.linkText, { color: colors.accent }]}>
              {CONTACT_TEXT.change}
            </Text>
          </Pressable>
        </>
      )}
      {error && (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.error, { color: colors.danger }]}
        >
          {error}
        </Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20 },
  title: { fontSize: 22, fontWeight: '600' },
  hint: { marginTop: 6, fontSize: 15 },
  input: {
    marginTop: 20,
    padding: 14,
    borderRadius: 10,
    fontSize: 17,
  },
  code: { fontSize: 24, letterSpacing: 6, textAlign: 'center' },
  button: {
    marginTop: 12,
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
    minHeight: 50,
    justifyContent: 'center',
  },
  disabled: { opacity: 0.4 },
  buttonText: { fontSize: 17, fontWeight: '600' },
  link: { marginTop: 16, alignItems: 'center' },
  linkText: { fontSize: 15 },
  error: { marginTop: 14, fontSize: 15 },
});
