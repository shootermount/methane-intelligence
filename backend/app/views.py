"""Data views for the API and reports."""
import json
from datetime import datetime, timedelta

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from . import dataset, finance, services as sv
from .db import ROOT
from .models import Equipment, Facility, LeakEvent, Sensor, VerificationRecord


def all_events(db: Session) -> list[LeakEvent]:
    return list(db.scalars(select(LeakEvent).options(joinedload(LeakEvent.equipment), joinedload(LeakEvent.task))
                           .order_by(LeakEvent.priority_score.desc())).unique())


def task_row(ev: LeakEvent, now: datetime) -> dict | None:
    t = ev.task
    if not t:
        return None
    return {"id": t.id, "event_id": ev.id, "equipment": ev.equipment.name, "assigned_to": t.assigned_to,
            "description": t.description, "repair_cost": t.repair_cost, "planned_date": t.planned_date,
            "completed_date": t.completed_date, "created_at": t.created_at, "status": ev.status,
            "priority": ev.priority, "priority_score": ev.priority_score,
            "overdue": t.completed_date is None and t.planned_date < now and ev.status != "False Positive"}


def event_row(ev: LeakEvent) -> dict:
    e = ev.equipment
    return {"id": ev.id, "equipment_id": e.id, "equipment_code": e.code, "equipment": e.name,
            "latitude": e.latitude, "longitude": e.longitude, "source": ev.detection_source,
            "status": ev.status, "detected_at": ev.detected_at, "ended_at": ev.ended_at, "active": ev.active,
            "reason": ev.reason, "confidence": ev.confidence_level,
            "peak_ppm": ev.peak_ppm, "rate": ev.estimated_emission_rate, "duration_h": ev.duration_h,
            "loss": ev.financial_loss, "loss_min": ev.loss_min, "loss_max": ev.loss_max,
            "loss_forecast": ev.loss_forecast,
            "priority": ev.priority, "priority_score": ev.priority_score, "repeat_of_id": ev.repeat_of_id,
            "has_task": ev.task is not None}


def filter_events(db, equipment=None, source=None, priority=None, status=None, date_from=None, date_to=None):
    """The period selects events that overlap it at least partly."""
    return [e for e in all_events(db)
            if (not equipment or e.equipment.code == equipment)
            and (not source or e.detection_source == source)
            and (not priority or e.priority == priority)
            and (not status or e.status == status)
            and (not date_from or e.ended_at.date() >= date_from)
            and (not date_to or e.detected_at.date() <= date_to)]


def event_detail(db: Session, ev: LeakEvent) -> dict:
    s = sv.get_settings(db)
    events = all_events(db)
    loss = sv.loss_for(ev, s)
    _, _, factors = sv.priority_for(ev, sv.previous_events(ev, events))
    cmp = sv.comparison(db, ev)
    repeats = [e.id for e in events if e.repeat_of_id == ev.id]
    return event_row(ev) | {
        "meter": meter(ev), "typical_repair_cost": ev.equipment.typical_repair_cost,
        "calc": {"mass_kg": loss.mass_kg, "volume_m3": loss.volume_m3, "density": finance.METHANE_DENSITY, **s},
        "factors": factors, "comparison": cmp, "task": task_row(ev, sv.model_now(db)),
        "allowed": sv.allowed_statuses(ev, cmp["can_verify"]), "repeat_event_ids": repeats,
        "history": [{"id": h.id, "at": h.at, "actor": h.actor, "kind": h.kind, "status": h.status, "text": h.text}
                    for h in reversed(ev.history)],
    }


def meter(ev: LeakEvent) -> dict | None:
    """The metered release behind the event. Only a test site has such an answer key."""
    if ev.detection_source != "recorded":
        return None
    r = dataset.releases()
    r = r[(r["start"] < ev.ended_at) & (r["end"] > ev.detected_at)]
    if r.empty:
        return {"unit": None, "rate": None}
    overlap = r["end"].clip(upper=ev.ended_at) - r["start"].clip(lower=ev.detected_at)
    best = r.loc[overlap.idxmax()]
    return {"unit": dataset.UNITS[best["code"]][0], "rate": float(best["rate_kg_h"])}


def event_series(db: Session, ev: LeakEvent) -> list[dict]:
    """Highest reading above background among all sensors, every 5 minutes."""
    done = ev.task.completed_date if ev.task else None
    t = sv.get_signal(db).table
    t = t.loc[ev.detected_at - timedelta(hours=6):(done or ev.ended_at) + timedelta(hours=48 if done else 6)]
    t = t[t["readings"] > 0]
    # Sensors are shared, so gas from other units shows up too and must be told apart.
    other = np.zeros(len(t), bool)
    for o in db.scalars(select(LeakEvent).where(LeakEvent.equipment_id != ev.equipment_id)):
        other |= np.asarray((t.index >= o.detected_at) & (t.index <= o.ended_at))
    return [{"t": i.to_pydatetime(), "ppm": float(x), "anomaly": bool(a), "other": bool(o)}
            for i, x, a, o in zip(t.index, t["excess"], t["is_anomaly"], other)]


def real(events):
    return [e for e in events if e.status != "False Positive"]


