"""Business logic: detection, events, statuses, tasks and repair verification."""
import io
import threading
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from sqlalchemy import func, insert, select, update
from sqlalchemy.orm import Session

from . import dataset, detection, finance, priority, verification
from .db import Base, SessionLocal, engine
from .models import (Company, Equipment, EventHistory, Facility, LeakEvent, MaintenanceTask, Sensor,
                     SensorReading, Setting, VerificationRecord)

LOCK = threading.RLock()  # writes and recalculation run one at a time
SEED_VERSION = 3  # raise it when seed data or tables change: an older database is rebuilt on start

STATUSES = {
    "Detected": "Detected", "Under Review": "Under review", "Confirmed": "Confirmed",
    "Repair Scheduled": "Repair scheduled", "In Progress": "Repair in progress",
    "Repaired": "Repaired", "Verified": "Verified", "False Positive": "False alarm",
}
TRANSITIONS = {
    "Detected": ["Under Review", "False Positive"],
    "Under Review": ["Confirmed", "False Positive"],
    "Confirmed": ["Repair Scheduled", "False Positive"],
    "Repair Scheduled": ["In Progress"],
    "In Progress": ["Repaired"],
    "Repaired": ["Verified"],
    "Verified": [],
    "False Positive": ["Under Review"],
}
CLOSED = {"Repaired", "Verified", "False Positive"}
CONFIRMED = {"Confirmed", "Repair Scheduled", "In Progress", "Repaired", "Verified"}
# $0.30 per m³ is the Henry Hub spot price for May 2022 ($8.14 per MMBtu), when the data was recorded.
DEFAULTS = {"price_per_m3": 0.30, "methane_fraction": 0.92, "uncertainty": 3, "forecast_days": 30}
AFTER_WINDOW = timedelta(hours=48)


class DomainError(Exception):
    """An error whose text is safe to show to the user."""


# ---------- helpers ----------

def get_settings(db: Session) -> dict:
    return DEFAULTS | {s.key: s.value for s in db.scalars(select(Setting))}


def model_now(db: Session) -> datetime:
    """Demo time: the timestamp of the latest reading in the database."""
    return db.scalar(select(func.max(SensorReading.recorded_at)))


def model_start(db: Session) -> datetime:
    return db.scalar(select(func.min(SensorReading.recorded_at)))


def log(db, event_id, at, actor, kind, text="", status=None):
    db.add(EventHistory(leak_event_id=event_id, at=at, actor=actor, kind=kind, text=text, status=status))


# ---------- detection ----------

_signal: tuple[tuple, detection.Signal] | None = None


def get_signal(db: Session) -> detection.Signal:
    """Processed site signal, cached until readings change."""
    global _signal
    key = tuple(db.execute(select(func.max(SensorReading.id), func.count(), func.max(SensorReading.recorded_at))).one())
    if _signal is None or _signal[0] != key:
        rows = db.execute(select(SensorReading.recorded_at, Sensor.name, SensorReading.methane, SensorReading.wind_speed,
                                 SensorReading.wind_direction).join(Sensor)).all()
        d = pd.DataFrame(rows, columns=["time", "sensor", "methane", "wind_speed", "wind_direction"])
        d["time"] = pd.to_datetime(d["time"])
        d[["wind_speed", "wind_direction"]] = d[["wind_speed", "wind_direction"]].astype(float)
        _signal = key, detection.detect(detection.build(d, dataset.sensors(), dataset.units()))
    return _signal[1]


