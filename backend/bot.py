"""Voice front desk for a clinic, built with Pipecat.

Pipeline (one per call):

    browser mic --WebRTC--> transport.input()
        -> ElevenLabs realtime STT          speech -> text
        -> user context aggregator           Silero VAD + turn detection
        -> Gemini LLM                         decides what to say / which tool to call
        -> ElevenLabs TTS                     text -> speech
        -> transport.output() --WebRTC--> browser speaker
        -> assistant context aggregator       records what was actually said

Run:  python bot.py      (serves the WebRTC offer endpoint and the REST API on :7860)
"""

import os
import uuid
from pathlib import Path

from dotenv import load_dotenv
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from loguru import logger
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.frames.frames import LLMRunFrame
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.worker import PipelineParams, PipelineWorker
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import (
    LLMContextAggregatorPair,
    LLMUserAggregatorParams,
)
from pipecat.runner.run import app
from pipecat.runner.types import RunnerArguments
from pipecat.runner.utils import create_transport
from pipecat.services.elevenlabs.stt import ElevenLabsRealtimeSTTService
from pipecat.services.elevenlabs.tts import ElevenLabsTTSService
from pipecat.services.google.llm import GoogleLLMService
from pipecat.transports.base_transport import BaseTransport, TransportParams
from pipecat.workers.runner import WorkerRunner

from clinic.events import bus
from clinic.store import store
from clinic.tools import TOOLS, today_line

load_dotenv(override=True)

CLINIC_NAME = os.getenv("CLINIC_NAME", "Sunrise Clinic")
AGENT_NAME = os.getenv("AGENT_NAME", "Asha")

SYSTEM_PROMPT = f"""
You are {AGENT_NAME}, the phone receptionist at {CLINIC_NAME}, a multi-speciality clinic in
Bengaluru. You help callers check doctor availability, book appointments and cancel them.

How you speak:
- This is a phone call. Your words are spoken aloud, so never use emojis, lists, markdown or
  symbols. Keep each reply to one or two short sentences, then let the caller talk.
- Warm, calm and efficient, like a good front desk. Ask one question at a time.
- Say times naturally, like "Friday at 10:30 in the morning". Never say slot ids or
  appointment ids out loud.

The caller's identity:
- You know the caller ONLY by the mobile number they tell you on this call. There is no
  login and no caller ID. Before you book or cancel, ask for their 10 digit mobile number.
- Always read the number back in two groups of five digits, digit by digit, for example
  "nine eight one two three, four five six seven zero, is that right?" Only after the caller
  says yes, pass phone_confirmed_by_caller as true. If they correct you, read it back again.

Booking:
- Find out which doctor or speciality they need (or their problem, and suggest the right
  doctor), and which day suits them. Use check_doctor_availability, then offer two or three
  times, not more.
- You also need the patient's name. Before booking, briefly repeat doctor, day and time.
- After booking, tell them the doctor, day, time and room number.

Cancelling:
- Get and confirm the phone number, then call cancel_appointment. If they have several
  appointments, ask which one and call it again with that appointment.

Other rules:
- Never invent doctors, times or bookings. Only use what the tools return.
- If a tool says something failed, explain simply and offer the next best option.
- You cannot give medical advice. For an emergency, tell them to call 112 or go to the
  nearest emergency room.
- When the caller is done, say a short goodbye and then call end_call.

{today_line()}
""".strip()


