import React, { useMemo } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { store, useAppState } from '../store';
import { colors } from '../theme';
import type { CallRecord } from '../types';
import { callStatus, formatDuration, formatWhen, isToday, statusLabel } from '../utils';

export function CallsScreen() {
  const { records, syncing, syncError } = useAppState();

  const stats = useMemo(() => {
    const today = records.filter(r => isToday(r.startedAt));
    return {
      count: today.length,
      connected: today.filter(r => callStatus(r) === 'connected').length,
      talk: today.reduce((sum, r) => sum + r.durationSeconds, 0),
      pending: records.filter(r => !r.synced).length,
    };
  }, [records]);

  return (
    <FlatList
      data={records}
      keyExtractor={r => r.localId}
      refreshControl={
        <RefreshControl refreshing={syncing} onRefresh={() => store.refreshAll()} colors={[colors.primary]} />
      }
      ListHeaderComponent={
        <View>
          <View style={styles.stats}>
            <Stat label="Calls today" value={String(stats.count)} />
            <Stat label="Connected" value={String(stats.connected)} />
            <Stat label="Talk time" value={formatDuration(stats.talk)} />
          </View>
          {stats.pending > 0 ? (
            <Text style={styles.pending}>
              {stats.pending} call(s) waiting to be sent{syncError ? ` · ${syncError}` : ''}
            </Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={<Text style={styles.empty}>No calls with leads yet</Text>}
      renderItem={({ item }) => <CallRow record={item} />}
    />
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const ICONS: Record<CallRecord['direction'], string> = {
  outgoing: '↗',
  incoming: '↙',
  missed: '↙',
  rejected: '✕',
  other: '•',
};

const CallRow = React.memo(function CallRowView({ record }: { record: CallRecord }) {
  const status = callStatus(record);
  const iconColor =
    status === 'missed' || status === 'rejected'
      ? colors.error
      : record.direction === 'incoming'
        ? colors.info
        : status === 'connected'
          ? colors.success
          : colors.muted;
  return (
    <View style={styles.row}>
      <Text style={[styles.icon, { color: iconColor }]}>{ICONS[record.direction]}</Text>
      <View style={styles.rowBody}>
        <Text style={styles.name} numberOfLines={1}>
          {record.leadName ?? record.phone}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {formatWhen(record.startedAt)} · {statusLabel(record)}
          {record.placedFromApp || record.direction !== 'outgoing' ? '' : ' · phone dialer'}
        </Text>
      </View>
      <Text style={[styles.sync, { color: record.synced ? colors.muted : colors.error }]}>
        {record.synced ? 'Sent' : 'Pending'}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 8, padding: 12 },
  stat: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    alignItems: 'center',
  },
  statValue: { fontSize: 20, fontWeight: '700', color: colors.text },
  statLabel: { fontSize: 12, color: colors.muted, marginTop: 2 },
  pending: { color: colors.error, paddingHorizontal: 16, paddingBottom: 8 },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 80 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  icon: { fontSize: 20, width: 24, textAlign: 'center', fontWeight: '700' },
  rowBody: { flex: 1 },
  name: { fontSize: 15, fontWeight: '600', color: colors.text },
  meta: { fontSize: 13, color: colors.muted, marginTop: 2 },
  sync: { fontSize: 12, fontWeight: '600' },
});
