import { AppConfig } from './config';
import type { CallRecord, CallStatus, Direction, HistoryItem, Lead } from './types';

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length > AppConfig.matchDigits
    ? digits.slice(digits.length - AppConfig.matchDigits)
    : digits;
}

export function dialablePhone(raw: string): string {
  const cleaned = raw.replace(/[^\d+]/g, '');
  if (cleaned.startsWith('+')) return cleaned;
  const local = normalizePhone(cleaned);
  return local.length === AppConfig.matchDigits
    ? `+${AppConfig.defaultCountryCode}${local}`
    : cleaned;
}

export function isValidAgentPhone(raw: string): boolean {
  return normalizePhone(raw).length === AppConfig.matchDigits;
}


export function callStatus(r: Pick<CallRecord, 'direction' | 'durationSeconds'>): CallStatus {
  if (r.direction === 'missed') return 'missed';
  if (r.direction === 'rejected') return 'rejected';
  return r.durationSeconds > 0 ? 'connected' : 'not_connected';
}

export function directionFromLogType(type: string): Direction {
  switch (type) {
    case 'outgoing':
      return 'outgoing';
    case 'incoming':
    case 'answered_externally':
      return 'incoming';
    case 'missed':
      return 'missed';
    case 'rejected':
    case 'blocked':
      return 'rejected';
    default:
      return 'other';
  }
}

export function toApiPayload(r: CallRecord) {
  return {
    client_call_id: r.localId,
    agent_id: r.agentId,
    agent_phone: r.agentPhone ?? null,
    lead_id: r.leadId ?? null,
    phone: r.phone,
    direction: r.direction,
    status: callStatus(r),
    started_at: new Date(r.startedAt).toISOString(),
    ended_at: new Date(r.startedAt + r.durationSeconds * 1000).toISOString(),
    duration_seconds: r.durationSeconds,
    placed_from_app: r.placedFromApp,
    sim: r.sim ?? null,
  };
}

type Json = Record<string, unknown>;

function str(v: unknown): string | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v === 'object') return undefined;
  const s = String(v).trim();
  return s === '' ? undefined : s;
}

function pick(j: Json, keys: string[]): string | undefined {
  for (const k of keys) {
    const s = str(j[k]);
    if (s !== undefined) return s;
  }
  return undefined;
}

function obj(v: unknown): Json | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined;
}

export function parseTime(v: unknown): number | undefined {
  if (typeof v === 'number' && isFinite(v)) return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string' && v.trim()) {
    const s = v.trim();
    if (/^\d+(\.\d+)?$/.test(s)) return parseTime(Number(s));
    const t = Date.parse(s.includes('T') || !s.includes(' ') ? s : s.replace(' ', 'T'));
    return isNaN(t) ? undefined : t;
  }
  return undefined;
}

export function historyFromJson(j: Json, index: number): HistoryItem | null {
  const startedAt = parseTime(
    j.started_at ?? j.call_time ?? j.called_at ?? j.start_time ?? j.call_date ?? j.date ?? j.created_at,
  );
  if (startedAt === undefined) return null;
  const durationSeconds = Math.max(0, Math.round(Number(j.duration_seconds ?? j.duration ?? j.call_duration ?? 0) || 0));
  const direction = pick(j, ['direction', 'call_type', 'type']);
  const status =
    pick(j, ['status', 'call_status']) ??
    (direction === 'missed' ? 'missed' : durationSeconds > 0 ? 'connected' : 'not_connected');
  const agentName = pick(j, ['agent_name', 'called_by', 'agent']) ?? str(obj(j.agent)?.name);
  return {
    key: pick(j, ['id', 'call_id', 'client_call_id']) ?? `${startedAt}-${index}`,
    startedAt,
    durationSeconds,
    status: status.toLowerCase(),
    direction,
    agentName,
    pending: false,
    clientCallId: pick(j, ['client_call_id']),
  };
}

export function leadFromJson(j: Json): Lead {
  const phone = pick(j, ['phone', 'mobile', 'phone_number', 'mobile_number', 'contact']) ?? '';
  const assigned = obj(j.assigned_agent) ?? obj(j.assigned_to) ?? obj(j.agent);
  const rawHistory = [j.call_logs, j.calls, j.call_history, j.history].find(Array.isArray) as unknown[] | undefined;
  const history = (rawHistory ?? [])
    .map((h, i) => (obj(h) ? historyFromJson(h as Json, i) : null))
    .filter((h): h is HistoryItem => h !== null)
    .sort((a, b) => b.startedAt - a.startedAt);
  return {
    id: pick(j, ['id', 'lead_id', '_id']) ?? phone,
    name: pick(j, ['name', 'customer_name', 'full_name', 'lead_name']) ?? 'Unknown',
    phone,
    priorityTag: pick(j, ['priorityTag', 'priority_tag']) ?? str(obj(j.priority)?.tag),
    status: pick(j, ['status', 'stage', 'lead_status']),
    source: pick(j, ['source', 'lead_source', 'channel']),
    assignedAgentId: pick(j, ['assigned_agent_id', 'agent_id']) ?? str(assigned?.id),
    assignedAgentName:
      pick(j, ['assigned_agent_name', 'agent_name', 'assigned_to', 'assigned_agent']) ?? str(assigned?.name),
    history,
  };
}


export function recordToHistory(r: CallRecord): HistoryItem {
  return {
    key: r.localId,
    startedAt: r.startedAt,
    durationSeconds: r.durationSeconds,
    status: callStatus(r),
    direction: r.direction,
    agentName: r.agentName,
    pending: !r.synced,
    clientCallId: r.localId,
  };
}

export function leadHistory(lead: Lead, local: CallRecord[]): HistoryItem[] {
  const serverIds = new Set(lead.history.map(h => h.clientCallId).filter(Boolean));
  const extra = local
    .filter(
      r =>
        r.leadId === lead.id &&
        !serverIds.has(r.localId) &&
        !lead.history.some(h => Math.abs(h.startedAt - r.startedAt) < 5000),
    )
    .map(recordToHistory);
  return [...extra, ...lead.history].sort((a, b) => b.startedAt - a.startedAt);
}


export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isToday(ms: number, now = new Date()): boolean {
  const d = new Date(ms);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

export function formatWhen(ms: number, now = new Date()): string {
  const d = new Date(ms);
  const h12 = d.getHours() % 12 || 12;
  const time = `${h12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
  if (isToday(ms, now)) return `Today ${time}`;
  const year = d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}, ${time}`;
}

export function historyLabel(h: Pick<HistoryItem, 'status' | 'durationSeconds'>): string {
  switch (h.status) {
    case 'connected':
    case 'answered':
    case 'completed':
      return `Talked ${formatDuration(h.durationSeconds)}`;
    case 'not_connected':
    case 'no_answer':
      return 'Not connected';
    case 'missed':
      return 'Missed';
    case 'rejected':
      return 'Rejected';
    default: {
      const label = h.status.replace(/_/g, ' ');
      const cap = label.charAt(0).toUpperCase() + label.slice(1);
      return h.durationSeconds > 0 ? `${cap} · ${formatDuration(h.durationSeconds)}` : cap;
    }
  }
}

export function statusLabel(r: CallRecord): string {
  return historyLabel({ status: callStatus(r), durationSeconds: r.durationSeconds });
}

export function initialOf(name: string): string {
  const t = name.trim();
  return t ? t[0].toUpperCase() : '#';
}
