import NativeCallTracker from './specs/NativeCallTracker';
import { AppConfig } from './config';
import type { CallRecord, Lead, Session } from './types';
import { leadFromJson, normalizePhone, toApiPayload } from './utils';

export class ApiError extends Error {
  constructor(message: string, readonly statusCode?: number, readonly network = false) {
    super(message);
  }
  get isAuth() {
    return this.statusCode === 401 || this.statusCode === 403;
  }
}

export type AgentInfo = { name: string };

let baseUrlCache: string | undefined;
export function apiBaseUrl(): string {
  if (baseUrlCache === undefined) baseUrlCache = NativeCallTracker.getApiBaseUrl().replace(/\/+$/, '');
  return baseUrlCache;
}

async function request(path: string, init: RequestInit, token?: string): Promise<Response> {
  try {
    return await fetch(`${apiBaseUrl()}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch (e) {
    throw new ApiError('No internet connection', undefined, true);
  }
}

async function check(res: Response): Promise<void> {
  if (res.ok) return;
  if (res.status === 401 || res.status === 403) {
    throw new ApiError('Session expired, please log in again', res.status);
  }
  const body = (await res.text().catch(() => '')).slice(0, 160);
  throw new ApiError(`Server error ${res.status}: ${body}`, res.status);
}

async function json(res: Response, what: string): Promise<any> {
  try {
    return await res.json();
  } catch {
    throw new ApiError(`${what} response was not valid JSON`);
  }
}

function serverMessage(body: any): string | undefined {
  const m = body?.message ?? body?.error ?? body?.detail;
  return typeof m === 'string' && m.trim() ? m.trim() : undefined;
}

/** API 4: Send OTP */
export async function sendOtp(phone: string): Promise<{ requestId?: string }> {
  const url = 'https://horaservices.com/api/user/otp_generate';

  console.log('📤 OTP API URL:', url);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        phone: normalizePhone(phone),
      }),
    });

    console.log('📥 OTP API STATUS:', res.status);

    const body = await res.json().catch(() => ({}));

    console.log('📥 OTP API RESPONSE:', body);

    if (!res.ok || body?.error === true) {
      const message = serverMessage(body) ?? 'Failed to send OTP';
      console.log('❌ OTP API ERROR:', message);
      throw new ApiError(message, res.status);
    }

    console.log('✅ OTP API SUCCESS');

    return {
      requestId: body?.request_id ?? body?.requestId ?? body?.otp_id ?? body?.session_id,
    };
  } catch (e) {
    console.log('❌ OTP API FAILED:', e);

    if (e instanceof ApiError) {
      throw e;
    }

    throw new ApiError(
      `OTP connection failed: ${(e as Error)?.message ?? 'Unknown network error'}`,
      undefined,
      true,
    );
  }
}

/** API 4: Verify OTP */
export async function verifyOtp(
  phone: string,
  otp: string,
  requestId?: string,
): Promise<{ token?: string }> {
  const url = 'https://horaservices.com/api/user/otp_verify';

  console.log('🟡 VERIFY OTP START');
  console.log('📤 VERIFY OTP URL:', url);
  console.log('📤 VERIFY OTP PHONE:', normalizePhone(phone));

  try {
    const payload = {
      phone: normalizePhone(phone),
      otp,
      role: 'customer',
      isTeamMember: true,
    };

    console.log('📤 VERIFY OTP REQUEST BODY:', { ...payload, otp: '******' });

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });

    console.log('📥 VERIFY OTP STATUS:', res.status);

    const body = await res.json().catch(() => ({}));

    console.log('📥 VERIFY OTP RESPONSE:', body);

    if (!res.ok || body?.error === true) {
      const message = serverMessage(body) ?? 'OTP verification failed';
      console.log('❌ VERIFY OTP API ERROR:', message);
      throw new ApiError(message, body?.status ?? res.status);
    }

    const token = body?.token ?? body?.data?.token;

    console.log('✅ VERIFY OTP SUCCESS');
    console.log('🔑 TOKEN RECEIVED:', Boolean(token));

    return {
      token: token ? String(token) : undefined,
    };
  } catch (e) {
    console.log('🔴 VERIFY OTP FAILED:', e);

    if (e instanceof ApiError) {
      throw e;
    }

    throw new ApiError(
      `OTP verification connection failed: ${(e as Error)?.message ?? 'Unknown error'}`,
      undefined,
      true,
    );
  }
}


export async function fetchLeads(
  session: Session,
  agentName: string | null = session.agentName, // Phone ki jagah Name
): Promise<Lead[]> {
  const timestamp = new Date().toISOString();
  // Query param key ko 'agent_name' kar dein
  const q = agentName ? `?agent_name=${encodeURIComponent(agentName)}` : '';
  const path = `${AppConfig.leadsPath}${q}`;
  const url = `${apiBaseUrl()}${path}`;

  console.log(`\n🚀 [${timestamp}] [fetchLeads] Initiating API Request`);
  console.log(`📥 [fetchLeads] Parameters:`, { agentName });
  console.log(`📤 [fetchLeads] Full URL:`, url);

  try {
    const res = await request(path, { method: 'GET' }, session.token);
    await check(res);

    const body = await json(res, 'Leads');
    const raw = Array.isArray(body) ? body : body?.data ?? body?.leads ?? body?.results;

    if (!Array.isArray(raw)) {
      throw new ApiError('Leads response was not in the expected format');
    }

    const leads = raw
      .filter((x: unknown) => x && typeof x === 'object')
      .map((x: Record<string, unknown>) => leadFromJson(x))
      .filter((l: Lead) => l.phone !== '');

    console.log(`✅ [${new Date().toISOString()}] [fetchLeads] Success! Fetched ${leads.length} leads.`);
    return leads;
  } catch (e) {
    console.log(`🔴 [${new Date().toISOString()}] [fetchLeads] API FAILED:`, e);
    throw e;
  }
}

export async function fetchLeadsPage(
  session: Session,
  agentName: string | null = session.agentName, // Phone ki jagah Name
  page = 1,
  limit = 40,
  search = '',
  tag = '',
): Promise<{
  leads: Lead[];
  pagination: LeadsPagination;
  counts: { priorities: Record<string, number> };
}> {
  const timestamp = new Date().toISOString();
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });

  if (agentName) {
    // Query param key 'agent_name' set karein
    params.set('agent_name', agentName);
  }

  if (search) params.set('search', search);

  if (tag && tag !== 'ALL') {
    params.set('tag', tag);
  }

  const path = `${AppConfig.leadsPath}?${params.toString()}`;
  const url = `${apiBaseUrl()}${path}`;

  console.log(`\n🚀 [${timestamp}] [fetchLeadsPage] Initiating Paginated API Request`);
  console.log(`📥 [fetchLeadsPage] Query Params:`, { agentName, page, limit, search });
  console.log(`📤 [fetchLeadsPage] Full URL:`, url);

  try {
    const res = await request(path, { method: 'GET' }, session.token);
    await check(res);

    const body = await json(res, 'Leads');
    const raw = Array.isArray(body)
      ? body
      : body?.data ?? body?.leads ?? body?.results;

    if (!Array.isArray(raw)) {
      throw new ApiError('Leads response was not in the expected format');
    }

    const leads = raw
      .filter((x: unknown) => x && typeof x === 'object')
      .map((x: Record<string, unknown>) => leadFromJson(x))
      .filter((l: Lead) => l.phone !== '');

    const pagination = body?.pagination ?? {
      currentPage: page,
      perPage: limit,
      totalItems: leads.length,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: page > 1,
    };

    console.log(`✅ [${new Date().toISOString()}] [fetchLeadsPage] Success! Page: ${page}, Fetched Leads: ${leads.length}`, {
      pagination,
    });

    return {
      leads,
      pagination,
      counts: body?.counts ?? { priorities: {} },
    };
  } catch (e) {
    console.log(`🔴 [${new Date().toISOString()}] [fetchLeadsPage] API FAILED:`, e);
    throw e;
  }
}




/** API 5: Unique agents (dropdown ke liye) */
export async function fetchAgents(session: Session): Promise<AgentInfo[]> {
  const url = `${apiBaseUrl()}${AppConfig.agentsPath}`;
  console.log('📤 FETCH AGENTS API URL:', url);

  try {
    const res = await request(AppConfig.agentsPath, { method: 'GET' }, session.token);
    await check(res);

    const body = await json(res, 'Agents');
    const raw = Array.isArray(body) ? body : body?.data;

    if (!Array.isArray(raw)) {
      throw new ApiError('Agents response was not in the expected format');
    }

    return raw
      .filter((a: any) => a?.name)
      .map((a: any) => ({
        name: String(a.name).trim(),
      }));
  } catch (e) {
    console.log('🔴 FETCH AGENTS API FAILED:', e);
    throw e;
  }
}

/** API 3. POST call logs. 2xx = saved; 409 = already saved (duplicate client_call_id). */
export async function postCall(session: Session, record: CallRecord): Promise<void> {
  const url = 'https://horaservices.com/api/leads/call-logs';
  const payload = toApiPayload(record);

  console.log('🟡 POST CALL API START');
  console.log('📤 POST CALL API URL:', url);
  console.log('📤 POST CALL RECORD ID:', record.localId);
  console.log('📤 POST CALL REQUEST BODY:', payload);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: JSON.stringify(payload),
    });

    console.log('📥 POST CALL STATUS:', res.status);

    if (res.status === 409) {
      console.log('ℹ️ CALL ALREADY SAVED (409)');
      return;
    }

    if (!res.ok) {
      const responseText = await res.clone().text().catch(() => '');
      console.log('❌ POST CALL RESPONSE:', responseText);
    }

    await check(res);

    console.log('✅ POST CALL API SUCCESS');
  } catch (e) {
    console.log('🔴 POST CALL API FAILED:', e);

    if (e instanceof ApiError) {
      throw e;
    }

    // fetch() khud fail hua (network / DNS / SSL / cleartext)
    throw new ApiError(
      `POST call connection failed: ${(e as Error)?.message ?? 'Unknown network error'}`,
      undefined,
      true,
    );
  }
}


// my pagination api 


export type LeadsPagination = {
  currentPage: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
};