# Hora Dialer — Phase 1 (React Native)

Android app for the customer team. React Native 0.87, TypeScript, Android only.

## App flow

1. **Login with phone + OTP.** The agent enters their mobile number. The app checks it is a registered agent (**API 1**). If it is, the app sends an OTP (**API 4**). The agent enters the OTP, which is verified with **API 4**, and the dashboard opens. If the number isn't registered, no OTP is sent and the agent sees "not registered, contact your admin".
2. **Dashboard.** Leads from **API 2** show the lead's name, phone number, assigned agent and last call. The agent can search by lead, number or agent. Tapping a lead opens its detail page: assigned agent, status, source, totals, and the full call history (date, time, duration, outcome, which agent called) from **API 2**.
3. **Call.** Every lead has a **Call** button. Tapping it places the call from the phone's SIM. When the call ends, Android writes it to the call log, and the app reads the exact start time, talk duration and outcome. It sends those to **API 3**. The new call appears in the lead's history straight away, marked "Not sent yet" until API 3 confirms it.

Calls are sent oldest first and retried automatically when the phone is offline, so none are lost. Calls to numbers that aren't leads are never read or sent, so agents' personal calls stay private.

Calling and call-log reading use a small native module in this repo (`NativeCallTrackerModule.kt`), not a third-party package. "Record" here means logging the call details. Recording the call audio is Phase 2, because Android blocks call audio recording for most apps.

## Internal API contract (adapt in `src/api.ts`)

Endpoint paths are set in `src/config.ts`. Everything about request and response shapes is in `src/api.ts`. API 2 field names are in `leadFromJson` and `historyFromJson` in `src/utils.ts`. All requests are JSON. If API 4 returns a token, every later request sends `Authorization: Bearer <token>`.

### API 1: check agent — `POST /agents/check`
```json
// request
{ "phone": "9845000099", "country_code": "91" }
// registered
200 { "registered": true, "agent": { "id": "AG-07", "name": "Ravi Kumar" } }
// not registered
404   or   200 { "registered": false }
```
Also accepted: `exists` or `is_registered` instead of `registered`, and `agent_id`/`name` at the top level.

### API 4: send OTP — `POST /otp/send`
```json
{ "phone": "9845000099", "country_code": "91" }
200 { "request_id": "abc" }      // request_id optional; sent back on verify
429 = too many requests
```

### API 4: verify OTP — `POST /otp/verify`
```json
{ "phone": "9845000099", "country_code": "91", "otp": "123456", "request_id": "abc" }
200 { "verified": true, "token": "eyJ..." }     // token optional (see Security below)
400 / 401 / 422  or  200 { "verified": false, "message": "..." }  -> message shown to agent
```

### API 2: leads with history — `GET /leads?agent_id=AG-07&agent_phone=9845000099`
```json
{ "data": [
  { "id": "L-1002", "name": "Rahul Verma", "phone": "9845000002", "status": "Follow-up", "source": "WhatsApp",
    "assigned_agent_name": "Meena Iyer",
    "call_logs": [
      { "id": "C-1", "started_at": "2026-10-12T05:30:00Z", "duration_seconds": 214,
        "status": "connected", "direction": "outgoing", "agent_name": "Meena Iyer",
        "client_call_id": "AG-08|9845000002|1760247000000" }
    ] }
] }
```
- **The list:** a bare array, or one wrapped in `data`, `leads` or `results`.
- **Assigned agent:** `assigned_agent_name`, `agent_name` or `assigned_to`, or an object `assigned_agent: {id, name}`.
- **History array:** `call_logs`, `calls`, `call_history` or `history`.
- **Time field:** `started_at`, `call_time`, `called_at` or `date`. ISO-8601 with a timezone (e.g. `...Z` or `+05:30`) or epoch seconds/ms. A time with no timezone is read as the phone's local time.
- **Duration:** `duration_seconds` or `duration`.
- **`status`:** any value. `connected`, `not_connected`, `missed` and `rejected` get friendly labels. Other values are shown as-is.
- **`client_call_id`:** return it if you store it. It's how the app knows a call it sent is already in the history. Without it, the app matches on start time (±5 s).

The app decides which leads to request; your API decides which leads the agent gets back.

### API 3: save call — `POST /call-logs`
```json
{
  "client_call_id": "AG-07|9845000001|1760360000000",
  "agent_id": "AG-07",
  "agent_phone": "9845000099",
  "lead_id": "L-1001",
  "phone": "+91 98450 00001",
  "direction": "outgoing",          // outgoing | incoming | missed | rejected | other
  "status": "connected",            // connected | not_connected | missed | rejected
  "started_at": "2026-10-13T06:30:00.000Z",   // UTC
  "ended_at":   "2026-10-13T06:33:05.000Z",
  "duration_seconds": 185,          // talk time; 0 if not answered
  "placed_from_app": true,          // false = phone's own dialer or an incoming call
  "sim": "1"
}
```
- **Success:** any 2xx response.
- **Duplicates:** return 409 if `client_call_id` already exists. The app treats that as saved, so a unique index on `client_call_id` makes retries safe.
- **Expired session:** 401 or 403 logs the agent out. Unsent calls stay on the phone and go after the next login.

