"""SQLite-backed clinic data: doctors, slots and appointments.

All writes go through this module so booking rules live in one place:
a slot can only be booked once, a caller is identified only by the phone
number they said on the call, and every change is announced on the event bus
so the dashboard updates live.
"""

from __future__ import annotations

import json
import re
import sqlite3
import threading
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from clinic.events import bus

CLINIC_TZ = ZoneInfo("Asia/Kolkata")
DB_PATH = Path(__file__).resolve().parent.parent / "data" / "clinic.db"

DOCTORS = [
    # id, name, speciality, room, working-day pattern (Mon=0)
    ("d1", "Dr. Meera Iyer", "General Physician", "101", [0, 1, 2, 3, 4, 5]),
    ("d2", "Dr. Arjun Mehta", "Cardiologist", "204", [0, 2, 4]),
    ("d3", "Dr. Kavya Rao", "Dermatologist", "112", [1, 3, 5]),
    ("d4", "Dr. Rohan Kapoor", "Orthopedic", "305", [0, 1, 3, 4]),
    ("d5", "Dr. Ananya Sen", "Pediatrician", "118", [0, 1, 2, 3, 4]),
    ("d6", "Dr. Vikram Nair", "ENT Specialist", "210", [1, 2, 4, 5]),
]

# Words a caller might say instead of the speciality name.
ALIASES = {
    "d1": {"general", "physician", "gp", "fever", "cold", "checkup"},
    "d2": {"cardiologist", "cardiology", "heart", "cardiac", "chest"},
    "d3": {"dermatologist", "dermatology", "skin", "acne", "hair"},
    "d4": {"orthopedic", "orthopaedic", "ortho", "bone", "bones", "joint", "knee", "back"},
    "d5": {"pediatrician", "paediatrician", "child", "children", "kid", "kids", "baby"},
    "d6": {"ent", "ear", "nose", "throat"},
}

# Morning and evening OPD blocks, 30 minutes per slot.
SLOT_TIMES = [time(10, 0), time(10, 30), time(11, 0), time(11, 30), time(12, 0),
              time(16, 0), time(16, 30), time(17, 0), time(17, 30)]
DAYS_AHEAD = 7


class BookingError(Exception):
    """A booking rule was broken; the message is safe to read to the caller."""


