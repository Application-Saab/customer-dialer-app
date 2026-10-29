import { useSyncExternalStore } from 'react';
import { Linking, PermissionsAndroid, type Permission } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import * as api from './api';
import { ApiError } from './api';
import { matchCallLog, type DialAttempt } from './callMatching';
import { AppConfig } from './config';
import NativeCallTracker from './specs/NativeCallTracker';
import type { CallRecord, Lead, OtpChallenge, Session } from './types';
import { dialablePhone, isValidAgentPhone, normalizePhone } from './utils';

const KEY_SESSION = 'session_v2';
const KEY_LEADS = 'leads_cache_v2';
const KEY_RECORDS = 'call_records_v1';

const PERMISSIONS: Permission[] = [
  PermissionsAndroid.PERMISSIONS.CALL_PHONE,
  PermissionsAndroid.PERMISSIONS.READ_CALL_LOG,
  PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
];

const MAX_SEARCH_PER_SCAN = 30;

export type AppState = {
  ready: boolean;
  session: Session | null;
  otp: OtpChallenge | null;
  leads: Lead[];
  leadsLoading: boolean;
  leadsError?: string;
  records: CallRecord[];
  syncing: boolean;
  syncError?: string;
  permissionsOk: boolean;
};

function parse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function asApiError(e: unknown): ApiError {
  return e instanceof ApiError ? e : new ApiError(String((e as Error)?.message ?? e));
}

function lastDigits(p: unknown): string {
  return String(p ?? '')
    .replace(/\D/g, '')
    .slice(-AppConfig.matchDigits);
}

function entryNumber(e: any): string {
  return String(e?.number ?? e?.phone ?? e?.phoneNumber ?? e?.phone_number ?? '');
}

class AppStore {
  private state: AppState = {
    ready: false,
    session: null,
    otp: null,
    leads: [],
    leadsLoading: false,
    records: [],
    syncing: false,
    permissionsOk: true,
  };
  private listeners = new Set<() => void>();
  private knownIds = new Set<string>();
  private dials: DialAttempt[] = [];
  private inFlight?: Promise<void>;
  private triedNumbers = new Set<string>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = () => this.state;

  private set(patch: Partial<AppState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(l => l());
  }


  async init() {
    const entries = await AsyncStorage.multiGet([KEY_SESSION, KEY_LEADS, KEY_RECORDS]);
    const values = Object.fromEntries(entries);
    const records = parse<CallRecord[]>(values[KEY_RECORDS], []).sort((a, b) => b.startedAt - a.startedAt);
    this.knownIds = new Set(records.map(r => r.localId));
    this.set({
      ready: true,
      session: parse<Session | null>(values[KEY_SESSION], null),
      leads: parse<Lead[]>(values[KEY_LEADS], []),
      records,
    });
  }


  mergeLeads(newLeads: Lead[]) {
    if (!newLeads || newLeads.length === 0) return;
    const map = new Map(this.state.leads.map(l => [l.id, l]));
    for (const l of newLeads) map.set(l.id, l);
    const leads = Array.from(map.values());
    this.set({ leads });
    AsyncStorage.setItem(KEY_LEADS, JSON.stringify(leads)).catch(() => { });
  }


  async requestOtp(phone: string) {
    if (!isValidAgentPhone(phone)) {
      throw new ApiError(`Enter a valid ${AppConfig.matchDigits}-digit mobile number`);
    }

    const { requestId } = await api.sendOtp(phone);

    const agent = {
      id: normalizePhone(phone),
      name: 'Agent',
      phone: normalizePhone(phone),
    };

    this.set({ otp: { agent, requestId, sentAt: Date.now() } });
  }

  async resendOtp() {
    const otp = this.state.otp;
    if (!otp) return;
    const { requestId } = await api.sendOtp(otp.agent.phone);
    this.set({ otp: { ...otp, requestId: requestId ?? otp.requestId, sentAt: Date.now() } });
  }

  async verifyOtp(code: string) {
    const otp = this.state.otp;
    if (!otp) throw new ApiError('Please request a new OTP');
    const digits = code.replace(/\D/g, '');
    if (digits.length !== AppConfig.otpLength) {
      throw new ApiError(`Enter the ${AppConfig.otpLength}-digit OTP`);
    }
    const { token } = await api.verifyOtp(otp.agent.phone, digits, otp.requestId);
    const session: Session = {
      token,
      agentId: otp.agent.id,
      agentName: otp.agent.name,
      agentPhone: otp.agent.phone,
    };
    await AsyncStorage.setItem(KEY_SESSION, JSON.stringify(session));
    this.set({ session, otp: null, leadsError: undefined, syncError: undefined });
  }

  cancelOtp() {
    this.set({ otp: null });
  }

  async logout() {
    await AsyncStorage.multiRemove([KEY_SESSION, KEY_LEADS]);
    this.triedNumbers.clear();
    this.set({ session: null, otp: null, leads: [], leadsError: undefined, syncError: undefined });
  }


  async checkPermissions(): Promise<boolean> {
    const results = await Promise.all(PERMISSIONS.map(p => PermissionsAndroid.check(p)));
    const ok = results.every(Boolean);
    this.set({ permissionsOk: ok });
    return ok;
  }

  async requestPermissions(openSettingsIfBlocked = false): Promise<boolean> {
    const result = await PermissionsAndroid.requestMultiple(PERMISSIONS);
    const values = Object.values(result);
    const ok = values.every(v => v === PermissionsAndroid.RESULTS.GRANTED);
    this.set({ permissionsOk: ok });
    if (!ok && openSettingsIfBlocked && values.includes(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)) {
      await Linking.openSettings();
    }
    return ok;
  }


