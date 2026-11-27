# 2. Video script (must be under 3 minutes)

The video has to show one full booking:
**caller gives phone number → agent checks availability → agent books → booking shows on the dashboard.**

Aim for about 2 minutes 30 seconds. One clean take is better than a perfect one.

---

## Before you press record

- [ ] Both terminal windows are running (see `01_setup_and_run.md`).
- [ ] Chrome is open at **http://localhost:5173** in a **full-screen window**. Hide bookmarks with Ctrl+Shift+B (Cmd+Shift+B on Mac).
- [ ] Click **Reset demo data** (top right). It gives a clean schedule.
- [ ] Headphones are on.
- [ ] Close Slack, WhatsApp, mail and anything else that can pop up notifications. Turn on Do Not Disturb.
- [ ] Make sure **no API keys are visible** anywhere on screen (close the `.env` file and the terminals, or move them off screen).

### Recording tool: Asha's voice MUST be in the video

Her voice comes out of the computer, so the recorder has to capture **system audio** as well as your mic.

- **Easiest: Loom** (free, https://www.loom.com). Choose "Screen" and "Full screen", turn the mic on, and enable system audio when asked.
- **Mac alternative:** OBS Studio (free). The built-in Cmd+Shift+5 recorder does **not** capture system audio, so don't use it.
- **Windows alternative:** Win+Alt+R (Xbox Game Bar) records system audio and mic.

**Do a 15-second test recording first** and play it back. Can you hear both yourself and Asha? If not, fix the recorder before the real take.

---

## The take

Speak clearly and a little slower than normal. Wait for Asha to finish before you answer.
The lines in **bold** are what you say. Lines in *italics* are what to do or point at.

### Part 1: Intro (0:00 to 0:20), talking to the camera/recording, not to Asha

> **"This is a voice receptionist for a clinic. It's built with Pipecat, using ElevenLabs for speech-to-text and text-to-speech, and Google Gemini as the LLM."**

*Move the mouse over the left panel.*

> **"On the left are the doctors and their open slots for the week. On the right are the appointments. Both update live while I'm on the call."**

### Part 2: The call (0:20 to about 2:15)

*Click **Try call**. The phone slides in and rings.*

Asha greets you, something like "Hi, this is Asha from Sunrise Clinic, how can I help?"

> **"Hi, I'd like to book an appointment with a cardiologist on Monday."**

*While she checks, point at the grid: Dr. Arjun Mehta's row turns yellow with "Asha is checking".*

She offers two or three times.

> **"Ten thirty in the morning works."**

She asks for the patient's name.

> **"Rohit Sharma."**

She asks for your mobile number.

> **"Nine eight seven six five, four three two one zero."**

She reads it back digit by digit and asks if it's right. *This is the key moment, so let it play fully.*

> **"Yes, that's correct."**

She may repeat the doctor, day and time and ask you to confirm.

> **"Yes, please book it."**

*Now point at three things, slowly:*
1. *The booking card that appears inside the phone.*
2. *The slot in the grid that turned yellow.*
3. *The new row on the right marked "Just booked".*

> **"That's all, thank you."**

She says goodbye and the call ends by itself. If it doesn't end within a few seconds, click the red **End** button.

### Part 3: Wrap-up (about 2:15 to 2:40)

*Click the **Call log** tab on the right, then click the call that just finished to open its transcript.*

> **"Every call is saved with its transcript. The agent only identifies the caller by the number they say, and it always reads the number back before booking or cancelling. Thanks for watching."**

*Stop recording.*

---

## If the conversation goes differently

Asha is an AI, so her exact words change every time. Just answer naturally.

| If Asha... | Say |
|------------|-----|
| asks for your number before the doctor | Give the number (same as above), then continue. |
| offers times but not 10:30 | Pick the first time she offers. |
| says there are no slots on Monday | **"What about Wednesday?"** and pick the first time. |
| reads the number back wrong | **"No, it's nine eight seven six five, four three two one zero."** She will read it again. |
| goes quiet for more than 5 seconds | **"Hello?"** If still nothing, end the call, click Reset demo data and start again. |
| mishears you | Repeat the sentence more slowly. |

If a take goes badly, click **Reset demo data** and record again. Don't edit the video. A single uncut take is more convincing.

## Optional, only if the video is still under 2:30

After the booking, before saying "That's all":

> **"Actually, I need to cancel that appointment."**

She asks for or confirms the number, then cancels. *Point at the row on the right turning red and struck through.*

## Send back

- The video file (MP4), or a Loom share link with viewing set to "Anyone with the link".
- Its exact length.
- Anything that looked odd during the call.
