"""End-to-end scenario over HTTP, on recorded data."""
import io

import pytest
from openpyxl import load_workbook

pytestmark = pytest.mark.usefixtures("fresh")


def top_event(client, h):
    return client.get("/api/dashboard", headers=h).json()["queue"][0]


def post(client, h, path, body=None, code=200):
    r = client.post(path, json=body or {}, headers=h)
    assert r.status_code == code, r.text
    return r.json()


def task_body(client, h, **kw):
    day = client.get("/api/meta", headers=h).json()["model_now"][:10]
    return {"assigned_to": "Shift mechanic", "description": "Replace the seal", "repair_cost": 900,
            "planned_date": day} | kw


def repair(client, h, eid):
    for st in ("Under Review", "Confirmed"):
        post(client, h, f"/api/events/{eid}/status", {"status": st})
    d = post(client, h, f"/api/events/{eid}/task", task_body(client, h))
    assert d["status"] == "Repair Scheduled"
    for st in ("In Progress", "Repaired"):
        d = post(client, h, f"/api/events/{eid}/status", {"status": st})
    return d


def test_seed(client, auth):
    h = auth["manager"]
    d = client.get("/api/dashboard", headers=h).json()
    assert d["events"] == 19 and d["active_events"] == 1 and d["false_positive"] == 2
    assert d["verified"] >= 3 and d["prevented"] > 0
    assert d["loss_min"] < d["loss"] < d["loss_max"]
    top = d["queue"][0]
    assert top["equipment_code"] == "TK-1" and top["priority"] == "Critical" and top["active"]
    assert len(client.get("/api/satellite", headers=h).json()) == 1332
    assert len(client.get("/api/map", headers=h).json()["sensors"]) == 8


def test_success_path(client, auth):
    h = auth["engineer"]
    before = client.get("/api/dashboard", headers=h).json()
    eid = top_event(client, h)["id"]
    d = repair(client, h, eid)
    assert not d["comparison"]["can_verify"]
    r = client.post(f"/api/events/{eid}/status", json={"status": "Verified"}, headers=h)
    assert r.status_code == 409 and "Enough readings" in r.json()["detail"]
    post(client, h, "/api/demo/next")
    d = client.get(f"/api/events/{eid}", headers=h).json()
    assert d["comparison"]["can_verify"] and d["comparison"]["reduction"] > 0.9
    d = post(client, h, f"/api/events/{eid}/status", {"status": "Verified"})
    assert d["status"] == "Verified" and not d["repeat_event_ids"]
    assert client.get("/api/dashboard", headers=h).json()["prevented"] > before["prevented"]
    post(client, h, "/api/demo/next")
    assert client.get(f"/api/events/{eid}", headers=h).json()["comparison"] == d["comparison"]
    post(client, h, "/api/demo/next", code=409)  # the recording has ended


def test_repeat_leak_blocks_verification(client, auth):
    h = auth["engineer"]
    new = post(client, h, "/api/demo/next")["new_events"]
    eid = next(i for i in new if client.get(f"/api/events/{i}", headers=h).json()["equipment_code"] == "SW-1")
    loss = repair(client, h, eid)["loss"]
    post(client, h, "/api/demo/next")
    d = client.get(f"/api/events/{eid}", headers=h).json()
    assert not d["comparison"]["can_verify"] and len(d["repeat_event_ids"]) == 1
    assert d["loss"] == pytest.approx(loss)  # losses after the repair belong to the new event
    post(client, h, f"/api/events/{eid}/status", {"status": "Verified"}, 409)
    child = client.get(f"/api/events/{d['repeat_event_ids'][0]}", headers=h).json()
    assert child["repeat_of_id"] == eid and child["status"] == "Detected"