### Security
API 4 should issue a token on successful OTP verification, and APIs 2 and 3 should require it. Without a token, anyone who knows an agent ID could read leads or post calls.

## What gets tracked
By default (`trackAllLeadCalls: true` in `src/config.ts`), the app reports every call with a lead found in the phone's call log:
- calls started with the app's Call button (`placed_from_app: true`)
- calls to a lead from the phone's own dialer
- incoming and missed calls from leads

Set it to `false` to report only calls started from the app.

## Build the APK

**Option A: on GitHub (no local setup).** Push this folder to a GitHub repo. Open **Actions → Build APK → Run workflow** and enter your API base URL. Download `app-release.apk` from the run's artifacts.

**Option B: on a machine with Node 22, JDK 17 and the Android SDK** (Android Studio installs the SDK).
```bash
npm install
cd android
./gradlew assembleRelease -PapiBaseUrl=https://crm.yourdomain.com/api
# -> android/app/build/outputs/apk/release/app-release.apk
```
To develop on a connected phone or emulator, run `npx react-native run-android`. Its default API URL is `http://10.0.2.2:8080`, which is the mock server on your PC as seen from the emulator.

### Host it on your server
Copy `app-release.apk` to a URL on your server, for example `https://crm.yourdomain.com/downloads/lead-dialer.apk`, and share the link. Agents open it on their phone, allow "Install unknown apps" for the browser once, and install. On first launch, allow **Phone** and **Call logs** access.

### Signing (do this before the first real rollout)
Android only installs an update over an existing app if it is signed with the same key. Create your own key once:
```bash
keytool -genkey -v -keystore android/app/lead-dialer.jks -keyalg RSA -keysize 2048 -validity 10000 -alias leaddialer
cp android/keystore.properties.example android/keystore.properties   # fill in the passwords
```
For GitHub builds, add these repository secrets instead:
- `KEYSTORE_BASE64`: the output of `base64 -w0 lead-dialer.jks`
- `KEYSTORE_PASSWORD`
- `KEY_ALIAS`
- `KEY_PASSWORD`

Keep the key out of git. It's already in `.gitignore`.

## Test without the real APIs
```bash
npm run mock-api     # python3; serves APIs 1–4 on port 8080
```
- **Agents:** registered agents are listed in `tool/mock_agents.json`. Put your own number there to log in.
- **Leads:** leads are in `tool/mock_leads.json`. Put real test numbers there to call.
- **OTP:** no SMS is sent. The OTP is always `123456` and is also printed in the terminal.
- **Received calls:** these are printed, saved to `tool/received_calls.jsonl`, and returned in API 2's history.

For a real phone on the same Wi-Fi, build with `-PapiBaseUrl=http://<your-PC-LAN-IP>:8080`.

## Checks
```bash
npm run typecheck
npx jest        # API 2 parsing, call matching, history merge, and the full flow:
                # unregistered number -> OTP login -> leads -> call -> API 3 -> offline retry
npm run lint
```

## Notes
- **Number matching:** numbers are matched on the last 10 digits. Change `matchDigits` and `defaultCountryCode` in `src/config.ts` for other countries.
- **Call times:** `started_at` is when dialling began, so it includes ring time. `duration_seconds` is talk time.
- **Calls from the phone's dialer:** these are picked up if the app is opened within 3 days (`callLogLookbackMs`).
- **Plain `http://` APIs:** these are allowed for office-network servers. Build with `-PallowHttp=false` to require https.
- **Play Store:** call-log apps are restricted there. This app is distributed directly as an APK, so that doesn't apply.
- **Platform:** the app is Android only. iOS doesn't let apps read the call log.

## Project layout
```
App.tsx                          login vs dashboard
src/config.ts                    API paths (API 1–4), OTP length, timings
src/api.ts                       all internal API calls (adapt here)
src/store.ts                     login flow, refresh loop, offline queue
src/callMatching.ts              call-log entries -> call records (leads only)
src/utils.ts                     API 2 parsing, history merge, formatting
src/screens/LoginScreen.tsx      phone -> OTP
src/screens/LeadsScreen.tsx      dashboard list
src/screens/LeadDetailScreen.tsx lead info + call history
src/screens/CallsScreen.tsx      my calls today
src/screens/HomeScreen.tsx       header, tabs, navigation
android/.../NativeCallTrackerModule.kt   place call + read call log
tool/                            mock APIs 1–4
.github/workflows/build-apk.yml  APK build on GitHub
```
