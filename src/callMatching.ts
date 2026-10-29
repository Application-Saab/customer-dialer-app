import { AppConfig } from './config';
import type { NativeCallLogEntry } from './specs/NativeCallTracker';
import type { CallRecord, Lead, Session } from './types';
import { directionFromLogType, normalizePhone } from './utils';

export type DialAttempt = { phone: string; at: number };
export function matchCallLog(args: {
  entries: NativeCallLogEntry[];
  leads: Lead[];
  session: Pick<Session, 'agentId' | 'agentName' | 'agentPhone'>;
  isKnown: (localId: string) => boolean;
  dials?: DialAttempt[];
  trackAllLeadCalls?: boolean;
}): CallRecord[] {
  const trackAll = args.trackAllLeadCalls ?? AppConfig.trackAllLeadCalls;
  const byPhone = new Map<string, Lead>();
  for (const l of args.leads) {
    const n = normalizePhone(l.phone);
    if (n.length >= 7) byPhone.set(n, l);
  }

  const fresh: CallRecord[] = [];
  const seen = new Set<string>();
  const unusedDials = [...(args.dials ?? [])].sort((a, b) => a.at - b.at);
  const takeDial = (phone: string, startedAt: number): boolean => {
    const i = unusedDials.findIndex(
      d => d.phone === phone && startedAt >= d.at - 5000 && startedAt - d.at < AppConfig.dialMatchWindowMs,
    );
    if (i < 0) return false;
    unusedDials.splice(i, 1);
    return true;
  };

  const oldestFirst = [...args.entries].sort((a, b) => a.timestamp - b.timestamp);
  for (const e of oldestFirst) {
    const norm = normalizePhone(e.number ?? '');
    const lead = byPhone.get(norm);
    if (!lead || !e.timestamp) continue;

    const localId = `${args.session.agentId}|${norm}|${e.timestamp}`;
    const direction = directionFromLogType(e.type);
    const placedFromApp = direction === 'outgoing' && takeDial(norm, e.timestamp);
    if (args.isKnown(localId) || seen.has(localId)) continue;
    seen.add(localId);
    if (!trackAll && !placedFromApp) continue;

    fresh.push({
      localId,
      agentId: args.session.agentId,
      agentName: args.session.agentName,
      agentPhone: args.session.agentPhone,
      leadId: lead.id,
      leadName: lead.name,
      phone: lead.phone,
      direction,
      startedAt: e.timestamp,
      durationSeconds: Math.max(0, Math.round(e.duration || 0)),
      placedFromApp,
      sim: e.phoneAccountId || undefined,
      synced: false,
    });
  }
  return fresh;
}