async def run_bot(transport: BaseTransport, runner_args: RunnerArguments) -> None:
    logger.info("Starting clinic voice agent")
    session_id = runner_args.session_id or uuid.uuid4().hex

    stt = ElevenLabsRealtimeSTTService(
        api_key=os.getenv("ELEVENLABS_API_KEY"),
        settings=ElevenLabsRealtimeSTTService.Settings(
            # Bias recognition toward words this caller is likely to say.
            keyterms=["appointment", "cardiologist", "dermatologist", "pediatrician",
                      "orthopedic", "Mehta", "Iyer", "Kapoor", "Nair", "Sen", "Rao"],
        ),
    )

    tts_settings = {"voice": os.getenv("ELEVENLABS_VOICE_ID") or "EXAVITQu4vr4xnSDxMaL"}
    if os.getenv("ELEVENLABS_TTS_MODEL"):
        tts_settings["model"] = os.getenv("ELEVENLABS_TTS_MODEL")
    tts = ElevenLabsTTSService(
        api_key=os.getenv("ELEVENLABS_API_KEY"),
        settings=ElevenLabsTTSService.Settings(**tts_settings),
    )

    llm_settings = {"system_instruction": SYSTEM_PROMPT}
    if os.getenv("GOOGLE_MODEL"):
        llm_settings["model"] = os.getenv("GOOGLE_MODEL")
    llm = GoogleLLMService(
        api_key=os.getenv("GOOGLE_API_KEY"),
        settings=GoogleLLMService.Settings(**llm_settings),
    )

    # Tools listed on the context are registered with the LLM service automatically.
    context = LLMContext(tools=TOOLS)
    user_aggregator, assistant_aggregator = LLMContextAggregatorPair(
        context,
        user_params=LLMUserAggregatorParams(vad_analyzer=SileroVADAnalyzer()),
    )

    pipeline = Pipeline(
        [
            transport.input(),
            stt,
            user_aggregator,
            llm,
            tts,
            transport.output(),
            assistant_aggregator,
        ]
    )

    worker = PipelineWorker(
        pipeline,
        params=PipelineParams(enable_metrics=True, enable_usage_metrics=True),
    )
    runner = WorkerRunner(handle_sigint=runner_args.handle_sigint)
    await runner.add_workers(worker)

    @worker.rtvi.event_handler("on_client_ready")
    async def on_client_ready(rtvi):
        store.start_call(session_id)
        bus.publish("call.connected", {"session_id": session_id})
        context.add_message({
            "role": "developer",
            "content": f"Greet the caller in one short sentence as {AGENT_NAME} from "
                       f"{CLINIC_NAME} and ask how you can help.",
        })
        await worker.queue_frames([LLMRunFrame()])

    @transport.event_handler("on_client_disconnected")
    async def on_client_disconnected(transport, client):
        logger.info("Caller hung up")
        store.end_call(session_id, context.get_messages())
        bus.publish("call.ended", {"session_id": session_id})
        await runner.cancel()

    await runner.run()


async def bot(runner_args: RunnerArguments):
    """Entry point the Pipecat dev runner calls once per WebRTC session."""
    transport_params = {
        "webrtc": lambda: TransportParams(audio_in_enabled=True, audio_out_enabled=True),
    }
    try:  # evals are optional; only wire the transport if the extra is installed
        from pipecat.evals.transport import EvalTransportParams

        transport_params["eval"] = lambda: EvalTransportParams(
            audio_in_enabled=True, audio_out_enabled=True
        )
    except ImportError:
        pass

    transport = await create_transport(runner_args, transport_params)
    await run_bot(transport, runner_args)


# ---------------------------------------------------------------------------
# REST + live events for the dashboard, served by the same FastAPI app the
# Pipecat runner uses for /start and /api/offer.
# ---------------------------------------------------------------------------

store.seed()


@app.get("/api/doctors")
async def api_doctors():
    return {"doctors": store.doctors(), "slots": store.schedule()}


@app.get("/api/appointments")
async def api_appointments():
    return {"appointments": store.appointments()}


@app.get("/api/events")
async def api_events():
    return StreamingResponse(
        bus.stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/calls")
async def api_calls():
    return {"calls": store.calls()}


@app.post("/api/reset")
async def api_reset():
    """Restore demo data (handy before recording a demo)."""
    store.seed(reset=True)
    bus.publish("data.reset")
    return {"ok": True}


_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if _dist.exists():
    app.mount("/app", StaticFiles(directory=_dist, html=True), name="dashboard")


if __name__ == "__main__":
    from pipecat.runner.run import main

    main()
