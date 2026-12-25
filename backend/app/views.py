"""Data views for the API and reports."""
import json
from datetime import datetime, timedelta

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from . import detection, finance, services as sv
from .db import ROOT
from .models import Equipment, Facility, LeakEvent, SensorReading, VerificationRecord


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
            "reason": ev.reason, "confidence": ev.confidence_level, "mean_ppm": ev.mean_ppm,
            "peak_ppm": ev.peak_ppm, "rate": ev.estimated_emission_rate, "duration_h": ev.duration_h,
            "loss": ev.financial_loss, "loss_min": ev.loss_min, "loss_max": ev.loss_max,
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
        "baseline_ppm": ev.equipment.baseline_ppm, "kg_h_per_ppm": ev.equipment.kg_h_per_ppm,
        "typical_repair_cost": ev.equipment.typical_repair_cost,
        "calc": {"mass_kg": loss.mass_kg, "volume_m3": loss.volume_m3, "density": finance.METHANE_DENSITY, **s},
        "factors": factors, "comparison": cmp, "task": task_row(ev, sv.model_now(db)),
        "allowed": sv.allowed_statuses(ev, cmp["can_verify"]), "repeat_event_ids": repeats,
        "history": [{"id": h.id, "at": h.at, "actor": h.actor, "kind": h.kind, "status": h.status, "text": h.text}
                    for h in reversed(ev.history)],
    }


def event_series(db: Session, ev: LeakEvent) -> list[dict]:
    done = ev.task.completed_date if ev.task else None
    start = ev.detected_at - timedelta(hours=48)
    end = (done or ev.ended_at) + timedelta(hours=72)
    rows = db.execute(select(SensorReading.recorded_at, SensorReading.methane_concentration, SensorReading.is_anomaly)
                      .where(SensorReading.equipment_id == ev.equipment_id, SensorReading.recorded_at.between(start, end))
                      .order_by(SensorReading.recorded_at)).all()
    step = max(1, len(rows) // 300)
    return [{"t": r[0], "ppm": r[1], "anomaly": r[2]} for r in rows[::step]]


def real(events):
    return [e for e in events if e.status != "False Positive"]


def daily(db: Session, events) -> list[dict]:
    """Daily emissions and losses: the event rate is spread over its duration."""
    s = sv.get_settings(db)
    now = sv.model_now(db)
    days = {(now - timedelta(days=i)).date(): 0.0 for i in range(29, -1, -1)}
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
        "active_loss_per_day": sum(finance.gas_volume_m3(e.estimated_emission_rate, 24, s["methane_fraction"])
                                   for e in active) * s["price_per_m3"],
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
                            "ppm_before": c["ppm_before"], "ppm_after": c["ppm_after"], "reduction": c["reduction"],
                            "repair_cost": e.task.repair_cost, "savings": saved.get(e.id),
                            "hours_to_fix": (e.task.completed_date - e.detected_at).total_seconds() / 3600})
    return {"by_equipment": by_eq, "daily": daily(db, events), "repairs": repairs,
            "forecast_days": sv.get_settings(db)["forecast_days"],
            "totals": {"loss": sum(e.financial_loss for e in ok),
                       "repair_done": sum(r["repair_cost"] for r in repairs),
                       "repair_planned": sum(e.task.repair_cost for e in ok if e.task and not e.task.completed_date),
                       "savings": sum(saved.values())}}


def quality(db: Session) -> dict:
    rows = db.execute(select(Equipment.code, SensorReading.recorded_at, SensorReading.true_rate, SensorReading.rule_flag,
                             SensorReading.if_flag, SensorReading.is_anomaly).join(Equipment)
                      .where(SensorReading.true_rate.is_not(None))
                      .order_by(Equipment.code, SensorReading.recorded_at)).all()
    d = pd.DataFrame(rows, columns=["code", "recorded_at", "true_rate", "rule_flag", "if_flag", "is_anomaly"])
    d["recorded_at"] = pd.to_datetime(d["recorded_at"])
    demo = {"readings": len(d), "events": detection.event_metrics(d),
            "methods": {k: detection.point_metrics(d, f) for k, f in
                        (("rules", "rule_flag"), ("isolation_forest", "if_flag"), ("combined", "is_anomaly"))}}
    # Gas mass: sensor-based estimate against the simulator ground truth.
    errors = []
    for e in real(all_events(db)):
        m = d[(d["code"] == e.equipment.code) & (d["recorded_at"] >= e.detected_at) & (d["recorded_at"] <= e.ended_at)]
        true_mass = m["true_rate"].sum() * sv.STEP_H
        if e.detection_source == "synthetic" and true_mass > 0:
            errors.append({"event_id": e.id, "equipment": e.equipment.name, "true_kg": true_mass,
                           "estimated_kg": e.estimated_emission_rate * e.duration_h,
                           "error": e.estimated_emission_rate * e.duration_h / true_mass - 1})
    path = ROOT / "assets" / "holdout_metrics.json"
    return {"demo": demo, "holdout": json.loads(path.read_text(encoding="utf-8")), "mass_errors": errors,
            "mean_abs_error": sum(abs(x["error"]) for x in errors) / len(errors) if errors else None}


def map_objects(db: Session) -> dict:
    events = all_events(db)
    f = db.scalar(select(Facility))
    return {"facility": {"name": f.name, "latitude": f.latitude, "longitude": f.longitude},
            "equipment": [{"id": eq.id, "code": eq.code, "name": eq.name, "type": eq.equipment_type,
                           "latitude": eq.latitude, "longitude": eq.longitude, "baseline_ppm": eq.baseline_ppm,
                           "events": [event_row(e) for e in sorted(events, key=lambda x: x.detected_at, reverse=True)
                                      if e.equipment_id == eq.id]} for eq in db.scalars(select(Equipment))]}
