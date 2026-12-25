"""Business logic: detection, events, statuses, tasks and repair verification."""
import io
import threading
from collections import defaultdict
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.orm import Session

from . import detection, finance, priority, verification
from .db import Base, SessionLocal, engine
from .models import (Company, Equipment, EventHistory, Facility, LeakEvent, MaintenanceTask,
                     SensorReading, Setting, VerificationRecord)
from .simulator import DEMO_LEAKS, FACILITY, SPEC_BY_CODE, SPECS, STEP_H, Leak, dataset, generate

LOCK = threading.RLock()  # writes and recalculation run one at a time

STATUSES = {
    "Detected": "Detected", "Under Review": "Under review", "Confirmed": "Confirmed",
    "Repair Scheduled": "Repair scheduled", "In Progress": "In progress",
    "Repaired": "Repaired", "Verified": "Verified",
    "False Positive": "False positive",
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
DEFAULTS = {"price_per_m3": 0.30, "methane_fraction": 0.92, "uncertainty": 0.35, "forecast_days": 30}
AFTER_WINDOW = timedelta(days=7)


class DomainError(Exception):
    """An error whose text is safe to show to the user."""


# ---------- helpers ----------

def get_settings(db: Session) -> dict:
    return DEFAULTS | {s.key: s.value for s in db.scalars(select(Setting))}


def model_now(db: Session) -> datetime:
    """Demo time: the timestamp of the latest reading in the database."""
    return db.scalar(select(func.max(SensorReading.recorded_at)))


def log(db, event_id, at, actor, kind, text="", status=None):
    db.add(EventHistory(leak_event_id=event_id, at=at, actor=actor, kind=kind, text=text, status=status))


def readings_df(db: Session) -> pd.DataFrame:
    rows = db.execute(
        select(SensorReading.id, Equipment.code, SensorReading.recorded_at, SensorReading.methane_concentration,
               SensorReading.pressure, SensorReading.temperature, SensorReading.gas_flow,
               SensorReading.source, SensorReading.true_rate).join(Equipment)
    ).all()
    df = pd.DataFrame(rows, columns=["id", "code", "recorded_at", "methane_concentration", "pressure",
                                     "temperature", "gas_flow", "source", "true_rate"])
    df["recorded_at"] = pd.to_datetime(df["recorded_at"])
    df["true_rate"] = pd.to_numeric(df["true_rate"])
    return df


# ---------- detection ----------

def run_detection(db: Session, actor: str = "System") -> list[int]:
    """Recomputes anomalies over the whole series and updates events. Returns new event ids."""
    d = detection.detect(readings_df(db))
    db.execute(update(SensorReading), [
        {"id": int(i), "rule_flag": bool(r), "if_flag": bool(f), "is_anomaly": bool(a)}
        for i, r, f, a in zip(d["id"], d["rule_flag"], d["if_flag"], d["is_anomaly"])
    ])
    equipment = {e.code: e for e in db.scalars(select(Equipment))}
    last_seen = {}
    for code, g in d.groupby("code"):
        equipment[code].baseline_ppm = float(g["base"].iloc[0])
        equipment[code].sigma_ppm = float(g["sigma"].iloc[0])
        last_seen[code] = g["recorded_at"].iloc[-1]

    events = db.scalars(select(LeakEvent).order_by(LeakEvent.detected_at)).all()
    code_of = {e.id: c for c, e in equipment.items()}
    splits = defaultdict(list)
    for ev in events:
        if ev.task and ev.task.completed_date:
            splits[code_of[ev.equipment_id]].append(ev.task.completed_date)

    gap = timedelta(hours=detection.GAP_H)
    taken, new_ids = set(), []
    for seg in sorted(detection.segments(d, splits), key=lambda s: s.start):
        eq = equipment[seg.code]
        start, end = seg.start.to_pydatetime(), seg.end.to_pydatetime()
        match = None
        for ev in events:
            done = ev.task.completed_date if ev.task else None
            same_side = done is None or start <= done
            if (ev.equipment_id == eq.id and ev.id not in taken and same_side
                    and start <= ev.ended_at + gap and ev.detected_at <= end + gap):
                match = ev
                break
        if match:
            taken.add(match.id)
            if match.status in CLOSED and match.status != "False Positive":
                continue  # the repair outcome is already recorded
        hours = (end - start).total_seconds() / 3600 + STEP_H
        base = float(seg.rows["base"].iloc[0])
        mean = float(seg.rows["methane_concentration"].mean())
        values = dict(
            detected_at=start, ended_at=end, duration_h=hours,
            active=last_seen[seg.code] - seg.end <= pd.Timedelta(hours=detection.GAP_H),
            reason=detection.explain(seg.rows, base), confidence_level=detection.confidence(seg.rows, hours),
            mean_ppm=mean, peak_ppm=float(seg.rows["methane_concentration"].max()),
            estimated_emission_rate=max(0.0, (mean - base) * eq.kg_h_per_ppm),
            detection_source="csv" if (seg.rows["source"] == "csv").mean() > 0.5 else "synthetic",
        )
        if match:
            for k, v in values.items():
                setattr(match, k, v)
            continue
        after_repair = [ev for ev in events if ev.equipment_id == eq.id and ev.task and ev.task.completed_date
                        and ev.task.completed_date < start <= ev.task.completed_date + AFTER_WINDOW]
        ev = LeakEvent(facility_id=eq.facility_id, equipment_id=eq.id, status="Detected",
                       repeat_of_id=after_repair[-1].id if after_repair else None, **values)
        db.add(ev)
        db.flush()
        text = "Detected automatically. Needs an on-site check."
        if after_repair:
            text += f" The anomaly appeared after the repair of event #{after_repair[-1].id}."
        log(db, ev.id, min(end, start + timedelta(hours=1)), actor, "status", text, "Detected")
        new_ids.append(ev.id)
    db.flush()
    recalculate(db)
    return new_ids


def loss_for(ev: LeakEvent, s: dict) -> finance.LossEstimate:
    return finance.estimate_loss(ev.estimated_emission_rate, ev.duration_h, s["methane_fraction"],
                                 s["price_per_m3"], s["uncertainty"])


def repair_cost(ev: LeakEvent) -> float:
    return ev.task.repair_cost if ev.task else ev.equipment.typical_repair_cost


def priority_for(ev: LeakEvent, previous: int):
    return priority.score(priority.PriorityInput(
        rate_kg_h=ev.estimated_emission_rate, loss=ev.financial_loss, hazard=ev.equipment.hazard,
        peak_ppm=ev.peak_ppm, duration_h=ev.duration_h, criticality=ev.equipment.criticality,
        previous_events=previous, repair_cost=repair_cost(ev)))


def previous_events(ev: LeakEvent, events: list[LeakEvent]) -> int:
    return sum(o.equipment_id == ev.equipment_id and o.detected_at < ev.detected_at
               and o.status != "False Positive" for o in events)


def recalculate(db: Session):
    s = get_settings(db)
    events = db.scalars(select(LeakEvent)).all()
    for ev in events:
        db.refresh(ev, ["task"])
        loss = loss_for(ev, s)
        ev.financial_loss, ev.loss_min, ev.loss_max = loss.base, loss.minimum, loss.maximum
        ev.priority_score, ev.priority, _ = priority_for(ev, previous_events(ev, events))
    for rec in db.scalars(select(VerificationRecord)):
        rec.estimated_financial_savings = rec.estimated_saved_gas * s["price_per_m3"]
    db.flush()


# ---------- before and after repair ----------

def comparison(db: Session, ev: LeakEvent) -> dict:
    s = get_settings(db)
    done = ev.task.completed_date if ev.task else None
    eq = ev.equipment
    rows = []
    if done:
        rows = db.execute(
            select(SensorReading.recorded_at, SensorReading.methane_concentration, SensorReading.is_anomaly)
            .where(SensorReading.equipment_id == eq.id, SensorReading.recorded_at > done,
                   SensorReading.recorded_at <= done + AFTER_WINDOW).order_by(SensorReading.recorded_at)).all()
    span = (rows[-1][0] - done).total_seconds() / 3600 if rows else 0.0
    streak = longest = 0
    for r in rows:
        streak = streak + 1 if r[2] else 0
        longest = max(longest, streak)
    after = float(np.mean([r[1] for r in rows])) if rows else None
    rate_after = reduction = saved_observed = saved_forecast = None
    if after is not None:
        excess = max(ev.mean_ppm - eq.baseline_ppm, 1e-6)
        rate_after = max(0.0, (after - eq.baseline_ppm) * eq.kg_h_per_ppm)
        reduction = max(-1.0, min(1.0, 1 - max(0.0, after - eq.baseline_ppm) / excess))
        cut = max(0.0, ev.estimated_emission_rate - rate_after)
        saved_observed = finance.gas_volume_m3(cut, span, s["methane_fraction"])
        saved_forecast = finance.gas_volume_m3(cut, s["forecast_days"] * 24, s["methane_fraction"])
    ok, checks = verification.evaluate(done is not None, len(rows), span,
                                       longest >= detection.MIN_POINTS, reduction)
    price = s["price_per_m3"]
    return {
        "repaired_at": done, "readings_after": len(rows), "span_h": span,
        "ppm_before": ev.mean_ppm, "ppm_after": after, "baseline_ppm": eq.baseline_ppm,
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
        cmp = comparison(db, ev)
        if not cmp["can_verify"]:
            failed = "; ".join(f"{c['label']}: {c['detail']}" for c in cmp["checks"] if not c["passed"])
            raise DomainError(f"Cannot mark as Verified. {failed}")
        db.add(VerificationRecord(
            leak_event_id=ev.id, measurement_before=cmp["ppm_before"], measurement_after=cmp["ppm_after"],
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


# ---------- simulated post-repair readings ----------

def simulate_after_repair(db: Session, ev: LeakEvent, success: bool, hours: int = 48):
    """Appends synthetic readings for every unit, which moves demo time forward."""
    if ev.status != "Repaired":
        raise DomainError("Simulation is available once the repair is completed")
    target = model_now(db) + timedelta(hours=hours)
    rng = np.random.default_rng(int(target.timestamp()) % 2**32)
    active = {e.equipment_id: e for e in db.scalars(select(LeakEvent).where(LeakEvent.active))}
    for eq in db.scalars(select(Equipment)):
        last = db.scalar(select(func.max(SensorReading.recorded_at)).where(SensorReading.equipment_id == eq.id))
        times = pd.date_range(last + timedelta(hours=STEP_H), target, freq="30min")
        if not len(times):
            continue
        rate = active[eq.id].estimated_emission_rate if eq.id in active else 0.0
        is_leak = eq.id not in active or active[eq.id].status != "False Positive"
        if eq.id == ev.equipment_id:
            rate, is_leak = (0.0 if success else ev.estimated_emission_rate * 0.5), True
        h = np.arange(len(times)) * STEP_H
        leaks = [Leak(eq.code, 0, 1e9, rate, ramp_h=0, is_leak=is_leak)] if rate else []
        store(db, generate(SPEC_BY_CODE[eq.code], times, h, leaks, rng, glitches=False), "synthetic")
    log(db, ev.id, target, "Simulator", "comment",
        f"Added {hours} h of synthetic readings, scenario: "
        + ("repair succeeded." if success else "leak only partly fixed."))
    db.flush()
    return run_detection(db)


def store(db: Session, df: pd.DataFrame, source: str):
    ids = dict(db.execute(select(Equipment.code, Equipment.id)).all())
    rows = [{
        "equipment_id": ids[r.code], "recorded_at": r.recorded_at.to_pydatetime(),
        "methane_concentration": float(r.methane_concentration), "pressure": float(r.pressure),
        "temperature": float(r.temperature), "gas_flow": float(r.gas_flow), "source": source,
        "true_rate": float(r.true_rate) if source == "synthetic" else None,
    } for r in df.itertuples()]
    if rows:
        db.execute(insert(SensorReading), rows)


# ---------- CSV ----------

CSV_COLUMNS = ["equipment_id", "recorded_at", "methane_concentration", "pressure", "temperature", "gas_flow"]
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
        raise DomainError(f"No more than {MAX_ROWS} rows per upload")
    df = df[CSV_COLUMNS].copy()
    errors = pd.Series("", index=df.index)
    df["code"] = df["equipment_id"].fillna("").str.strip().str.upper()
    known = dict(db.execute(select(Equipment.code, Equipment.id)).all())
    errors[~df["code"].isin(known)] += "unknown unit; "
    df["recorded_at"] = pd.to_datetime(df["recorded_at"], errors="coerce", utc=True, format="ISO8601").dt.tz_localize(None)
    now = pd.Timestamp(model_now(db))
    bad_time = df["recorded_at"].isna()
    errors[bad_time] += "date is not ISO 8601; "
    # This limit stops a typo in the year from shifting demo time for the whole system.
    outside = ~bad_time & ~df["recorded_at"].between(now - pd.Timedelta(days=365), now + pd.Timedelta(days=31))
    errors[outside] += "date is outside the allowed window; "
    limits = {"methane_concentration": (0, 1e6), "pressure": (0, 1000), "temperature": (-100, 1000), "gas_flow": (0, 1e7)}
    for col, (lo, hi) in limits.items():
        df[col] = pd.to_numeric(df[col].str.replace(",", ".", regex=False), errors="coerce")
        errors[~df[col].between(lo, hi)] += f"{col}: not a number or out of range; "
    bad = errors != ""
    samples = [f"Row {i + 2}: {errors[i].rstrip('; ')}" for i in df.index[bad][:5]]
    good = df[~bad].drop_duplicates(["code", "recorded_at"], keep="last")
    existing = set(db.execute(select(Equipment.code, SensorReading.recorded_at).join(Equipment)
                              .where(SensorReading.recorded_at >= good["recorded_at"].min().to_pydatetime())).all()) if len(good) else set()
    fresh = good[[(c, t.to_pydatetime()) not in existing for c, t in zip(good["code"], good["recorded_at"])]]
    new_ids = []
    if len(fresh):
        store(db, fresh, "csv")
        db.flush()
        new_ids = run_detection(db)
    return {"rows": len(df), "imported": len(fresh), "duplicates": int((~bad).sum()) - len(fresh),
            "rejected": int(bad.sum()), "errors": samples, "new_events": new_ids}


def sample_csv(db: Session) -> str:
    """24 hours of readings right after the current data, with a leak at S-2 in the last 10 hours."""
    spec = SPEC_BY_CODE["S-2"]
    last = db.scalar(select(func.max(SensorReading.recorded_at)).join(Equipment).where(Equipment.code == spec.code))
    times = pd.date_range(last + timedelta(hours=STEP_H), periods=48, freq="30min")
    df = generate(spec, times, np.arange(48) * STEP_H, [Leak(spec.code, 14, 24, 55)],
                  np.random.default_rng(77), glitches=False)
    df["equipment_id"] = df["code"]
    df["recorded_at"] = df["recorded_at"].dt.strftime("%Y-%m-%dT%H:%M:%S")
    return df[CSV_COLUMNS].to_csv(index=False)


# ---------- seed data ----------

def _seed_history(db: Session, start: datetime):
    """Moves some events through their lifecycle using the same functions as the UI."""
    def find(code, day):
        return next(e for e in db.scalars(select(LeakEvent)) if e.equipment.code == code
                    and abs((e.detected_at - start).total_seconds() / 86400 - day) < 1.5)

    def at(day):
        return start + timedelta(days=day)

    def repair(ev, days, who, text, cost, verify_day=None):
        review, confirm, plan, work, done = days
        change_status(db, ev, "Under Review", "Engineer", "Site visit with a portable gas analyzer.", at(review))
        change_status(db, ev, "Confirmed", "Engineer", "Leak confirmed on site.", at(confirm))
        create_task(db, ev, "Engineer", who, text, cost, at(plan + 1), at(plan))
        change_status(db, ev, "In Progress", "Engineer", "", at(work))
        if done:
            change_status(db, ev, "Repaired", "Engineer", "Work finished.", at(done))
        if verify_day:
            change_status(db, ev, "Verified", "Engineer", "Concentration is back to baseline.", at(verify_day))

    repair(find("K-1", 9), (9.2, 9.5, 9.6, 9.9, 10.2), "Shift mechanic", "Replace the shaft seal.", 6800, 12.5)
    repair(find("R-4", 12), (12.4, 12.8, 13.0, 13.7, 14.0), "Instrumentation crew", "Adjust the breather valve.", 2600, 16.5)
    repair(find("S-2", 17), (17.3, 17.7, 17.9, 18.2, 18.5), "Shift mechanic", "Tighten the flange joint.", 3900)
    fp = find("F-5", 15)
    change_status(db, fp, "Under Review", "Engineer", "", at(15.3))
    change_status(db, fp, "False Positive", "Engineer", "Planned line purge, no leak.", at(15.6))
    repair(find("F-5", 25), (25.5, 26.5, 27.0, 28.5, None), "Instrumentation crew", "Replace the valve gasket.", 2400)
    change_status(db, find("T-3", 20), "Under Review", "Engineer", "Pipeline walkdown scheduled.", at(22))


def seed(db: Session):
    now = pd.Timestamp.now("UTC").tz_localize(None).floor("30min")
    start = now - pd.Timedelta(days=30) + pd.Timedelta(hours=STEP_H)
    created = start.to_pydatetime()
    db.add(Company(id=1, name="Demo company", industry="Oil and gas", created_at=created))
    db.flush()
    db.add(Facility(id=1, company_id=1, name=FACILITY["name"], latitude=FACILITY["lat"],
                    longitude=FACILITY["lon"], facility_type="Production field"))
    db.flush()
    for s in SPECS:
        db.add(Equipment(facility_id=1, code=s.code, name=s.name, equipment_type=s.type, latitude=s.lat,
                         longitude=s.lon, hazard=s.hazard, criticality=s.criticality,
                         typical_repair_cost=s.repair_cost, kg_h_per_ppm=s.k))
    db.add_all(Setting(key=k, value=v) for k, v in DEFAULTS.items())
    db.flush()
    store(db, dataset(start, 30, DEMO_LEAKS, seed=7), "synthetic")
    run_detection(db)
    _seed_history(db, created)
    db.commit()


def init_db():
    Base.metadata.create_all(engine)
    with LOCK, SessionLocal() as db:
        if not db.scalar(select(func.count()).select_from(SensorReading)):
            seed(db)


def reset(db: Session):
    db.rollback()
    for table in reversed(Base.metadata.sorted_tables):
        db.execute(delete(table))
    db.flush()
    db.expunge_all()
    seed(db)