def test_roles_and_invalid_input(client, auth):
    e, m = auth["engineer"], auth["manager"]
    eid = top_event(client, e)["id"]
    assert client.get("/api/dashboard").status_code == 401
    assert client.get("/api/dashboard", headers={"Authorization": "Bearer engineer.bad"}).status_code == 401
    post(client, m, f"/api/events/{eid}/status", {"status": "Under Review"}, 403)
    post(client, e, f"/api/events/{eid}/status", {"status": "Repaired"}, 409)
    post(client, e, f"/api/events/{eid}/task", task_body(client, e, planned_date="2020-01-01"), 422)
    post(client, e, f"/api/events/{eid}/task", task_body(client, e, repair_cost=-1), 422)
    s = {"price_per_m3": 0.6, "methane_fraction": 0.92, "uncertainty": 3, "forecast_days": 30}
    assert client.put("/api/settings", json=s, headers=e).status_code == 403
    assert client.put("/api/settings", json=s | {"uncertainty": 0.5}, headers=m).status_code == 422
    old = client.get("/api/dashboard", headers=m).json()
    assert client.put("/api/settings", json=s, headers=m).status_code == 200
    new = client.get("/api/dashboard", headers=m).json()
    assert new["loss"] == pytest.approx(old["loss"] * 2)
    assert new["prevented"] == pytest.approx(old["prevented"] * 2)


def upload(client, h, content):
    return client.post("/api/readings/upload", files={"file": ("a.csv", content, "text/csv")}, headers=h)


def test_csv(client, auth):
    h = auth["engineer"]
    sample = client.get("/api/readings/sample.csv", headers=h).content
    r = upload(client, h, sample).json()
    assert r["imported"] == r["rows"] > 2000 and r["rejected"] == 0 and len(r["new_events"]) >= 1
    ev = client.get(f"/api/events/{r['new_events'][0]}", headers=h).json()
    assert ev["source"] == "csv" and ev["equipment_code"] == "SW-1" and ev["meter"] is None
    again = upload(client, h, sample).json()
    assert again["imported"] == 0 and again["duplicates"] == r["rows"]
    head = b"time,sensor,methane,wind_speed,wind_direction\n"
    bad = upload(client, h, head + b"2099-01-01T00:00:00,X,abc,1,1\nnope,S,5,1,1\n").json()
    assert bad["rejected"] == 2 and bad["imported"] == 0
    assert upload(client, h, b"a,b\n1,2\n").status_code == 409
    assert upload(client, h, b"").status_code == 409


def test_reports(client, auth):
    h = auth["engineer"]
    eid = top_event(client, h)["id"]
    post(client, h, f"/api/events/{eid}/task",
         task_body(client, h, assigned_to="=1+1", description="<b>& test"))
    pdf = client.get("/api/reports/pdf", headers=h)
    assert pdf.content[:4] == b"%PDF"
    wb = load_workbook(io.BytesIO(client.get("/api/reports/xlsx", headers=h).content))
    assert wb.sheetnames == ["Summary", "Events", "Repairs", "Before and after"]
    assert any(c.value == "=1+1" and c.data_type == "s" for row in wb["Repairs"] for c in row)
    empty = client.get("/api/reports/pdf?date_from=2000-01-01&date_to=2000-01-02", headers=h)
    assert empty.status_code == 200


def test_old_database_is_rebuilt(client, auth):
    from app import services as sv
    with sv.engine.begin() as c:
        c.exec_driver_sql("CREATE TABLE old_readings (id INTEGER PRIMARY KEY, equipment_id INTEGER REFERENCES equipment(id))")
        c.exec_driver_sql("INSERT INTO old_readings (equipment_id) VALUES (1)")
        c.exec_driver_sql("PRAGMA user_version = 0")
    sv.init_db()
    with sv.engine.connect() as c:
        assert not c.exec_driver_sql("SELECT name FROM sqlite_master WHERE name = 'old_readings'").all()
        assert c.exec_driver_sql("PRAGMA foreign_keys").scalar() == 1
    assert client.get("/api/dashboard", headers=auth["manager"]).json()["events"] == 19
