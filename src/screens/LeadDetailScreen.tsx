import React, { useMemo } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { store, useAppState } from '../store';
import { colors } from '../theme';
import type { HistoryItem, Lead } from '../types';
import { formatDuration, formatWhen, historyLabel, leadHistory } from '../utils';
import { callLead } from './LeadsScreen';

export function LeadDetailScreen({ leadId, fallback, onBack }: { leadId: string; fallback: Lead; onBack: () => void }) {
  const { leads, records, leadsLoading } = useAppState();
  const lead = leads.find(l => l.id === leadId) ?? fallback;
  const history = useMemo(() => leadHistory(lead, records), [lead, records]);
  const talk = history.reduce((s, h) => s + h.durationSeconds, 0);
  const connected = history.filter(h => h.durationSeconds > 0).length;

  return (
    <View style={styles.flex}>
      <View style={styles.topBar}>
        <Pressable onPress={onBack} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back">
          <Text style={styles.back}>‹ Leads</Text>
        </Pressable>
      </View>
      <FlatList
        data={history}
        keyExtractor={h => h.key}
        refreshControl={
          <RefreshControl
            refreshing={leadsLoading}
            onRefresh={() => store.refreshAll({ fetchLeads: true })}
            colors={[colors.primary]}
          />
        }
        ListHeaderComponent={
          <View>
            <View style={styles.card}>
              <Text style={styles.name}>{lead.phone}</Text>
              <View style={styles.facts}>
                {lead.assignedAgentName ? <Fact label="Assigned agent" value={lead.name} /> : null}
                {lead.status ? <Fact label="Status" value={lead.status} /> : null}
                {lead.source ? <Fact label="Source" value={lead.source} /> : null}
              </View>
              <Pressable
                style={({ pressed }) => [styles.callButton, pressed && styles.pressed]}
                onPress={() => callLead(lead)}
                accessibilityRole="button"
                accessibilityLabel={`Call ${lead.name}`}>
                <Text style={styles.callText}>Call {lead.phone}</Text>
              </Pressable>
            </View>
            <View style={styles.stats}>
              <Stat label="Calls" value={String(history.length)} />
              <Stat label="Connected" value={String(connected)} />
              <Stat label="Talk time" value={formatDuration(talk)} />
            </View>
            <Text style={styles.section}>Call history</Text>
          </View>
        }
        ListEmptyComponent={<Text style={styles.empty}>No calls with this lead yet</Text>}
        renderItem={({ item }) => <HistoryRow item={item} />}
      />
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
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

function HistoryRow({ item }: { item: HistoryItem }) {
  const bad = ['missed', 'rejected', 'not_connected', 'no_answer'].includes(item.status);
  const arrow = item.direction === 'incoming' || item.status === 'missed' ? '↙' : '↗';
  return (
    <View style={styles.row}>
      <Text style={[styles.icon, { color: bad ? colors.error : colors.success }]}>{arrow}</Text>
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>{formatWhen(item.startedAt)}</Text>
        <Text style={styles.rowMeta}>
          {historyLabel(item)}
          {item.agentName ? ` · ${item.agentName}` : ''}
        </Text>
      </View>
      {item.pending ? <Text style={styles.badge}>Not sent yet</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topBar: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  back: { color: colors.primary, fontSize: 16, fontWeight: '600' },
  card: {
    margin: 12,
    padding: 16,
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  name: { fontSize: 22, fontWeight: '700', color: colors.text },
  phone: { fontSize: 16, color: colors.muted, marginTop: 2 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 14 },
  fact: { minWidth: 110 },
  factLabel: { fontSize: 12, color: colors.muted },
  factValue: { fontSize: 15, color: colors.text, fontWeight: '600', marginTop: 2 },
  callButton: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 13, alignItems: 'center', marginTop: 16 },
  callText: { color: colors.onPrimary, fontWeight: '700', fontSize: 16 },
  pressed: { opacity: 0.8 },
  stats: { flexDirection: 'row', gap: 8, paddingHorizontal: 12 },
  stat: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    alignItems: 'center',
  },
  statValue: { fontSize: 18, fontWeight: '700', color: colors.text },
  statLabel: { fontSize: 12, color: colors.muted, marginTop: 2 },
  section: { fontSize: 13, fontWeight: '700', color: colors.muted, paddingHorizontal: 16, marginTop: 18, marginBottom: 4 },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 40 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  icon: { fontSize: 18, width: 22, textAlign: 'center', fontWeight: '700' },
  rowTitle: { fontSize: 15, color: colors.text, fontWeight: '600' },
  rowMeta: { fontSize: 13, color: colors.muted, marginTop: 2 },
  badge: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.error,
    backgroundColor: colors.errorSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
});