def run_detection(db: Session, actor: str = "System") -> list[int]:
    """Recomputes events over the whole series. Returns new event ids."""
    s = get_signal(db)
    equipment = {e.code: e for e in db.scalars(select(Equipment))}
    events = db.scalars(select(LeakEvent).order_by(LeakEvent.detected_at)).all()
    done = {e.id: e.task.completed_date for e in events if e.task and e.task.completed_date}
    gap = timedelta(hours=detection.GAP_H)
    now, taken, new_ids = s.table.index[-1], set(), []
    csv_times = set(db.scalars(select(SensorReading.recorded_at).where(SensorReading.source == "csv")))

    for seg in detection.find_events(s, list(done.values())):
        start, end = seg.start.to_pydatetime(), seg.end.to_pydatetime()
        match = next((e for e in events if e.id not in taken and (e.id not in done or start <= done[e.id])
                      and start <= e.ended_at + gap and e.detected_at <= end + gap), None)
        if match:
            taken.add(match.id)
            if match.id in done:
                continue  # the repair outcome is already recorded
        rows = s.table[seg.mask]
        # Once people work on an event, its unit no longer changes under them.
        unit = match.equipment if match and match.status != "Detected" else equipment[seg.unit]
        values = dict(
            equipment_id=unit.id, detected_at=start, ended_at=end, duration_h=len(rows) * detection.STEP_H,
            active=now - seg.end <= gap, reason=detection.explain(rows, seg, equipment[seg.unit].name.lower()),
            confidence_level=detection.confidence(rows, seg), peak_ppm=float(rows["excess"].max()),
            estimated_emission_rate=seg.rate,
            detection_source="csv" if sum(t.to_pydatetime() in csv_times for t in rows.index) > len(rows) / 2 else "recorded")
        if match:
            for k, v in values.items():
                setattr(match, k, v)
            continue
        earlier = [e for e in events if e.equipment_id == unit.id and e.id in done and done[e.id] < start <= done[e.id] + AFTER_WINDOW]
        ev = LeakEvent(facility_id=unit.facility_id, status="Detected", repeat_of_id=earlier[-1].id if earlier else None, **values)
        db.add(ev)
        db.flush()
        text = "Detected automatically. Needs an on-site check."
        if earlier:
            text += f" Gas appeared again after the repair of event #{earlier[-1].id}."
        log(db, ev.id, min(end, start + timedelta(minutes=30)), actor, "status", text, "Detected")
        new_ids.append(ev.id)
    db.flush()
    recalculate(db)
    return new_ids


def loss_for(ev: LeakEvent, s: dict, hours: float | None = None) -> finance.LossEstimate:
    return finance.estimate_loss(ev.estimated_emission_rate, ev.duration_h if hours is None else hours,
                                 s["methane_fraction"], s["price_per_m3"], s["uncertainty"])


def repair_cost(ev: LeakEvent) -> float:
    return ev.task.repair_cost if ev.task else ev.equipment.typical_repair_cost


def priority_for(ev: LeakEvent, previous: int):
    return priority.score(priority.PriorityInput(
        rate_kg_h=ev.estimated_emission_rate, loss=ev.loss_forecast, hazard=ev.equipment.hazard,
        peak_ppm=ev.peak_ppm, duration_h=ev.duration_h, criticality=ev.equipment.criticality,
        previous_events=previous, repair_cost=repair_cost(ev)))


def previous_events(ev: LeakEvent, events: list[LeakEvent]) -> int:
    return sum(o.equipment_id == ev.equipment_id and o.detected_at < ev.detected_at
               and o.status != "False Positive" for o in events)


def recalculate(db: Session):
    s = get_settings(db)
    events = db.scalars(select(LeakEvent)).all()
    for ev in events:
        db.refresh(ev, ["task", "equipment"])
        loss = loss_for(ev, s)
        ev.financial_loss, ev.loss_min, ev.loss_max = loss.base, loss.minimum, loss.maximum
        ev.loss_forecast = loss_for(ev, s, s["forecast_days"] * 24).base
        ev.priority_score, ev.priority, _ = priority_for(ev, previous_events(ev, events))
    for rec in db.scalars(select(VerificationRecord)):
        rec.estimated_financial_savings = rec.estimated_saved_gas * s["price_per_m3"]
    db.flush()


# ---------- before and after repair ----------