@dataclass
class Store:
    path: Path

    def __post_init__(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(self.path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA foreign_keys = ON")
        self._migrate()

    # ---------- setup ----------

    def _migrate(self):
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS doctors (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                speciality TEXT NOT NULL,
                room TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS slots (
                id TEXT PRIMARY KEY,
                doctor_id TEXT NOT NULL REFERENCES doctors(id),
                starts_at TEXT NOT NULL,
                UNIQUE (doctor_id, starts_at)
            );
            CREATE TABLE IF NOT EXISTS appointments (
                id TEXT PRIMARY KEY,
                slot_id TEXT NOT NULL REFERENCES slots(id),
                patient_name TEXT NOT NULL,
                phone TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'booked',
                created_at TEXT NOT NULL,
                cancelled_at TEXT
            );
            -- One row per phone call, keyed by the Pipecat session id (the same idea as a
            -- LangGraph checkpointer keyed by thread_id): the call's conversation is saved
            -- when it ends so the dashboard can show past calls.
            CREATE TABLE IF NOT EXISTS calls (
                session_id TEXT PRIMARY KEY,
                started_at TEXT NOT NULL,
                ended_at TEXT,
                transcript TEXT NOT NULL DEFAULT '[]'
            );
            -- Only one live booking per slot; cancelled rows stay for history.
            CREATE UNIQUE INDEX IF NOT EXISTS one_booking_per_slot
                ON appointments(slot_id) WHERE status = 'booked';
            """
        )

    def seed(self, today: date | None = None, reset: bool = False):
        """Create doctors and a rolling week of slots. Idempotent.

        A brand-new database (or reset=True) also gets a few demo bookings.
        """
        today = today or datetime.now(CLINIC_TZ).date()
        fresh = reset or not self._conn.execute("SELECT 1 FROM doctors LIMIT 1").fetchone()
        with self._lock, self._conn:
            if reset:
                self._conn.executescript(
                    "DELETE FROM appointments; DELETE FROM slots; DELETE FROM doctors;"
                )
            for doc_id, name, spec, room, _ in DOCTORS:
                self._conn.execute(
                    "INSERT OR IGNORE INTO doctors VALUES (?, ?, ?, ?)", (doc_id, name, spec, room)
                )
            for offset in range(DAYS_AHEAD):
                day = today + timedelta(days=offset)
                for doc_id, *_, workdays in DOCTORS:
                    if day.weekday() not in workdays:
                        continue
                    for t in SLOT_TIMES:
                        starts = datetime.combine(day, t)
                        slot_id = f"{doc_id}-{starts:%Y%m%d-%H%M}"
                        self._conn.execute(
                            "INSERT OR IGNORE INTO slots VALUES (?, ?, ?)",
                            (slot_id, doc_id, starts.isoformat(timespec="minutes")),
                        )
            if fresh:
                self._seed_demo_bookings(today)

    def _seed_demo_bookings(self, today: date):
        """A few existing bookings so the dashboard is not empty on first load."""
        demo = [("Priya Sharma", "9812345670"), ("Rahul Verma", "9876501234"),
                ("Neha Gupta", "9988776655")]
        rows = self._conn.execute(
            "SELECT id FROM slots WHERE starts_at > ? ORDER BY starts_at, doctor_id LIMIT 40",
            (_now_iso(),),
        ).fetchall()
        for (name, phone), row in zip(demo, rows[3::11]):
            self._conn.execute(
                "INSERT INTO appointments (id, slot_id, patient_name, phone, created_at)"
                " VALUES (?, ?, ?, ?, ?)",
                (_new_id(), row["id"], name, phone, _now_iso()),
            )

    # ---------- reads ----------

    def doctors(self) -> list[dict]:
        rows = self._conn.execute("SELECT * FROM doctors ORDER BY id").fetchall()
        return [dict(r) for r in rows]

    def find_doctors(self, query: str | None) -> list[dict]:
        """Match a spoken doctor name or speciality loosely ("cardio", "Dr Mehta")."""
        docs = self.doctors()
        if not query:
            return docs
        q = _simplify(query)
        words = set(q.split())
        hits = []
        for d in docs:
            keys = set(_simplify(d["name"]).split()) | ALIASES.get(d["id"], set())
            if q in _simplify(d["name"]) or q in _simplify(d["speciality"]) or words & keys:
                hits.append(d)
        return hits

    def open_slots(self, doctor_ids: list[str] | None = None, day: date | None = None,
                   limit: int | None = None) -> list[dict]:
        now = datetime.now(CLINIC_TZ).replace(tzinfo=None).isoformat(timespec="minutes")
        sql = """
            SELECT s.id, s.doctor_id, s.starts_at, d.name AS doctor_name, d.speciality
            FROM slots s JOIN doctors d ON d.id = s.doctor_id
            WHERE s.starts_at > ?
              AND NOT EXISTS (SELECT 1 FROM appointments a
                              WHERE a.slot_id = s.id AND a.status = 'booked')
        """
        args: list = [now]
        if doctor_ids:
            sql += f" AND s.doctor_id IN ({','.join('?' * len(doctor_ids))})"
            args += doctor_ids
        if day:
            sql += " AND date(s.starts_at) = ?"
            args.append(day.isoformat())
        sql += " ORDER BY s.starts_at, s.doctor_id"
        if limit:
            sql += f" LIMIT {int(limit)}"
        return [dict(r) for r in self._conn.execute(sql, args).fetchall()]

    def schedule(self) -> list[dict]:
        """Every upcoming slot with its state, for the dashboard grid."""
        now = datetime.now(CLINIC_TZ).replace(tzinfo=None).isoformat(timespec="minutes")
        rows = self._conn.execute(
            """
            SELECT s.id, s.doctor_id, s.starts_at,
                   EXISTS (SELECT 1 FROM appointments a
                           WHERE a.slot_id = s.id AND a.status = 'booked') AS booked
            FROM slots s WHERE s.starts_at > ? ORDER BY s.starts_at
            """,
            (now,),
        ).fetchall()
        return [{**dict(r), "booked": bool(r["booked"])} for r in rows]

    def appointments(self, phone: str | None = None, only_booked: bool = False) -> list[dict]:
        sql = """
            SELECT a.id, a.patient_name, a.phone, a.status, a.created_at, a.cancelled_at,
                   s.id AS slot_id, s.starts_at, d.id AS doctor_id, d.name AS doctor_name,
                   d.speciality, d.room
            FROM appointments a
            JOIN slots s ON s.id = a.slot_id
            JOIN doctors d ON d.id = s.doctor_id
            WHERE 1 = 1
        """
        args: list = []
        if phone:
            sql += " AND a.phone = ?"
            args.append(normalize_phone(phone))
        if only_booked:
            sql += " AND a.status = 'booked'"
        sql += " ORDER BY COALESCE(a.cancelled_at, a.created_at) DESC"
        return [dict(r) for r in self._conn.execute(sql, args).fetchall()]

    def calls(self, limit: int = 20) -> list[dict]:
        rows = self._conn.execute(
            "SELECT * FROM calls ORDER BY started_at DESC LIMIT ?", (limit,)
        ).fetchall()
        return [{**dict(r), "transcript": json.loads(r["transcript"])} for r in rows]

    # ---------- writes ----------

    def start_call(self, session_id: str):
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT OR IGNORE INTO calls (session_id, started_at) VALUES (?, ?)",
                (session_id, _now_iso()),
            )

    def end_call(self, session_id: str, messages: list):
        """Checkpoint the finished call: keep only what was said and which tools ran."""
        transcript = transcript_from_messages(messages)
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT INTO calls (session_id, started_at, ended_at, transcript)"
                " VALUES (?, ?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET"
                " ended_at = excluded.ended_at, transcript = excluded.transcript",
                (session_id, _now_iso(), _now_iso(), json.dumps(transcript)),
            )

    def book(self, *, phone: str, patient_name: str, slot_id: str) -> dict:
        phone = normalize_phone(phone)
        with self._lock:
            slot = self._conn.execute(
                "SELECT s.*, d.name AS doctor_name FROM slots s"
                " JOIN doctors d ON d.id = s.doctor_id WHERE s.id = ?",
                (slot_id,),
            ).fetchone()
            if slot is None:
                raise BookingError("That slot does not exist.")
            if slot["starts_at"] <= datetime.now(CLINIC_TZ).replace(tzinfo=None).isoformat():
                raise BookingError("That slot is already in the past.")
            clash = self._conn.execute(
                "SELECT 1 FROM appointments a JOIN slots s ON s.id = a.slot_id"
                " WHERE a.phone = ? AND a.status = 'booked' AND s.starts_at = ?",
                (phone, slot["starts_at"]),
            ).fetchone()
            if clash:
                raise BookingError("This number already has an appointment at that exact time.")
            appt_id = _new_id()
            try:
                with self._conn:
                    self._conn.execute(
                        "INSERT INTO appointments (id, slot_id, patient_name, phone, created_at)"
                        " VALUES (?, ?, ?, ?, ?)",
                        (appt_id, slot_id, patient_name.strip().title(), phone, _now_iso()),
                    )
            except sqlite3.IntegrityError:
                raise BookingError("Sorry, that slot was just taken.") from None
        appt = self._appointment(appt_id)
        bus.publish("appointment.booked", appt)
        return appt

    def cancel(self, appointment_id: str) -> dict:
        with self._lock, self._conn:
            cur = self._conn.execute(
                "UPDATE appointments SET status = 'cancelled', cancelled_at = ?"
                " WHERE id = ? AND status = 'booked'",
                (_now_iso(), appointment_id),
            )
            if cur.rowcount == 0:
                raise BookingError("No active appointment with that reference.")
        appt = self._appointment(appointment_id)
        bus.publish("appointment.cancelled", appt)
        return appt

    def _appointment(self, appt_id: str) -> dict:
        return next(a for a in self.appointments() if a["id"] == appt_id)


# ---------- helpers ----------


def transcript_from_messages(messages: list) -> list[dict]:
    """Flatten LLM context messages (OpenAI-style dicts) into [{role, text}]."""
    out = []
    for m in messages:
        if not isinstance(m, dict):
            continue  # provider-specific entries carry nothing the dashboard needs
        role = m.get("role")
        content = m.get("content")
        if isinstance(content, list):
            content = " ".join(p.get("text", "") for p in content if isinstance(p, dict))
        for call in m.get("tool_calls") or []:
            out.append({"role": "tool", "text": call.get("function", {}).get("name", "tool")})
        if role in ("user", "assistant") and content:
            out.append({"role": role, "text": str(content).strip()})
    return out

_WORD_DIGITS = {"zero": "0", "oh": "0", "o": "0", "one": "1", "two": "2", "three": "3",
                "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9"}


def normalize_phone(raw: str) -> str:
    """Turn a spoken number ("98 one two...", "+91 98123 45670") into 10 digits."""
    text = raw.lower()
    # "double five" -> "five five", "triple nine" -> "nine nine nine"
    text = re.sub(r"\bdouble\s+(\w+)", r"\1 \1", text)
    text = re.sub(r"\btriple\s+(\w+)", r"\1 \1 \1", text)
    for word, digit in _WORD_DIGITS.items():
        text = re.sub(rf"\b{word}\b", digit, text)
    digits = re.sub(r"\D", "", text)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits


def is_valid_phone(digits: str) -> bool:
    return len(digits) == 10 and digits[0] in "6789"


def spoken_phone(digits: str) -> str:
    """'9812345670' -> '98123 45670', the way people say Indian mobile numbers."""
    return f"{digits[:5]} {digits[5:]}" if len(digits) == 10 else digits


def _simplify(s: str) -> str:
    return re.sub(r"[^a-z ]", "", s.lower().replace("dr.", "").replace("doctor", "")).strip()


def _new_id() -> str:
    import secrets

    return "APT-" + secrets.token_hex(2).upper()


def _now_iso() -> str:
    return datetime.now(CLINIC_TZ).replace(tzinfo=None).isoformat(timespec="seconds")


store = Store(DB_PATH)
