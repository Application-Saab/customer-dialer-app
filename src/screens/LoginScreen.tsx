import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  Image,
} from 'react-native';

import { AppConfig } from '../config';
import { store, useAppState } from '../store';
import { colors } from '../theme';

export function LoginScreen() {
  const { otp } = useAppState();
  return (
    <KeyboardAvoidingView style={styles.flex} behavior="height">
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Image source={require('./logo.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.title}>Hora Dialer</Text>
        {otp ? <OtpStep key={otp.agent.phone} /> : <PhoneStep />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function PhoneStep() {
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await store.requestOtp(phone);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      <Text style={styles.subtitle}>Sign in with your registered mobile number</Text>
      <View style={styles.phoneRow}>
        <Text style={styles.cc}>+{AppConfig.defaultCountryCode}</Text>
        <TextInput
          style={[styles.input, styles.phoneInput]}
          placeholder="Mobile number"
          placeholderTextColor={colors.muted}
          keyboardType="phone-pad"
          autoComplete="tel"
          maxLength={14}
          value={phone}
          onChangeText={setPhone}
          returnKeyType="go"
          onSubmitEditing={submit}
          autoFocus
        />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <PrimaryButton label="Send OTP" busy={busy} onPress={submit} />
    </>
  );
}

function OtpStep() {
  const { otp } = useAppState();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [info, setInfo] = useState<string>();
  const secondsLeft = useCountdown(otp ? otp.sentAt + AppConfig.otpResendSeconds * 1000 : 0);

  if (!otp) return null;

  const verify = async (value = code) => {
    setBusy(true);
    setError(undefined);
    try {
      await store.verifyOtp(value);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(undefined);
    setInfo(undefined);
    try {
      await store.resendOtp();
      setCode('');
      setInfo('A new OTP has been sent');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <Text style={styles.subtitle}>
        Hi {otp.agent.name}, enter the OTP sent to +{AppConfig.defaultCountryCode} {otp.agent.phone}
      </Text>
      <TextInput
        style={[styles.input, styles.otpInput]}
        placeholder={'•'.repeat(AppConfig.otpLength)}
        placeholderTextColor={colors.muted}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={AppConfig.otpLength}
        value={code}
        onChangeText={v => {
          const digits = v.replace(/\D/g, '');
          setCode(digits);
          if (digits.length === AppConfig.otpLength && !busy) verify(digits);
        }}
        autoFocus
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {info && !error ? <Text style={styles.info}>{info}</Text> : null}
      <PrimaryButton label="Verify & continue" busy={busy} onPress={() => verify()} />
      <View style={styles.linkRow}>
        <Pressable onPress={() => store.cancelOtp()} hitSlop={8}>
          <Text style={styles.link}>Change number</Text>
        </Pressable>
        <Pressable onPress={resend} disabled={secondsLeft > 0} hitSlop={8}>
          <Text style={[styles.link, secondsLeft > 0 && styles.linkDisabled]}>
            {secondsLeft > 0 ? `Resend OTP in ${secondsLeft}s` : 'Resend OTP'}
          </Text>
        </Pressable>
      </View>
    </>
  );
}

function PrimaryButton({ label, busy, onPress }: { label: string; busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.button, (pressed || busy) && styles.buttonPressed]}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button">
      {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.buttonText}>{label}</Text>}
    </Pressable>
  );
}

function useCountdown(until: number): number {
  const calc = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    const t = setInterval(() => setLeft(calc()), 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until]);
  return left;
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  container: { flexGrow: 1, justifyContent: 'center', padding: 24, maxWidth: 440, width: '100%', alignSelf: 'center' },
  logo: {
    alignSelf: 'center',
    width: 70,
    height: 70,
  },
  logoText: { fontSize: 34, color: colors.primary },
  title: { fontSize: 24, fontWeight: '700', color: colors.text, textAlign: 'center', marginTop: 12 },
  subtitle: { fontSize: 14, color: colors.muted, textAlign: 'center', marginTop: 6, marginBottom: 24, lineHeight: 20 },
  phoneRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  cc: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 13,
    fontSize: 16,
    color: colors.text,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
    marginBottom: 14,
  },
  phoneInput: { flex: 1, letterSpacing: 1 },
  otpInput: { textAlign: 'center', fontSize: 24, letterSpacing: 10 },
  error: { color: colors.error, marginBottom: 12 },
  info: { color: colors.success, marginBottom: 12 },
  button: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  buttonPressed: { opacity: 0.8 },
  buttonText: { color: colors.onPrimary, fontSize: 16, fontWeight: '600' },
  linkRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 },
  link: { color: colors.primary, fontWeight: '600' },
  linkDisabled: { color: colors.muted, fontWeight: '400' },
});
