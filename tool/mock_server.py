#!/usr/bin/env python3
"""Stand-in for the four internal APIs, for testing the app before it is wired up.

    python3 tool/mock_server.py            # listens on 0.0.0.0:8080

API 1  POST /agents/check   registered agents come from tool/mock_agents.json
API 4  POST /otp/send       no SMS is sent: the OTP is printed here (always 123456)
API 4  POST /otp/verify
API 2  GET  /leads          leads from tool/mock_leads.json + every call received
API 3  POST /call-logs      printed and appended to tool/received_calls.jsonl

Put your own test numbers in the two JSON files.
"""
import json
import pathlib
import re
import secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

HERE = pathlib.Path(__file__).resolve().parent
AGENTS_FILE = HERE / "mock_agents.json"
LEADS_FILE = HERE / "mock_leads.json"
CALLS_FILE = HERE / "received_calls.jsonl"
OTP = "123456"
TOKENS = {}        # token -> agent
OTP_REQUESTS = {}  # request_id -> phone


def last10(phone):
    digits = re.sub(r"\D", "", str(phone or ""))
    return digits[-10:]


def agents():
    return {last10(a["phone"]): a for a in json.loads(AGENTS_FILE.read_text())}


def received_calls():
    if not CALLS_FILE.exists():
        return []
    return [json.loads(line) for line in CALLS_FILE.read_text().splitlines() if line.strip()]


class Handler(BaseHTTPRequestHandler):
    def _json(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _body(self):
        length = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(length) or b"{}")

    def _agent(self):
        auth = self.headers.get("Authorization", "")
        return TOKENS.get(auth.removeprefix("Bearer ").strip())

    def do_POST(self):
        path = urlparse(self.path).path
        body = self._body()

        if path == "/agents/check":  # API 1
            agent = agents().get(last10(body.get("phone")))
            if not agent:
                print(f"API 1  {body.get('phone')} -> not registered")
                return self._json(404, {"registered": False, "message": "Agent not found"})
            print(f"API 1  {body.get('phone')} -> {agent['name']}")
            return self._json(200, {"registered": True, "agent": {"id": agent["id"], "name": agent["name"]}})

        if path == "/otp/send":  # API 4
            request_id = secrets.token_hex(6)
            OTP_REQUESTS[request_id] = last10(body.get("phone"))
            print(f"API 4  OTP for {body.get('phone')}: {OTP}")
            return self._json(200, {"request_id": request_id})

        if path == "/otp/verify":  # API 4
            phone = OTP_REQUESTS.get(body.get("request_id"))
            if phone != last10(body.get("phone")) or body.get("otp") != OTP:
                return self._json(400, {"verified": False, "message": "Invalid or expired OTP"})
            token = secrets.token_hex(16)
            TOKENS[token] = agents()[phone]
            return self._json(200, {"verified": True, "token": token})

        if path == "/call-logs":  # API 3
            agent = self._agent()
            if not agent:
                return self._json(401, {"error": "unauthorized"})
            if any(c.get("client_call_id") == body.get("client_call_id") for c in received_calls()):
                return self._json(409, {"error": "duplicate"})
            body["agent_name"] = agent["name"]
            with CALLS_FILE.open("a") as f:
                f.write(json.dumps(body) + "\n")
            print(f"API 3  {agent['name']} -> {body.get('phone')}  "
                  f"{body.get('direction')}/{body.get('status')}  {body.get('duration_seconds')}s  "
                  f"at {body.get('started_at')}")
            return self._json(201, {"ok": True})

        self._json(404, {"error": "not found"})

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/leads":  # API 2
            if not self._agent():
                return self._json(401, {"error": "unauthorized"})
            calls = received_calls()
            leads = json.loads(LEADS_FILE.read_text())
            for lead in leads:
                lead["call_logs"] = lead.get("call_logs", []) + [
                    c for c in calls if c.get("lead_id") == lead["id"]
                ]
            print(f"API 2  leads for agent {parse_qs(url.query).get('agent_id', ['?'])[0]}")
            return self._json(200, {"data": leads})
        self._json(404, {"error": "not found"})


if __name__ == "__main__":
    print("Mock internal APIs on http://0.0.0.0:8080  (OTP is always 123456)")
    ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