def comparison(db: Session, ev: LeakEvent, at: datetime | None = None) -> dict:
    """Compares the leak rate before the repair with recorded readings after it."""
    s = get_settings(db)
    done = ev.task.completed_date if ev.task else None
    record = db.scalar(select(VerificationRecord).where(VerificationRecord.leak_event_id == ev.id))
    fixed = record if at is None else None  # a verified result does not change later
    if fixed:
        at = fixed.verification_date
    useful, span, repeat = 0, 0.0, False
    rate_after = reduction = saved_observed = saved_forecast = None
    if done:
        sig = get_signal(db)
        t = sig.table.index
        until = min(done + AFTER_WINDOW, at) if at else done + AFTER_WINDOW
        window = np.asarray((t > done) & (t <= until) & (sig.table["readings"] > 0))
        if window.any():
            span = (t[window][-1] - pd.Timestamp(done)).total_seconds() / 3600
        others = np.zeros(len(t), bool)
        for o in db.scalars(select(LeakEvent).where(LeakEvent.id != ev.id)):
            if o.equipment_id == ev.equipment_id:
                repeat |= done < o.detected_at <= until and o.status != "False Positive"
            else:
                others |= np.asarray((t >= o.detected_at) & (t <= o.ended_at))
        # Useful readings: wind blows from this unit to a sensor and no other unit is leaking.
        use = window & detection.visible(sig, ev.equipment.code) & ~others
        useful = int(use.sum())
        if useful:
            p, e = sig.response[use, sig.units.index(ev.equipment.code)], sig.excess[use]
            rate_after = float((p * e).sum() / (p * p).sum())
        if fixed:
            useful, rate_after = fixed.readings_after, fixed.measurement_after
        if rate_after is not None:
            before = max(ev.estimated_emission_rate, 1e-6)
            reduction = max(-1.0, 1 - rate_after / before)
            cut = max(0.0, before - rate_after)
            saved_observed = finance.gas_volume_m3(cut, span, s["methane_fraction"])
            saved_forecast = finance.gas_volume_m3(cut, s["forecast_days"] * 24, s["methane_fraction"])
    ok, checks = verification.evaluate(done is not None, useful, span, repeat, reduction)
    price = s["price_per_m3"]
    return {
        "repaired_at": done, "readings_after": useful, "span_h": span,
        "rate_before": ev.estimated_emission_rate, "rate_after": rate_after, "reduction": reduction,
        "saved_m3_observed": saved_observed, "saved_m3_forecast": saved_forecast,
        "savings_observed": None if saved_observed is None else saved_observed * price,
        "savings_forecast": None if saved_forecast is None else saved_forecast * price,
        "forecast_days": s["forecast_days"], "can_verify": ok, "checks": [c.__dict__ for c in checks],
    }


def refresh_forecasts(db: Session):
    """Recomputes saved gas in verification records after settings change."""
    for rec in db.scalars(select(VerificationRecord)):
        rec.estimated_saved_gas = comparison(db, db.get(LeakEvent, rec.leak_event_id))["saved_m3_forecast"]


# ---------- user actions ----------

def allowed_statuses(ev: LeakEvent, can_verify: bool) -> list[dict]:
    result = []
    for st in TRANSITIONS[ev.status]:
        blocked = None
        if st == "Repair Scheduled" and not ev.task:
            blocked = "Create a repair task first"
        if st == "Verified" and not can_verify:
            blocked = "Verification conditions are not met yet"
        result.append({"status": st, "label": STATUSES[st], "blocked": blocked})
    return result


