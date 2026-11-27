# 1. Setup and run

Use a laptop with **Google Chrome**, a working **microphone** and **headphones**.
Headphones matter: without them the AI hears itself through the speakers and
interrupts itself.

## A. Install these once

| Tool | Check if you have it | Get it |
|------|----------------------|--------|
| Python 3.11, 3.12 or 3.13 (not 3.14) | `python3 --version` | https://www.python.org/downloads/ |
| Node.js 20 or newer | `node --version` | https://nodejs.org (LTS) |

On Windows, use `python` instead of `python3` in every command below.

## B. Get two API keys (both free)

**Google Gemini key**
1. Open https://aistudio.google.com/apikey and sign in with a Google account.
2. Click **Create API key** and copy it.

**ElevenLabs key**
1. Sign up at https://elevenlabs.io (the free plan is enough for a few test calls).
2. Click your profile (bottom left), then **API Keys**, then **Create API key**.
3. Turn on access for **Text to Speech** and **Speech to Text**, then copy the key.

Keep both keys private. Never paste them into chat groups or into the video.

## C. Start the backend (Terminal window 1)

Unzip the project folder you were sent, open a terminal **inside it**, then run:

```bash
cd backend
python3 -m venv .venv
```

Mac / Linux:
```bash
source .venv/bin/activate
```

Windows (PowerShell):
```bash
.venv\Scripts\Activate.ps1
```

Then:
```bash
pip install -r requirements.txt
```

This takes 2 to 5 minutes the first time.

Now create the settings file:

Mac / Linux:
```bash
cp .env.example .env
```

Windows:
```bash
copy .env.example .env
```

Open the new `.env` file in any text editor and paste your keys after the `=` signs:

```
ELEVENLABS_API_KEY=paste-elevenlabs-key-here
GOOGLE_API_KEY=paste-google-key-here
```

Leave the other lines as they are and save the file. Then start it:

```bash
python bot.py
```

Wait until you see **"Bot ready!"**. Leave this window open.

## D. Start the dashboard (Terminal window 2)

Open a **second** terminal inside the project folder:

```bash
cd frontend
npm install
npm run dev
```

Leave this window open too.

## E. Test call

1. Open **http://localhost:5173** in Chrome.
2. Top right should say **"Asha is on the desk"** with a green dot.
   If it says **"Backend offline"**, window 1 is not running.
3. Click **Try call**, then **Allow** the microphone.
4. You hear a ringing tone, then Asha greets you.
5. Say "Hi, which doctors are free tomorrow?" and check that she answers.
6. Click the red **End** button.

If that works, you are ready for the video.

## Common problems

| Problem | Fix |
|---------|-----|
| Ringing never stops | Check window 1 for a red error. Usually a key in `.env` is wrong or has spaces. Fix it, stop with Ctrl+C, run `python bot.py` again. |
| "Microphone access is blocked" | Click the lock icon left of the address bar, then set Microphone to Allow, then reload. |
| Asha keeps cutting herself off | Use headphones. |
| Asha does not hear you | Check that Chrome's mic is your real mic: chrome://settings/content/microphone |
| `pip install` fails on Python 3.14 | Install Python 3.13 and recreate the `.venv` folder. |
| ElevenLabs "quota exceeded" | The free credits ran out. Make a new free account or ask for another key. |
