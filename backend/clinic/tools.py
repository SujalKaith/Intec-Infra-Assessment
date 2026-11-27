"""Function-calling tools the LLM can use during the call.

Pipecat turns each function's name, typed signature and docstring into the tool
schema, so the docstrings below are written for the model, not for humans.
Every handler reports back through ``params.result_callback``; that result is
added to the conversation and the LLM turns it into speech.
"""

from __future__ import annotations

from datetime import datetime

from loguru import logger
from pipecat.frames.frames import EndWorkerFrame
from pipecat.services.llm_service import FunctionCallParams

from clinic.events import bus
from clinic.store import (
    CLINIC_TZ,
    BookingError,
    is_valid_phone,
    normalize_phone,
    spoken_phone,
    store,
)

MAX_SLOTS_PER_DOCTOR = 6


def _say_time(starts_at: str) -> str:
    """'2026-11-27T10:30' -> 'Friday 27 November at 10:30 AM' (easy for TTS to read)."""
    dt = datetime.fromisoformat(starts_at)
    today = datetime.now(CLINIC_TZ).date()
    day = ("today" if dt.date() == today
           else "tomorrow" if (dt.date() - today).days == 1
           else f"{dt:%A} {dt.day} {dt:%B}")
    return f"{day} at {dt.strftime('%I:%M %p').lstrip('0')}"


def _activity(name: str, detail: str, **extra):
    """Tell the dashboard what the agent is doing right now."""
    bus.publish("agent.tool", {"tool": name, "detail": detail, **extra})


def _check_phone(phone_number: str, phone_confirmed_by_caller: bool) -> str | dict:
    """Return clean digits, or an error dict the LLM should act on."""
    digits = normalize_phone(phone_number)
    if not is_valid_phone(digits):
        return {"ok": False, "error": "invalid_phone",
                "message": f"'{phone_number}' is not a valid 10 digit mobile number. "
                           "Ask the caller to repeat it slowly."}
    if not phone_confirmed_by_caller:
        return {"ok": False, "error": "phone_not_confirmed",
                "message": f"Read the number back as {spoken_phone(digits)} and wait for the "
                           "caller to say it is correct before calling this tool again."}
    return digits


async def check_doctor_availability(params: FunctionCallParams, doctor: str = "", date: str = ""):
    """Look up open appointment slots.

    Call this whenever the caller asks which doctors are available, asks about a
    doctor or speciality, or before booking. Offer the caller two or three of the
    returned times, never read out the whole list.

    Args:
        doctor: Doctor name, speciality or symptom area as the caller said it,
            e.g. "Dr. Mehta", "cardiologist", "skin". Empty for all doctors.
        date: Day in YYYY-MM-DD format if the caller asked for a specific day.
            Empty to get the next open slots.
    """
    doctors = store.find_doctors(doctor)
    _activity("check_doctor_availability", doctor or "all doctors",
              doctor_ids=[d["id"] for d in doctors], date=date or None)
    if not doctors:
        await params.result_callback({
            "ok": False,
            "message": f"No doctor matches '{doctor}'.",
            "doctors_on_staff": [f"{d['name']} ({d['speciality']})" for d in store.doctors()],
        })
        return

    day = None
    if date:
        try:
            day = datetime.strptime(date, "%Y-%m-%d").date()
        except ValueError:
            await params.result_callback({"ok": False, "message": "Date must be YYYY-MM-DD."})
            return

    results = []
    for d in doctors:
        slots = store.open_slots([d["id"]], day=day, limit=MAX_SLOTS_PER_DOCTOR)
        results.append({
            "doctor": d["name"],
            "speciality": d["speciality"],
            "open_slots": [{"slot_id": s["id"], "time": _say_time(s["starts_at"])} for s in slots],
        })

    await params.result_callback({
        "ok": True,
        "date_filter": day.isoformat() if day else None,
        "results": results,
        "note": "slot_id is internal; never say it aloud. "
                "If a doctor has no slots on that day, suggest another day.",
    })


