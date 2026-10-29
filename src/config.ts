
export const AppConfig = {
  checkAgentPath: '/agents/check',
  sendOtpPath: '/otp/send',
  verifyOtpPath: '/otp/verify',
  leadsPath: '/api/leads/priority/leads',
  callLogsPath: '/api/leads/call-logs',
  agentsPath: '/api/leads/agents',
  requestTimeoutMs: 20_000,

  otpLength: 4,
  otpResendSeconds: 30,

  defaultCountryCode: '91',
  matchDigits: 10,

  trackAllLeadCalls: true,
  callLogLookbackMs: 3 * 24 * 3600 * 1000,
  retainSyncedMs: 30 * 24 * 3600 * 1000,
  foregroundSyncMs: 60_000,
  dialMatchWindowMs: 2 * 60 * 1000,
} as const;
