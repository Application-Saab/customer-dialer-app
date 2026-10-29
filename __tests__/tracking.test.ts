import { PermissionsAndroid } from 'react-native';

import { matchCallLog } from '../src/callMatching';
import type { NativeCallLogEntry } from '../src/specs/NativeCallTracker';
import type { Lead } from '../src/types';
import {
  callStatus,
  dialablePhone,
  formatDuration,
  historyLabel,
  leadFromJson,
  leadHistory,
  normalizePhone,
  toApiPayload,
} from '../src/utils';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const mockQueryCallLog = jest.fn<Promise<NativeCallLogEntry[]>, [number]>();
const mockPlaceCall = jest.fn<Promise<boolean>, [string]>(async () => true);
jest.mock('../src/specs/NativeCallTracker', () => ({
  __esModule: true,
  default: {
    getApiBaseUrl: () => 'http://crm.test/api/',
    placeCall: (n: string) => mockPlaceCall(n),
    queryCallLog: (from: number) => mockQueryCallLog(from),
  },
}));

const SESSION = { agentId: 'A1', agentName: 'Ravi', agentPhone: '9845000099' };
const LEADS: Lead[] = [
  { id: 'L1', name: 'Priya', phone: '+91 98450 00001', history: [] },
  { id: 'L2', name: 'Rahul', phone: '9845000002', history: [] },
];

const entry = (number: string, type: string, timestamp: number, duration: number): NativeCallLogEntry => ({
  number,
  type,
  timestamp,
  duration,
  phoneAccountId: 'sim1',
});

describe('phone numbers', () => {
  it('treats different formats as the same number', () => {
    expect(normalizePhone('+91 98450 00001')).toBe('9845000001');
    expect(normalizePhone('098450-00001')).toBe('9845000001');
    expect(dialablePhone('98450 00001')).toBe('+919845000001');
    expect(dialablePhone('+1 (415) 555-0100')).toBe('+14155550100');
  });
});

describe('API 2 parsing', () => {
  it('reads assigned agent and call history with alternative field names', () => {
    const lead = leadFromJson({
      lead_id: 7,
      customer_name: 'Anita',
      mobile: '9845000003',
      stage: 'Interested',
      assigned_agent: { id: 'A2', name: 'Meena' },
      call_logs: [
        { id: 'c1', call_time: '2026-10-12 10:00:00', duration: 95, agent_name: 'Meena' },
        { id: 'c2', started_at: 1791900000, duration_seconds: 0, status: 'no_answer' },
        { note: 'no time, skipped' },
      ],
    });
    expect(lead).toMatchObject({
      id: '7',
      name: 'Anita',
      phone: '9845000003',
      status: 'Interested',
      assignedAgentId: 'A2',
      assignedAgentName: 'Meena',
    });
    expect(lead.history).toHaveLength(2);
    expect(lead.history[0]).toMatchObject({ key: 'c2', startedAt: 1791900000000, status: 'no_answer' });
    expect(lead.history[1]).toMatchObject({ key: 'c1', durationSeconds: 95, status: 'connected', agentName: 'Meena' });
    expect(historyLabel(lead.history[1])).toBe('Talked 1:35');
    expect(historyLabel(lead.history[0])).toBe('Not connected');
  });

  it('accepts a plain assigned agent name', () => {
    expect(leadFromJson({ id: 1, name: 'X', phone: '1234567890', assigned_agent_name: 'Ravi' }).assignedAgentName).toBe(
      'Ravi',
    );
  });
});

