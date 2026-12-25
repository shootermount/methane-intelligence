"""HTTP API and static hosting of the built frontend."""
import hashlib
import hmac
import os
import secrets
from contextlib import asynccontextmanager
from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy.orm import Session

from . import reports, services as sv, views
from .db import ROOT, SessionLocal
from .models import LeakEvent, MaintenanceTask, Setting

SECRET = os.getenv("SECRET_KEY", secrets.token_hex(32)).encode()
STATIC = ROOT.parent / "frontend" / "dist"
MAX_UPLOAD = 3 * 1024 * 1024
Role = Literal["manager", "engineer"]
ROLE_NAMES = {"manager": "Manager", "engineer": "Engineer"}


@asynccontextmanager
async def lifespan(_):
    sv.init_db()
    yield


app = FastAPI(title="Methane Intelligence (demo)", version="1.0.0", lifespan=lifespan)


@app.exception_handler(sv.DomainError)
def domain_error(_: Request, exc: sv.DomainError):
    return JSONResponse({"detail": str(exc)}, status_code=409)


def read_db():
    with SessionLocal() as db:
        yield db


def write_db():
    with sv.LOCK, SessionLocal() as db:
        yield db


def sign(role: str) -> str:
    return f"{role}.{hmac.new(SECRET, role.encode(), hashlib.sha256).hexdigest()}"


def current_role(authorization: Annotated[str, Header()] = "") -> str:
    token = authorization.removeprefix("Bearer ")
    role = token.split(".")[0]
    if role not in ROLE_NAMES or not hmac.compare_digest(token.encode(), sign(role).encode()):
        raise HTTPException(401, "Sign in to the demo")
    return role


def only(role: str):
    def check(current: Annotated[str, Depends(current_role)]) -> str:
        if current != role:
            raise HTTPException(403, f"This action is available to the {ROLE_NAMES[role]} role")
        return ROLE_NAMES[current]
    return check


Read = Annotated[Session, Depends(read_db)]
Write = Annotated[Session, Depends(write_db)]
AnyRole = Depends(current_role)
Engineer = Annotated[str, Depends(only("engineer"))]
Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]
Required = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=500)]


def get_event(db: Session, event_id: int) -> LeakEvent:
    ev = db.get(LeakEvent, event_id)
    if not ev:
        raise HTTPException(404, "Event not found")
    return ev


class Login(BaseModel):
    role: Role


class StatusIn(BaseModel):
    status: Literal[tuple(sv.STATUSES)]
    comment: Text = ""


