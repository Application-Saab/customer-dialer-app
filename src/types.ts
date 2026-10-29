export type HistoryItem = {
  key: string;
  startedAt: number;
  durationSeconds: number;
  status: string;
  direction?: string;
  agentName?: string;
  pending: boolean;
  clientCallId?: string;
};

export type Lead = {
  id: string;
  name: string;
  phone: string;
  status?: string;
  source?: string;
  assignedAgentId?: string;
  assignedAgentName?: string;
  priorityTag?: string;
  history: HistoryItem[];
};

export type Direction = 'outgoing' | 'incoming' | 'missed' | 'rejected' | 'other';
export type CallStatus = 'connected' | 'not_connected' | 'missed' | 'rejected';

export type CallRecord = {
  localId: string;
  agentId: string;
  agentName?: string;
  agentPhone?: string;
  leadId?: string;
  leadName?: string;
  phone: string;
  direction: Direction;
  startedAt: number;
  durationSeconds: number;
  placedFromApp: boolean;
  sim?: string;
  synced: boolean;
  lastError?: string;
};

export type Agent = {
  id: string;
  name: string;
  phone: string;
};

export type Session = {
  token?: string;
  agentId: string;
  agentName: string;
  agentPhone: string;
};

export type OtpChallenge = {
  agent: Agent;
  requestId?: string;
  sentAt: number;
};
