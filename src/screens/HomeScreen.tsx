import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  ToastAndroid,
  View,
} from 'react-native';

import { AppConfig } from '../config';
import { store, useAppState } from '../store';
import { colors } from '../theme';
import type { Lead } from '../types';
import { CallsScreen } from './CallsScreen';
import { LeadDetailScreen } from './LeadDetailScreen';
import { LeadsScreen } from './LeadsScreen';

type Tab = 'leads' | 'calls';

export function HomeScreen() {
  const { session, records, syncing, permissionsOk } = useAppState();
  const [tab, setTab] = useState<Tab>('leads');
  const [openLead, setOpenLead] = useState<Lead | null>(null);
  const pending = records.filter(r => !r.synced).length;

  useEffect(() => {
    store.requestPermissions().finally(() => store.refreshAll({ fetchLeads: true }));

    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') store.refreshAll();
    });
    const timer = setInterval(() => store.refreshAll(), AppConfig.foregroundSyncMs);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!openLead) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setOpenLead(null);
      return true;
    });
    return () => sub.remove();
  }, [openLead]);

  const syncNow = async () => {
    await store.refreshAll({ fetchLeads: true });
    const s = store.getState();
    const left = s.records.filter(r => !r.synced).length;
    ToastAndroid.show(left === 0 ? 'Up to date' : `${left} call(s) not sent yet: ${s.syncError ?? ''}`, ToastAndroid.SHORT);
  };

  const logout = () => {
    Alert.alert(
      'Log out?',
      pending > 0
        ? `${pending} call(s) have not reached the server yet. They stay on this phone and are sent after you log in again.`
        : 'You can log back in any time.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Log out', style: 'destructive', onPress: () => store.logout() },
      ],
    );
  };

  return (
    <View style={styles.flex}>
      <View style={styles.header}>
        <View style={styles.flex}>
          <Text style={styles.title}>Dashboard</Text>
          <Text style={styles.agent} numberOfLines={1}>
            {session?.agentName} · +{AppConfig.defaultCountryCode} {session?.agentPhone}
          </Text>
        </View>
        <Pressable style={styles.headerButton} onPress={syncNow} disabled={syncing} accessibilityLabel="Sync now">
          {syncing ? (
            <ActivityIndicator color={colors.primary} size="small" />
          ) : (
            <Text style={[styles.headerButtonText, pending > 0 && styles.pendingText]}>
              {pending > 0 ? `Sync (${pending})` : 'Synced'}
            </Text>
          )}
        </Pressable>
        <Pressable style={styles.headerButton} onPress={logout} accessibilityLabel="Log out">
          <Text style={styles.headerButtonText}>Log out</Text>
        </Pressable>
      </View>

      {!permissionsOk ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>Allow phone and call log access so your calls are tracked.</Text>
          <Pressable
            onPress={async () => {
              if (await store.requestPermissions(true)) store.refreshAll();
            }}>
            <Text style={styles.bannerAction}>Allow</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.flex}>
        {openLead ? (
          <LeadDetailScreen leadId={openLead.id} fallback={openLead} onBack={() => setOpenLead(null)} />
        ) : tab === 'leads' ? (
          <LeadsScreen onOpenLead={setOpenLead} />
        ) : (
          <CallsScreen />
        )}
      </View>

      <View style={styles.tabs}>
        <TabButton
          label="Leads"
          active={tab === 'leads'}
          onPress={() => {
            setOpenLead(null);
            setTab('leads');
          }}
        />
        <TabButton
          label="My calls"
          active={tab === 'calls' && !openLead}
          onPress={() => {
            setOpenLead(null);
            setTab('calls');
          }}
        />
      </View>
    </View>
  );
}

function TabButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable style={styles.tab} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active }}>
      <View style={[styles.tabPill, active && styles.tabPillActive]}>
        <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  title: { fontSize: 20, fontWeight: '700', color: colors.text },
  agent: { fontSize: 13, color: colors.muted },
  headerButton: { paddingHorizontal: 10, paddingVertical: 8, minWidth: 44, alignItems: 'center' },
  headerButtonText: { color: colors.primary, fontWeight: '600' },
  pendingText: { color: colors.error },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.errorSoft,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  bannerText: { flex: 1, color: colors.error },
  bannerAction: { color: colors.error, fontWeight: '700' },
  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingVertical: 8,
  },
  tab: { flex: 1, alignItems: 'center' },
  tabPill: { paddingHorizontal: 22, paddingVertical: 7, borderRadius: 16 },
  tabPillActive: { backgroundColor: colors.primarySoft },
  tabText: { color: colors.muted, fontWeight: '600' },
  tabTextActive: { color: colors.primary },
});