describe('call matching', () => {
  const t0 = 1_760_000_000_000;

  it('keeps only calls with leads, marks app-placed calls, and skips known ones', () => {
    const records = matchCallLog({
      entries: [
        entry('09845000001', 'outgoing', t0, 185), // lead 1, placed from app
        entry('+919845000002', 'missed', t0 + 1000, 0), // lead 2 missed call
        entry('9999999999', 'outgoing', t0 + 2000, 60), // personal call, ignored
        entry('9845000002', 'outgoing', t0 + 3000, 0), // already stored
      ],
      leads: LEADS,
      session: SESSION,
      isKnown: id => id === `A1|9845000002|${t0 + 3000}`,
      dials: [{ phone: '9845000001', at: t0 - 5000 }],
    });
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({
      localId: `A1|9845000001|${t0}`,
      leadId: 'L1',
      agentName: 'Ravi',
      direction: 'outgoing',
      durationSeconds: 185,
      placedFromApp: true,
    });
    expect(callStatus(records[0])).toBe('connected');
    expect(records[1]).toMatchObject({ leadId: 'L2', direction: 'missed', placedFromApp: false });
  });

  it('with trackAllLeadCalls=false keeps only calls started from the app', () => {
    const records = matchCallLog({
      entries: [entry('9845000001', 'outgoing', t0, 30), entry('9845000002', 'outgoing', t0, 30)],
      leads: LEADS,
      session: SESSION,
      isKnown: () => false,
      dials: [{ phone: '9845000001', at: t0 }],
      trackAllLeadCalls: false,
    });
    expect(records.map(r => r.leadId)).toEqual(['L1']);
  });

  it('builds the API 3 payload with UTC start/end times', () => {
    const [r] = matchCallLog({
      entries: [entry('9845000001', 'outgoing', Date.UTC(2026, 9, 13, 6, 30), 185)],
      leads: LEADS,
      session: SESSION,
      isKnown: () => false,
    });
    expect(toApiPayload(r)).toEqual({
      client_call_id: `A1|9845000001|${Date.UTC(2026, 9, 13, 6, 30)}`,
      agent_id: 'A1',
      agent_phone: '9845000099',
      lead_id: 'L1',
      phone: '+91 98450 00001',
      direction: 'outgoing',
      status: 'connected',
      started_at: '2026-10-13T06:30:00.000Z',
      ended_at: '2026-10-13T06:33:05.000Z',
      duration_seconds: 185,
      placed_from_app: false,
      sim: 'sim1',
    });
    expect(formatDuration(3725)).toBe('1:02:05');
  });

  it('merges server history with local calls without duplicates', () => {
    const [local1, local2] = matchCallLog({
      entries: [entry('9845000001', 'outgoing', t0, 60), entry('9845000001', 'outgoing', t0 + 600_000, 0)],
      leads: LEADS,
      session: SESSION,
      isKnown: () => false,
    });
    const lead: Lead = {
      ...LEADS[0],
      history: [
        // server already has local1 (time within 5 s, no client id)
        { key: 's1', startedAt: t0 + 2000, durationSeconds: 60, status: 'connected', pending: false },
        // older call by another agent
        { key: 's0', startedAt: t0 - 86_400_000, durationSeconds: 30, status: 'connected', agentName: 'Meena', pending: false },
      ],
    };
    const h = leadHistory(lead, [local2, local1]);
    expect(h.map(x => x.key)).toEqual([local2.localId, 's1', 's0']);
    expect(h[0].pending).toBe(true);
  });
});

