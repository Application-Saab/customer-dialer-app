import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, ToastAndroid, View, ScrollView } from 'react-native';

import { AgentInfo, fetchAgents, fetchLeadsPage } from '../api';
import { store, useAppState } from '../store';
import { colors } from '../theme';
import type { HistoryItem, Lead } from '../types';
import { formatWhen, historyLabel, initialOf, leadHistory } from '../utils';
import { AgentDropDown, AgentOption } from './AgentDropDown';

const PAGE_SIZE = 20;

export async function callLead(lead: Lead) {
  const error = await store.dial(lead);
  if (error) ToastAndroid.show(error, ToastAndroid.LONG);
}

export function LeadsScreen({ onOpenLead }: { onOpenLead: (lead: Lead) => void }) {
  const { records, session } = useAppState();
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState(''); 
  const [selected, setSelected] = useState('ALL'); 
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [page, setPage] = useState(1);
  const [pageLeads, setPageLeads] = useState<Lead[]>([]);
  const [pagination, setPagination] = useState({
    currentPage: 1,
    perPage: PAGE_SIZE,
    totalItems: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState('');

  const listRef = useRef<FlatList<Lead>>(null);
  const reqId = useRef(0);


  const [selectedTag, setSelectedTag] = useState('ALL');
  const [priorityTags, setPriorityTags] = useState<string[]>([]);

  // Unique agents ki list
  useEffect(() => {
    if (!session) return;
    fetchAgents(session)
      .then(setAgents)
      .catch(() => { });
  }, [session]);

  // Search debounce: type karte waqt har letter par API na jaye
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [query]);

  const loadPage = useCallback(async () => {
    if (!session) return;

    const id = ++reqId.current;
    setLoading(true);
    setPageError('');

    try {
      const agentName = selected === 'ALL' ? null : selected;

      const result = await fetchLeadsPage(
        session,
        agentName,
        page,
        PAGE_SIZE,
        search,
        selectedTag === 'ALL' ? '' : selectedTag,
      );

      if (id !== reqId.current) return;

      setPageLeads(result.leads);
      store.mergeLeads(result.leads);
      setPagination(result.pagination);
      listRef.current?.scrollToOffset({
        offset: 0,
        animated: false,
      });

      const counts = result.counts?.priorities ?? {};
      setPriorityTags(Object.keys(counts));

      listRef.current?.scrollToOffset({
        offset: 0,
        animated: false,
      });
      if (id !== reqId.current) return; // purana response ignore

      setPageLeads(result.leads);
      store.mergeLeads(result.leads);   
      setPagination(result.pagination);
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    } catch (error) {
      if (id !== reqId.current) return;
      setPageError(error instanceof Error ? error.message : 'Failed to load leads');
      setPageLeads([]);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [session, selected, page, search, selectedTag]);

  useEffect(() => {
    loadPage();
  }, [loadPage]);

  const options = useMemo<AgentOption[]>(
    () => [
      { value: 'ALL', label: 'All' },
      ...agents.map(a => ({ value: a.name, label: a.name })),
    ],
    [agents],
  );

  // Filter ab backend se hota hai, local filter nahi
  const items = pageLeads;

  const lastCallByLead = useMemo(() => {
    const m = new Map<string, { last?: HistoryItem; count: number }>();
    for (const l of items) {
      const h = leadHistory(l, records);
      m.set(l.id, { last: h[0], count: h.length });
    }
    return m;
  }, [items, records]);

  return (
    <View style={styles.flex}>
      <AgentDropDown
        options={options}
        selected={selected}
        onSelect={value => {
          setPage(1);
          setSelected(value);
        }}
      />
      <TextInput
        style={styles.search}
        placeholder="Search lead, number or agent"
        placeholderTextColor={colors.muted}
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
      />




      <ScrollView
        horizontal
        style={styles.priorityScroll}
        contentContainerStyle={styles.priorityTabs}
        showsHorizontalScrollIndicator={false}
        alwaysBounceHorizontal={false}
      >
        {['ALL', ...priorityTags.filter(tag => tag !== 'ALL')].map(tag => {
          const active = selectedTag === tag;

          return (
            <Pressable
              key={tag}
              onPress={() => {
                setPage(1);
                setSelectedTag(tag);
              }}
              style={[
                styles.priorityTab,
                active && styles.priorityTabActive,
              ]}
            >
              <Text
                style={[
                  styles.priorityTabText,
                  active && styles.priorityTabTextActive,
                ]}
                numberOfLines={1}
              >
                {tag === 'ALL'
                  ? 'All'
                  : tag.charAt(0).toUpperCase() + tag.slice(1)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>




      <View style={styles.pagination}>
        <Text style={styles.pageInfo}>
          {pagination.totalItems === 0
            ? '0 leads'
            : `${(page - 1) * PAGE_SIZE + 1}–${Math.min(
              page * PAGE_SIZE,
              pagination.totalItems,
            )} of ${pagination.totalItems}`}
        </Text>

        <View style={styles.pageButtons}>
          <Pressable
            disabled={page <= 1 || loading}
            onPress={() => setPage(p => Math.max(1, p - 1))}
            style={[styles.navButton, (page <= 1 || loading) && styles.disabled]}
          >
            <Text style={styles.navText}>‹</Text>
          </Pressable>

          <Text style={styles.pageNumber}>
            {page} / {Math.max(pagination.totalPages, 1)}
          </Text>

          <Pressable
            disabled={!pagination.hasNextPage || loading}
            onPress={() => setPage(p => p + 1)}
            style={[
              styles.navButton,
              (!pagination.hasNextPage || loading) && styles.disabled,
            ]}
          >
            <Text style={styles.navText}>›</Text>
          </Pressable>
        </View>
      </View>

      {pageError ? <Text style={styles.error}>{pageError}</Text> : null}

      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={l => l.id}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={loadPage} colors={[colors.primary]} />
        }
        ItemSeparatorComponent={Separator}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {loading ? 'Loading leads…' : search ? 'No match' : 'No leads yet. Pull down to refresh.'}
          </Text>
        }
        renderItem={({ item }) => {
          const info = lastCallByLead.get(item.id);
          return <LeadRow lead={item} last={info?.last} count={info?.count ?? 0} onOpen={onOpenLead} />;
        }}
      />
    </View>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const LeadRow = React.memo(function LeadRowView({
  lead,
  last,
  count,
  onOpen,
}: {
  lead: Lead;
  last?: HistoryItem;
  count: number;
  onOpen: (lead: Lead) => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={() => onOpen(lead)}
      accessibilityRole="button"
      accessibilityLabel={`Open ${lead.name}`}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initialOf(lead.name)}</Text>
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.name} numberOfLines={1}>
          {lead.phone}
        </Text>
        {lead.priorityTag ? (
          <Text style={styles.priorityTag}>
            {lead.priorityTag.toUpperCase()}
          </Text>
        ) : null}
        {lead.name ? (
          <Text style={styles.meta} numberOfLines={1}>
            Agent: {lead.name}
          </Text>
        ) : null}
        <Text style={[styles.meta, last?.pending && styles.pending]} numberOfLines={1}>
          {last
            ? `Last call ${formatWhen(last.startedAt)} · ${historyLabel(last)}${count > 1 ? ` · ${count} calls` : ''}`
            : 'Not called yet'}
        </Text>
      </View>
      <Pressable
        style={({ pressed }) => [styles.callButton, pressed && styles.pressed]}
        onPress={() => callLead(lead)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`Call ${lead.name}`}>
        <Text style={styles.callText}>Call</Text>
      </Pressable>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pageInfo: {
    fontSize: 12,
    color: colors.muted,
  },
  pageButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  navButton: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  navText: {
    fontSize: 22,
    color: colors.text,
    lineHeight: 25,
  },
  pageNumber: {
    fontSize: 12,
    color: colors.text,
  },
  disabled: {
    opacity: 0.35,
  },
  flex: { flex: 1 },
  search: {
    margin: 12,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
  },
  error: { color: colors.error, paddingHorizontal: 16, paddingBottom: 6 },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 100 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 72 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  rowPressed: { backgroundColor: colors.border },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.primary, fontWeight: '700', fontSize: 17 },
  rowBody: { flex: 1 },
  name: { fontSize: 16, fontWeight: '600', color: colors.text },
  meta: { fontSize: 13, color: colors.muted, marginTop: 2 },
  pending: { color: colors.error },
  callButton: { backgroundColor: colors.primary, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 9 },
  callText: { color: colors.onPrimary, fontWeight: '600' },
  pressed: { opacity: 0.8 },

  priorityTag: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEE2E2',
    color: '#DC2626',
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    marginTop: 4,
  },

  priorityTabs: {
    paddingHorizontal: 12,
    paddingBottom: 10,
    gap: 8,
    alignItems: 'center',
  },

  priorityScroll: {
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 2,
  },

  priorityTab: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },

  priorityTabActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },

  priorityTabText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.text,
  },

  priorityTabTextActive: {
    color: colors.onPrimary,
  },


});