class CommentIn(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class TaskIn(BaseModel):
    assigned_to: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
    description: Required
    repair_cost: float = Field(ge=0, le=10_000_000, allow_inf_nan=False)
    planned_date: date


class SettingsIn(BaseModel):
    price_per_m3: float = Field(gt=0, le=100, allow_inf_nan=False)
    methane_fraction: float = Field(ge=0.5, le=1, allow_inf_nan=False)
    uncertainty: float = Field(ge=1, le=10, allow_inf_nan=False)  # factor
    forecast_days: int = Field(ge=1, le=365)


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


@app.post("/api/auth/demo")
def login(body: Login):
    return {"token": sign(body.role), "role": body.role}


@app.get("/api/meta", dependencies=[AnyRole])
def meta(db: Read):
    f = views.map_objects(db)
    return {"model_now": sv.model_now(db), "model_start": sv.model_start(db), "hours_left": sv.hours_left(db),
            "facility": f["facility"]["name"], "statuses": sv.STATUSES,
            "equipment": [{"code": e["code"], "name": e["name"]} for e in f["equipment"]], "sensors": len(f["sensors"]),
            "settings": sv.get_settings(db)}


@app.get("/api/dashboard", dependencies=[AnyRole])
def dashboard(db: Read):
    return views.dashboard(db)


@app.get("/api/map", dependencies=[AnyRole])
def map_objects(db: Read):
    return views.map_objects(db)


@app.get("/api/analytics", dependencies=[AnyRole])
def analytics(db: Read):
    return views.analytics(db)


@app.get("/api/quality", dependencies=[AnyRole])
def quality():
    return views.quality()


@app.get("/api/satellite", dependencies=[AnyRole])
def satellite():
    return views.satellite()


@app.get("/api/events", dependencies=[AnyRole])
def events(db: Read, equipment: str | None = None, source: str | None = None, priority: str | None = None,
           status: str | None = None, date_from: date | None = None, date_to: date | None = None):
    return [views.event_row(e) for e in views.filter_events(db, equipment, source, priority, status, date_from, date_to)]


@app.get("/api/events/{event_id}", dependencies=[AnyRole])
def event(event_id: int, db: Read):
    return views.event_detail(db, get_event(db, event_id))


@app.get("/api/events/{event_id}/series", dependencies=[AnyRole])
def series(event_id: int, db: Read):
    return views.event_series(db, get_event(db, event_id))


def saved(db: Session, ev: LeakEvent) -> dict:
    db.commit()
    db.expire_all()
    return views.event_detail(db, ev)


@app.post("/api/events/{event_id}/status")
def set_status(event_id: int, body: StatusIn, db: Write, actor: Engineer):
    ev = get_event(db, event_id)
    sv.change_status(db, ev, body.status, actor, body.comment)
    return saved(db, ev)


@app.post("/api/events/{event_id}/comments")
def comment(event_id: int, body: CommentIn, db: Write, role: Annotated[str, AnyRole]):
    ev = get_event(db, event_id)
    sv.log(db, ev.id, sv.model_now(db), ROLE_NAMES[role], "comment", body.text)
    return saved(db, ev)


@app.post("/api/events/{event_id}/task")
def create_task(event_id: int, body: TaskIn, db: Write, actor: Engineer):
    ev = get_event(db, event_id)
    planned = datetime.combine(body.planned_date, datetime.max.time().replace(microsecond=0))
    if planned < sv.model_now(db):
        raise HTTPException(422, "The due date cannot be earlier than the current demo time")
    sv.create_task(db, ev, actor, body.assigned_to, body.description, body.repair_cost, planned)
    return saved(db, ev)


@app.put("/api/tasks/{task_id}")
def update_task(task_id: int, body: TaskIn, db: Write, actor: Engineer):
    task = db.get(MaintenanceTask, task_id)
    if not task:
        raise HTTPException(404, "Task not found")
    if task.event.status in sv.CLOSED:
        raise HTTPException(409, "A closed task cannot be edited")
    if body.planned_date < sv.model_now(db).date() and body.planned_date != task.planned_date.date():
        raise HTTPException(422, "The due date cannot be earlier than the current demo time")
    task.assigned_to, task.description, task.repair_cost = body.assigned_to, body.description, body.repair_cost
    task.planned_date = datetime.combine(body.planned_date, datetime.max.time().replace(microsecond=0))
    sv.log(db, task.leak_event_id, sv.model_now(db), actor, "task",
           f"Task updated. Assignee: {task.assigned_to}. Due: {task.planned_date:%d %b %Y}. "
           f"Estimate: {reports.money(task.repair_cost)}.")
    sv.recalculate(db)
    return saved(db, task.event)


@app.get("/api/tasks", dependencies=[AnyRole])
def tasks(db: Read):
    now = sv.model_now(db)
    return [views.task_row(e, now) for e in views.all_events(db) if e.task]


@app.post("/api/demo/next", dependencies=[AnyRole])
def play_next(db: Write):
    result = sv.play_next(db)
    db.commit()
    return result


@app.post("/api/readings/upload")
def upload(file: UploadFile, db: Write, _: Engineer):
    content = file.file.read(MAX_UPLOAD + 1)
    if len(content) > MAX_UPLOAD:
        raise HTTPException(413, "The file is larger than 3 MB")
    result = sv.import_csv(db, content)
    db.commit()
    return result


def attachment(content, media: str, name: str) -> Response:
    return Response(content, media_type=media, headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.get("/api/readings/sample.csv", dependencies=[AnyRole])
def sample(db: Read):
    return attachment(sv.sample_csv(db), "text/csv; charset=utf-8", "sensor_sample.csv")


@app.put("/api/settings")
def save_settings(body: SettingsIn, db: Write, _: Annotated[str, Depends(only("manager"))]):
    for k, v in body.model_dump().items():
        db.merge(Setting(key=k, value=float(v)))
    db.flush()
    sv.refresh_forecasts(db)
    sv.recalculate(db)
    db.commit()
    return sv.get_settings(db)


@app.get("/api/reports/summary", dependencies=[AnyRole])
def report_summary(db: Read, date_from: date | None = None, date_to: date | None = None):
    r = reports.build(db, date_from, date_to)
    return {"rows": [{"label": a, "value": str(b)} for a, b in reports.summary_rows(r)], "events": len(r["events"])}


@app.get("/api/reports/{kind}", dependencies=[AnyRole])
def report(kind: Literal["pdf", "xlsx"], db: Read, date_from: date | None = None, date_to: date | None = None):
    r = reports.build(db, date_from, date_to)
    if kind == "pdf":
        return attachment(reports.pdf(r), "application/pdf", "methane_report.pdf")
    return attachment(reports.xlsx(r), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                      "methane_report.xlsx")


@app.post("/api/demo/reset", dependencies=[AnyRole])
def reset(db: Write):
    sv.reset(db)
    return {"status": "ok"}


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "DELETE"], include_in_schema=False)
def api_missing(path: str):
    raise HTTPException(404, "API endpoint not found")


if STATIC.exists():
    app.mount("/assets", StaticFiles(directory=STATIC / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        file = (STATIC / path).resolve()
        if path and file.is_relative_to(STATIC.resolve()) and file.is_file():
            return FileResponse(file)
        return FileResponse(STATIC / "index.html", headers={"Cache-Control": "no-cache"})
