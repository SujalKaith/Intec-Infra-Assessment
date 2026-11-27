# Sunrise Clinic: voice front desk

A voice agent that answers a clinic's phone. Callers talk to **Asha**, who checks
doctor availability, books appointments and cancels them. A dashboard shows the
schedule and bookings changing live while the call happens.

- **Voice pipeline:** Pipecat (Python)
- **Speech-to-text:** ElevenLabs Scribe (realtime)
- **Text-to-speech:** ElevenLabs
- **LLM:** Google Gemini (Pipecat's default Gemini Flash model, free tier key). Override with `GOOGLE_MODEL`.
- **VAD:** Silero
- **Frontend:** React + Vite, Pipecat JS client over WebRTC
- **Data:** SQLite (mock doctors and a rolling 7-day schedule, seeded on first run)

## How it works

```
Browser mic ──WebRTC──▶ Pipecat transport
                          │
                          ▼
                 ElevenLabs STT (realtime)      speech → text
                          ▼
                 User turn aggregator           Silero VAD decides when the caller stopped
                          ▼
                 Gemini LLM  ◀──▶ tools         check_doctor_availability
                          │                     book_appointment
                          │                     find_my_appointments
                          │                     cancel_appointment
                          │                     end_call
                          ▼
                 ElevenLabs TTS                 text → speech
                          ▼
Browser speaker ◀─WebRTC── transport output
```

- The caller is identified **only by the mobile number they say**. The agent reads
  it back in two groups of five digits and waits for a yes. The booking and cancel
  tools take a `phone_confirmed_by_caller` flag and refuse to run without it, so the
  rule is enforced in code and not only in the prompt.
- Spoken numbers are normalised in code (`"nine eight double one..."`, `+91 ...`).
- A slot can only be booked once. A partial unique index in SQLite guarantees this
  even if two calls race for the same slot.
- Every booking, cancellation and tool call goes onto an in-process event bus. The
  dashboard listens over Server-Sent Events (`/api/events`), so rows light up the
  moment the agent acts.
- The transcript in the phone UI comes from Pipecat's RTVI events on the WebRTC data
  channel: the caller's live transcription and the agent's sentences as they are spoken.
- When a call ends, its conversation is saved to SQLite under the session id and
  shown in the call log.

## Run it locally

You need **Python 3.11 to 3.13**, **Node 20+**, an **ElevenLabs API key** and a
**Google AI Studio API key** (free: https://aistudio.google.com/apikey).

### 1. Backend (voice agent + API) on port 7860

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # then paste your two API keys into .env
python bot.py
```

### 2. Dashboard on port 5173

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173, click **Try call** and allow the microphone.

Alternatively, run `npm run build` in `frontend/` once. The backend then serves the
dashboard itself at http://localhost:7860/app/.

**Reset demo data** in the top bar restores the original schedule, which is useful
before recording a demo.

## Project layout

```
backend/
  bot.py            Pipecat pipeline, system prompt, REST + SSE routes
  clinic/store.py   SQLite schema, seeding, booking rules, phone parsing
  clinic/tools.py   The LLM tools (function calling)
  clinic/events.py  Event bus that feeds the dashboard
frontend/
  src/lib/useCall.ts            Pipecat client: call states, transcript, mute
  src/lib/clinic.ts             Data fetching + live events
  src/components/Phone.tsx      Phone call screen
  src/components/VitalsTrace.tsx  Live voice waveform drawn as a monitor trace
  src/components/Schedule.tsx   Doctors × slots grid
  src/components/Register.tsx   Appointments and call log
```

## API

| Method | Path                | What it returns                                  |
| ------ | ------------------- | ------------------------------------------------ |
| POST   | `/start`            | Starts a bot session (used by the Pipecat client) |
| GET    | `/api/doctors`      | Doctors and every upcoming slot with its state   |
| GET    | `/api/appointments` | All appointments                                 |
| GET    | `/api/calls`        | Recent calls with transcripts                    |
| GET    | `/api/events`       | Server-Sent Events stream of live changes        |
| POST   | `/api/reset`        | Restores demo data                               |

API keys are read from `backend/.env`, which is git-ignored. Only `.env.example` is committed.