async def book_appointment(params: FunctionCallParams, slot_id: str, patient_name: str,
                           phone_number: str, phone_confirmed_by_caller: bool):
    """Book a slot for the caller.

    Only call this after the caller picked a time, told you the patient's name,
    and confirmed their phone number after you read it back to them.

    Args:
        slot_id: The slot_id from check_doctor_availability for the chosen time.
        patient_name: Name of the patient the appointment is for.
        phone_number: Caller's 10 digit mobile number, digits only.
        phone_confirmed_by_caller: True only if you read the number back and the
            caller said it is correct.
    """
    _activity("book_appointment", slot_id)
    phone = _check_phone(phone_number, phone_confirmed_by_caller)
    if isinstance(phone, dict):
        await params.result_callback(phone)
        return
    try:
        appt = store.book(phone=phone, patient_name=patient_name, slot_id=slot_id)
    except BookingError as e:
        await params.result_callback({"ok": False, "message": str(e),
                                      "hint": "Offer another time from check_doctor_availability."})
        return
    logger.info(f"Booked {appt['id']} for {phone}")
    await params.result_callback({
        "ok": True,
        "reference": appt["id"],
        "doctor": appt["doctor_name"],
        "time": _say_time(appt["starts_at"]),
        "room": appt["room"],
        "patient_name": appt["patient_name"],
    })


async def find_my_appointments(params: FunctionCallParams, phone_number: str,
                               phone_confirmed_by_caller: bool):
    """List the caller's upcoming appointments, found by their phone number.

    Use this when the caller wants to cancel but has more than one appointment,
    or asks what they have booked.

    Args:
        phone_number: Caller's 10 digit mobile number, digits only.
        phone_confirmed_by_caller: True only if you read the number back and the
            caller said it is correct.
    """
    _activity("find_my_appointments", phone_number)
    phone = _check_phone(phone_number, phone_confirmed_by_caller)
    if isinstance(phone, dict):
        await params.result_callback(phone)
        return
    appts = store.appointments(phone=phone, only_booked=True)
    await params.result_callback({
        "ok": True,
        "appointments": [{"appointment_id": a["id"], "patient_name": a["patient_name"],
                          "doctor": a["doctor_name"], "time": _say_time(a["starts_at"])}
                         for a in appts],
    })


async def cancel_appointment(params: FunctionCallParams, phone_number: str,
                             phone_confirmed_by_caller: bool, appointment_id: str = ""):
    """Cancel the caller's appointment, found by their phone number.

    If the caller has exactly one upcoming appointment it is cancelled. If they
    have several, this returns the list instead; ask which one, then call again
    with its appointment_id.

    Args:
        phone_number: Caller's 10 digit mobile number, digits only.
        phone_confirmed_by_caller: True only if you read the number back and the
            caller said it is correct.
        appointment_id: Only when the caller has several appointments: the
            appointment_id of the one to cancel.
    """
    _activity("cancel_appointment", appointment_id or phone_number)
    phone = _check_phone(phone_number, phone_confirmed_by_caller)
    if isinstance(phone, dict):
        await params.result_callback(phone)
        return

    upcoming = store.appointments(phone=phone, only_booked=True)
    if not upcoming:
        await params.result_callback({
            "ok": False,
            "message": f"No upcoming appointment found for {spoken_phone(phone)}.",
        })
        return

    if appointment_id:
        target = next((a for a in upcoming if a["id"].lower() == appointment_id.lower()), None)
        if target is None:
            await params.result_callback({"ok": False,
                                          "message": "That appointment is not on this number."})
            return
    elif len(upcoming) == 1:
        target = upcoming[0]
    else:
        await params.result_callback({
            "ok": False,
            "error": "multiple_appointments",
            "message": "Ask the caller which one to cancel.",
            "appointments": [{"appointment_id": a["id"], "doctor": a["doctor_name"],
                              "time": _say_time(a["starts_at"])} for a in upcoming],
        })
        return

    try:
        appt = store.cancel(target["id"])
    except BookingError as e:
        await params.result_callback({"ok": False, "message": str(e)})
        return
    await params.result_callback({
        "ok": True,
        "cancelled": {"doctor": appt["doctor_name"], "time": _say_time(appt["starts_at"]),
                      "patient_name": appt["patient_name"]},
    })


async def end_call(params: FunctionCallParams):
    """Hang up. Call this only after you have said goodbye and the caller has nothing else."""
    _activity("end_call", "")
    await params.result_callback({"ok": True})
    await params.llm.push_frame(EndWorkerFrame())


TOOLS = [check_doctor_availability, book_appointment, find_my_appointments,
         cancel_appointment, end_call]


def today_line() -> str:
    now = datetime.now(CLINIC_TZ)
    return f"Today is {now:%A}, {now.date().isoformat()} and the time is {now:%I:%M %p} (IST)."


__all__ = ["TOOLS", "today_line"]