  async dial(lead: Lead): Promise<string | null> {
    if (normalizePhone(lead.phone).length < 7) return 'This lead has no valid phone number';
    if (!(await this.requestPermissions(true))) return 'Allow phone and call log access to make calls';
    const now = Date.now();
    this.dials = [
      ...this.dials.filter(d => now - d.at < AppConfig.callLogLookbackMs).slice(-50),
      { phone: normalizePhone(lead.phone), at: now },
    ];
    this.mergeLeads([lead]);
    try {
      await NativeCallTracker.placeCall(dialablePhone(lead.phone));
      return null;
    } catch (e) {
      return (e as Error)?.message || 'Could not start the call';
    }
  }


  refreshAll(opts: { fetchLeads?: boolean } = {}): Promise<void> {
    if (!this.inFlight) {
      this.inFlight = this.doRefresh(!!opts.fetchLeads).finally(() => {
        this.inFlight = undefined;
      });
    }
    return this.inFlight;
  }

  private async doRefresh(fetchLeads: boolean) {
    const session = this.state.session;
    if (!session) return;

    if (fetchLeads && !(await this.loadLeads(session))) return;

    try {
      await this.scanCallLog(session);
    } catch (e) {
      console.warn('Call log scan failed', e);
    }

    const result = await this.syncPending(session);
    if (result === 'auth') await this.logout();
    else if (result === 'sent' && !fetchLeads) await this.loadLeads(session);
  }
  private async loadLeads(session: Session): Promise<boolean> {
    this.set({ leadsLoading: true, leadsError: undefined });
    try {
      const { leads } = await api.fetchLeadsPage(session, session.agentPhone, 1, 100);
      this.mergeLeads(leads);
      this.set({ leadsLoading: false });
      return true;
    } catch (e) {
      const err = asApiError(e);
      this.set({
        leadsLoading: false,
        leadsError: err.network ? `${err.message}. Showing saved leads.` : err.message,
      });
      if (err.isAuth) {
        await this.logout();
        return false;
      }
      return true;
    }
  }

  private async scanCallLog(session: Session) {
    if (!(await this.checkPermissions())) {
      console.log('⚠️ SCAN SKIPPED: permissions missing');
      return;
    }

    const entries = await NativeCallTracker.queryCallLog(Date.now() - AppConfig.callLogLookbackMs);
    console.log('🔍 SCAN: call log entries =', entries.length);

    const have = new Set(this.state.leads.map(l => lastDigits(l.phone)));
    const missing = new Set<string>();
    for (const e of entries) {
      const n = lastDigits(entryNumber(e));
      if (n.length === AppConfig.matchDigits && !have.has(n) && !this.triedNumbers.has(n)) {
        missing.add(n);
      }
    }
    if (missing.size > 0) console.log('🔍 SCAN: numbers to search on server =', missing.size);

    for (const n of Array.from(missing).slice(0, MAX_SEARCH_PER_SCAN)) {
      this.triedNumbers.add(n);
      try {
        const { leads } = await api.fetchLeadsPage(session, null, 1, 5, n);
        this.mergeLeads(leads);
      } catch (e) {
        this.triedNumbers.delete(n); 
        if (asApiError(e).isAuth) throw e;
      }
    }

    console.log('🔍 SCAN: leads in store =', this.state.leads.length);
    if (this.state.leads.length === 0) {
      console.log('⚠️ SCAN SKIPPED: leads empty');
      return;
    }

    const fresh = matchCallLog({
      entries,
      leads: this.state.leads,
      session,
      isKnown: id => this.knownIds.has(id),
      dials: this.dials,
    });
    console.log('🔍 SCAN: new matched records =', fresh.length);
    if (fresh.length === 0) return;

    const cutoff = Date.now() - AppConfig.retainSyncedMs;
    const records = [...fresh, ...this.state.records]
      .filter(r => !(r.synced && r.startedAt < cutoff))
      .sort((a, b) => b.startedAt - a.startedAt);
    this.knownIds = new Set(records.map(r => r.localId));
    await this.saveRecords(records);
  }

  /** API 3, oldest first. */
  private async syncPending(session: Session): Promise<'none' | 'sent' | 'failed' | 'auth'> {
    const pending = this.state.records.filter(r => !r.synced && r.agentId === session.agentId).reverse();
    console.log('🔄 SYNC: pending =', pending.length, 'agentId =', session.agentId);
    if (pending.length === 0) {
      this.set({ syncError: undefined });
      return 'none';
    }
    this.set({ syncing: true, syncError: undefined });
    let sent = 0;
    let authFailed = false;
    let syncError: string | undefined;
    const updates = new Map<string, Partial<CallRecord>>();
    for (const r of pending) {
      try {
        await api.postCall(session, r);
        updates.set(r.localId, { synced: true, lastError: undefined });
        sent++;
      } catch (e) {
        const err = asApiError(e);
        updates.set(r.localId, { lastError: err.message });
        syncError = err.message;
        if (err.isAuth) authFailed = true;
        if (err.isAuth || err.network) break; 
      }
    }
    const records = this.state.records.map(r => (updates.has(r.localId) ? { ...r, ...updates.get(r.localId) } : r));
    await this.saveRecords(records);
    this.set({ syncing: false, syncError });
    return authFailed ? 'auth' : sent > 0 ? 'sent' : 'failed';
  }

  private async saveRecords(records: CallRecord[]) {
    this.set({ records });
    await AsyncStorage.setItem(KEY_RECORDS, JSON.stringify(records));
  }
}

export const store = new AppStore();

export function useAppState(): AppState {
  return useSyncExternalStore(store.subscribe, store.getState);
}