def change_status(db: Session, ev: LeakEvent, new: str, actor: str, text: str = "", at: datetime | None = None):
    at = at or model_now(db)
    if new not in TRANSITIONS[ev.status]:
        raise DomainError(f"Cannot move from {STATUSES[ev.status]} to {STATUSES.get(new, new)}")
    if new == "Repair Scheduled" and not ev.task:
        raise DomainError("Create a repair task first")
    if new == "Verified":
        cmp = comparison(db, ev, at)
        if not cmp["can_verify"]:
            failed = "; ".join(f"{c['label']}: {c['detail']}" for c in cmp["checks"] if not c["passed"])
            raise DomainError(f"Cannot mark as Verified. {failed}")
        db.add(VerificationRecord(
            leak_event_id=ev.id, measurement_before=cmp["rate_before"], measurement_after=cmp["rate_after"],
            readings_after=cmp["readings_after"], estimated_saved_gas=cmp["saved_m3_forecast"],
            estimated_financial_savings=cmp["savings_forecast"], verification_date=at))
    if new == "Repaired":
        ev.task.completed_date = at
        ev.active = False
    ev.status = new
    log(db, ev.id, at, actor, "status", text, new)
    db.flush()
    recalculate(db)


def create_task(db: Session, ev: LeakEvent, actor: str, assigned_to: str, description: str,
                cost: float, planned: datetime, at: datetime | None = None):
    if ev.task:
        raise DomainError("This event already has a task")
    if ev.status not in ("Detected", "Under Review", "Confirmed"):
        raise DomainError("A task cannot be created for an event in this status")
    at = at or model_now(db)
    db.add(MaintenanceTask(leak_event_id=ev.id, assigned_to=assigned_to, description=description,
                           repair_cost=cost, planned_date=planned, created_at=at))
    db.flush()
    db.refresh(ev, ["task"])
    log(db, ev.id, at, actor, "task", f"Task created. Assignee: {assigned_to}. "
                                     f"Due: {planned:%d %b %Y}. Estimate: ${cost:,.0f}.")
    if ev.status == "Confirmed":
        change_status(db, ev, "Repair Scheduled", actor, at=at)
    recalculate(db)


# ---------- readings ----------

def store(db: Session, d: pd.DataFrame, source: str) -> int:
    """d: time, sensor, methane, wind_speed, wind_direction. Skips readings that already exist."""
    if d.empty:
        return 0
    ids = dict(db.execute(select(Sensor.name, Sensor.id)).all())
    existing = set(db.execute(select(SensorReading.sensor_id, SensorReading.recorded_at).where(
        SensorReading.recorded_at >= d["time"].min().to_pydatetime())).all())
    num = lambda x: None if pd.isna(x) else float(x)
    rows = [{"sensor_id": ids[r.sensor], "recorded_at": r.time.to_pydatetime(), "methane": float(r.methane),
             "wind_speed": num(r.wind_speed), "wind_direction": num(r.wind_direction), "source": source}
            for r in d.itertuples() if (ids[r.sensor], r.time.to_pydatetime()) not in existing]
    if rows:
        db.execute(insert(SensorReading), rows)
        db.flush()
    return len(rows)


def next_recorded(db: Session, hours: int = 24) -> pd.DataFrame:
    now, d = pd.Timestamp(model_now(db)), dataset.recording()
    return d[(d["time"] > now) & (d["time"] <= now + pd.Timedelta(hours=hours))]


def hours_left(db: Session) -> float:
    return max(0.0, (dataset.recording()["time"].max() - pd.Timestamp(model_now(db))).total_seconds() / 3600)


def play_next(db: Session, hours: int = 24) -> dict:
    """Moves demo time forward through the recording."""
    d = next_recorded(db, hours)
    if d.empty:
        raise DomainError("The recording ends here. Reset the demo to replay it")
    store(db, d, "recorded")
    return {"new_events": run_detection(db), "hours_left": hours_left(db)}


CSV_COLUMNS = ["time", "sensor", "methane", "wind_speed", "wind_direction"]
MAX_ROWS = 20000