describe('full flow: phone -> API 1 -> OTP (API 4) -> API 2 -> call -> API 3', () => {
  const posted: any[] = [];
  const otpSentTo: string[] = [];
  let online = true;
  let leadsCalls = 0;

  beforeEach(() => {
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      'android.permission.CALL_PHONE': 'granted',
      'android.permission.READ_CALL_LOG': 'granted',
      'android.permission.READ_PHONE_STATE': 'granted',
    } as any);
    (globalThis as any).fetch = jest.fn(async (url: string, init: RequestInit) => {
      if (!online) throw new TypeError('Network request failed');
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      const res = (status: number, b: unknown) => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => b,
        text: async () => JSON.stringify(b),
      });
      switch (url) {
        case 'http://crm.test/api/agents/check': // API 1
          return body.phone === '9845000099'
            ? res(200, { registered: true, agent: { id: 'A1', name: 'Ravi' } })
            : res(404, { message: 'not found' });
        case 'http://crm.test/api/otp/send': // API 4
          otpSentTo.push(body.phone);
          return res(200, { request_id: 'R1' });
        case 'http://crm.test/api/otp/verify': // API 4
          return body.otp === '123456' && body.request_id === 'R1'
            ? res(200, { verified: true, token: 'T' })
            : res(400, { message: 'Invalid OTP' });
        case 'http://crm.test/api/leads?agent_id=A1&agent_phone=9845000099': // API 2
          leadsCalls++;
          expect((init.headers as any).Authorization).toBe('Bearer T');
          return res(200, {
            data: [
              {
                id: 'L1',
                name: 'Priya',
                phone: '+91 98450 00001',
                assigned_agent_name: 'Ravi',
                call_logs: posted.map(p => ({ ...p, agent_name: 'Ravi' })),
              },
            ],
          });
        case 'http://crm.test/api/call-logs': // API 3
          if (posted.some(p => p.client_call_id === body.client_call_id)) return res(409, {});
          posted.push(body);
          return res(201, { ok: true });
      }
      return res(404, {});
    });
  });

  it('logs in with OTP, tracks the call, sends it once, retries after going offline', async () => {
    const { store } = require('../src/store');
    await store.init();

    // Unregistered number: no OTP is sent.
    await expect(store.requestOtp('98450 11111')).rejects.toThrow('not registered');
    expect(otpSentTo).toEqual([]);

    await store.requestOtp('+91 98450 00099');
    expect(otpSentTo).toEqual(['9845000099']);
    expect(store.getState().otp.agent).toEqual({ id: 'A1', name: 'Ravi', phone: '9845000099' });

    await expect(store.verifyOtp('111111')).rejects.toThrow('Invalid OTP');
    expect(store.getState().session).toBeNull();
    await store.verifyOtp('123456');
    expect(store.getState().session).toEqual({ token: 'T', agentId: 'A1', agentName: 'Ravi', agentPhone: '9845000099' });

    // Dashboard loads leads with assigned agent.
    await store.refreshAll({ fetchLeads: true });
    expect(store.getState().leads[0]).toMatchObject({ name: 'Priya', assignedAgentName: 'Ravi', history: [] });

    // Agent taps Call -> SIM call -> call ends -> app resumes.
    expect(await store.dial(store.getState().leads[0])).toBeNull();
    expect(mockPlaceCall).toHaveBeenCalledWith('+919845000001');
    const t = Date.now();
    mockQueryCallLog.mockResolvedValue([entry('9845000001', 'outgoing', t, 42), entry('8888888888', 'outgoing', t, 10)]);
    leadsCalls = 0;
    await store.refreshAll();
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ agent_id: 'A1', lead_id: 'L1', duration_seconds: 42, placed_from_app: true });
    // History reloaded from API 2 after the send, and not duplicated.
    expect(leadsCalls).toBe(1);
    expect(store.getState().leads[0].history).toHaveLength(1);
    const { leadHistory: merge } = require('../src/utils');
    expect(merge(store.getState().leads[0], store.getState().records)).toHaveLength(1);

    // Same call log again: nothing re-sent.
    await store.refreshAll();
    expect(posted).toHaveLength(1);

    // Next call while offline: kept as pending, shown in history as not sent.
    online = false;
    mockQueryCallLog.mockResolvedValue([entry('9845000001', 'outgoing', t + 30_000, 0), entry('9845000001', 'outgoing', t, 42)]);
    await store.refreshAll();
    expect(store.getState().syncError).toBe('No internet connection');
    const h = merge(store.getState().leads[0], store.getState().records);
    expect(h).toHaveLength(2);
    expect(h[0].pending).toBe(true);

    // Back online: sent.
    online = true;
    await store.refreshAll();
    expect(posted).toHaveLength(2);
    expect(posted[1]).toMatchObject({ status: 'not_connected', duration_seconds: 0, placed_from_app: false });
    expect(store.getState().records.every((r: any) => r.synced)).toBe(true);
  });
});