def daily(db: Session, events) -> list[dict]:
    """Daily emissions and losses: the event rate is spread over its duration."""
    s = sv.get_settings(db)
    now = sv.model_now(db)
    first = max(sv.model_start(db).date(), now.date() - timedelta(days=29))
    days = {first + timedelta(days=i): 0.0 for i in range((now.date() - first).days + 1)}
    for e in real(events):
        t, end = e.detected_at, e.detected_at + timedelta(hours=e.duration_h)
        while t < end:
            nxt = min(end, datetime.combine(t.date() + timedelta(days=1), datetime.min.time()))
            if t.date() in days:
                days[t.date()] += e.estimated_emission_rate * (nxt - t).total_seconds() / 3600
            t = nxt
    return [{"date": d, "kg": kg,
             "loss": finance.gas_volume_m3(kg, 1, s["methane_fraction"]) * s["price_per_m3"]}
            for d, kg in days.items()]


def dashboard(db: Session) -> dict:
    events = all_events(db)
    ok = real(events)
    now = sv.model_now(db)
    s = sv.get_settings(db)
    open_events = [e for e in ok if e.status not in sv.CLOSED]
    verified = list(db.scalars(select(VerificationRecord)))
    active = [e for e in ok if e.active]
    return {
        "events": len(events), "confirmed": sum(e.status in sv.CONFIRMED for e in events),
        "resolved": sum(e.status in ("Repaired", "Verified") for e in events),
        "verified": sum(e.status == "Verified" for e in events),
        "false_positive": sum(e.status == "False Positive" for e in events),
        "open_tasks": sum(e.task is not None and e.task.completed_date is None for e in ok),
        "overdue_tasks": sum(bool(e.task) and task_row(e, now)["overdue"] for e in ok),
        "loss": sum(e.financial_loss for e in ok), "loss_min": sum(e.loss_min for e in ok),
        "loss_max": sum(e.loss_max for e in ok),
        "prevented": sum(v.estimated_financial_savings for v in verified), "forecast_days": s["forecast_days"],
        "active_rate": sum(e.estimated_emission_rate for e in active), "active_events": len(active),
        "active_loss_forecast": sum(e.loss_forecast for e in active),
        "active_units": sorted({e.equipment.name for e in active}),
        "daily": daily(db, events), "queue": [event_row(e) for e in open_events][:5],
    }


def analytics(db: Session) -> dict:
    events = all_events(db)
    ok = real(events)
    saved = {v.leak_event_id: v.estimated_financial_savings for v in db.scalars(select(VerificationRecord))}
    by_eq = []
    for eq in db.scalars(select(Equipment)):
        mine = [e for e in ok if e.equipment_id == eq.id]
        by_eq.append({
            "code": eq.code, "name": eq.name, "events": len(mine),
            "loss": sum(e.financial_loss for e in mine), "loss_min": sum(e.loss_min for e in mine),
            "loss_max": sum(e.loss_max for e in mine), "hours": sum(e.duration_h for e in mine),
            "repair_cost": sum(e.task.repair_cost for e in mine if e.task),
            "savings": sum(saved.get(e.id, 0) for e in mine)})
    by_eq.sort(key=lambda r: -r["loss"])
    repairs = []
    for e in ok:
        if e.status in ("Repaired", "Verified"):
            c = sv.comparison(db, e)
            repairs.append({"event_id": e.id, "equipment": e.equipment.name, "status": e.status,
                            "rate_before": c["rate_before"], "rate_after": c["rate_after"], "reduction": c["reduction"],
                            "repair_cost": e.task.repair_cost, "savings": saved.get(e.id),
                            "hours_to_fix": (e.task.completed_date - e.detected_at).total_seconds() / 3600})
    return {"by_equipment": by_eq, "daily": daily(db, events), "repairs": repairs,
            "forecast_days": sv.get_settings(db)["forecast_days"],
            "totals": {"loss": sum(e.financial_loss for e in ok),
                       "repair_done": sum(r["repair_cost"] for r in repairs),
                       "repair_planned": sum(e.task.repair_cost for e in ok if e.task and not e.task.completed_date),
                       "savings": sum(saved.values())}}


def quality() -> dict:
    load = lambda name: json.loads((ROOT / "assets" / name).read_text(encoding="utf-8"))
    return {"week": load("week_metrics.json"), "holdout": load("holdout_metrics.json")}


def map_objects(db: Session) -> dict:
    events = all_events(db)
    f = db.scalar(select(Facility))
    return {"facility": {"name": f.name, "latitude": f.latitude, "longitude": f.longitude},
            "equipment": [{"id": eq.id, "code": eq.code, "name": eq.name, "type": eq.equipment_type,
                           "latitude": eq.latitude, "longitude": eq.longitude,
                           "events": [event_row(e) for e in sorted(events, key=lambda x: x.detected_at, reverse=True)
                                      if e.equipment_id == eq.id]} for eq in db.scalars(select(Equipment))],
            "sensors": [{"name": x.name, "latitude": x.latitude, "longitude": x.longitude, "height": x.height}
                        for x in db.scalars(select(Sensor))]}


def satellite() -> list[dict]:
    d = dataset.satellite()
    return d.rename(columns={"rate_t_h": "rate", "uncertainty_t_h": "uncertainty"}).to_dict("records")