def import_csv(db: Session, content: bytes) -> dict:
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise DomainError("The file must be UTF-8 encoded")
    try:
        df = pd.read_csv(io.StringIO(text), sep=None, engine="python", dtype=str)
    except Exception:
        raise DomainError("Could not read the CSV. Compare it with the sample file")
    df.columns = [str(c).strip().lower() for c in df.columns]
    missing = [c for c in CSV_COLUMNS if c not in df.columns]
    if missing:
        raise DomainError("Missing required columns: " + ", ".join(missing))
    if df.empty:
        raise DomainError("The file has no data rows")
    if len(df) > MAX_ROWS:
        raise DomainError(f"No more than {MAX_ROWS:,} rows per upload")
    df = df[CSV_COLUMNS].copy()
    errors = pd.Series("", index=df.index)
    df["sensor"] = df["sensor"].fillna("").str.strip().str.upper()
    errors[~df["sensor"].isin(set(db.scalars(select(Sensor.name))))] += "unknown sensor; "
    df["time"] = pd.to_datetime(df["time"], errors="coerce", utc=True, format="ISO8601").dt.tz_localize(None).dt.floor("5min")
    now = pd.Timestamp(model_now(db))
    bad_time = df["time"].isna()
    errors[bad_time] += "time is not ISO 8601; "
    # This limit stops a typo in the year from shifting demo time for the whole system.
    outside = ~bad_time & ~df["time"].between(now - pd.Timedelta(days=31), now + pd.Timedelta(days=7))
    errors[outside] += "time is outside the allowed window; "
    limits = {"methane": (0, 1e6, False), "wind_speed": (0, 100, True), "wind_direction": (0, 360, True)}
    for col, (lo, hi, optional) in limits.items():
        blank = df[col].fillna("").str.strip() == ""
        df[col] = pd.to_numeric(df[col].str.replace(",", ".", regex=False), errors="coerce")
        bad_value = ~df[col].between(lo, hi)
        errors[bad_value & ~(blank & optional)] += f"{col} is not a number or out of range; "
    bad = errors != ""
    samples = [f"Row {i + 2}: {errors[i].rstrip('; ')}" for i in df.index[bad][:5]]
    good = df[~bad].groupby(["time", "sensor"], as_index=False)[["methane", "wind_speed", "wind_direction"]].last()
    imported = store(db, good, "csv")
    new_ids = run_detection(db) if imported else []
    return {"rows": len(df), "imported": imported, "duplicates": int((~bad).sum()) - imported,
            "rejected": int(bad.sum()), "errors": samples, "new_events": new_ids}


def sample_csv(db: Session) -> str:
    """The next 24 hours of the real recording, or its last 24 hours once it has all been played."""
    d = next_recorded(db)
    if d.empty:
        r = dataset.recording()
        d = r[r["time"] > r["time"].max() - pd.Timedelta(hours=24)]
    return d.assign(time=d["time"].dt.strftime("%Y-%m-%dT%H:%M:%S")).to_csv(index=False)


# ---------- seed data ----------

def _seed_history(db: Session):
    """Example repair history for past events. Readings are real; repairs are illustrative."""
    ts = lambda text: datetime.strptime(f"2022-05-{text}", "%Y-%m-%d %H:%M")

    def find(text):
        moment = ts(text)
        return next(e for e in db.scalars(select(LeakEvent)) if e.detected_at <= moment <= e.ended_at)

    def work(ev, who, text, cost, steps, verified=None):
        """steps: times of review, confirmation, scheduling, start and completion; may stop early."""
        names = ["Under Review", "Confirmed", "Repair Scheduled", "In Progress", "Repaired"]
        notes = ["Site visit with a portable gas analyzer.", "Leak confirmed on site.", "", "", "Work finished."]
        for name, note, moment in zip(names, notes, steps):
            if name == "Repair Scheduled":
                create_task(db, ev, "Engineer", who, text, cost, ts(moment) + timedelta(hours=12), ts(moment))
            else:
                change_status(db, ev, name, "Engineer", note, ts(moment))
        if verified:
            change_status(db, ev, "Verified", "Engineer", "No gas from this unit after the repair.", ts(verified))

    crew, mech = "Instrumentation crew", "Shift mechanic"
    work(find("09 19:00"), mech, "Tighten the flange joint.", 900, ["09 18:30", "09 18:50", "09 19:00", "09 19:15", "09 19:45"], "10 21:00")
    work(find("10 03:00"), mech, "Replace the separator gasket.", 1100, ["10 02:30", "10 03:30", "10 04:00", "10 04:40", "10 05:55"], "11 07:00")
    work(find("10 21:30"), crew, "Adjust the breather valve.", 1300, ["10 20:50", "10 21:10", "10 21:20", "10 21:40", "10 22:20"], "11 23:30")
    for moment in ("11 03:10", "11 10:00"):
        ev = find(moment)
        change_status(db, ev, "Under Review", "Engineer", "", ts("11 16:30"))
        change_status(db, ev, "False Positive", "Engineer", "No leak found on site.", ts("11 17:00"))
    work(find("12 15:00"), mech, "Replace the wellhead packing.", 2100, ["12 14:50", "12 15:00", "12 15:05", "12 15:20", "12 16:00"], "13 17:00")
    work(find("12 20:00"), crew, "Replace the thief hatch seal.", 1400, ["12 19:00", "12 19:30", "12 20:00", "12 21:00", "12 22:25"])
    work(find("13 21:00"), mech, "Inspect and reseal the dump valve.", 1200, ["13 21:30", "13 22:30", "13 23:00"])
    change_status(db, find("14 05:00"), "Under Review", "Engineer", "Wellhead inspection planned.", ts("14 08:00"))


def seed(db: Session):
    site = dataset.SITE
    start = dataset.recording()["time"].min().to_pydatetime()
    db.add(Company(id=1, name=site["operator"], industry="Oil and gas test centre", created_at=start))
    db.flush()
    db.add(Facility(id=1, company_id=1, name=site["name"], latitude=site["lat"], longitude=site["lon"], facility_type="Production pad"))
    db.flush()
    for r in dataset.units().itertuples():
        name, kind, hazard, criticality, cost = dataset.UNITS[r.code]
        db.add(Equipment(facility_id=1, code=r.code, name=name, equipment_type=kind, latitude=r.lat, longitude=r.lon,
                         hazard=hazard, criticality=criticality, typical_repair_cost=cost))
    for r in dataset.sensors().itertuples():
        db.add(Sensor(facility_id=1, name=r.name, latitude=r.lat, longitude=r.lon, height=r.height))
    db.add_all(Setting(key=k, value=v) for k, v in DEFAULTS.items())
    db.flush()
    d = dataset.recording()
    store(db, d[d["time"] < dataset.OPENS_AT], "recorded")
    run_detection(db)
    _seed_history(db)
    db.commit()


def reset(db: Session):
    """Restores the demo in one transaction, so other visitors never see an empty site."""
    global _signal
    db.execute(update(LeakEvent).values(repeat_of_id=None))
    for table in reversed(Base.metadata.sorted_tables):
        db.execute(table.delete())
    db.expunge_all()
    _signal = None
    seed(db)


def rebuild():
    """Drops everything and loads the original demo data."""
    global _signal
    _signal = None
    raw = engine.raw_connection()
    try:  # tables left by an older version may reference each other in any order
        raw.execute("PRAGMA foreign_keys=OFF")
        names = raw.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall()
        for (name,) in names:
            raw.execute(f'DROP TABLE "{name}"')
        raw.commit()
        raw.execute("PRAGMA foreign_keys=ON")
    finally:
        raw.close()
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        seed(db)
    with engine.begin() as c:
        c.exec_driver_sql(f"PRAGMA user_version = {SEED_VERSION}")


def init_db():
    with LOCK:
        with engine.connect() as c:
            version = c.exec_driver_sql("PRAGMA user_version").scalar()
        if version != SEED_VERSION:
            rebuild()
