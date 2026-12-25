"""End-to-end scenario over HTTP."""
import io

import pytest
from openpyxl import load_workbook

pytestmark = pytest.mark.usefixtures("fresh")


def top_event(client, h):
    return client.get("/api/dashboard", headers=h).json()["queue"][0]


def post(client, h, path, body, code=200):
    r = client.post(path, json=body, headers=h)
    assert r.status_code == code, r.text
    return r.json()


def task_body(client, h, **kw):
    day = client.get("/api/meta", headers=h).json()["model_now"][:10]
    return {"assigned_to": "Shift mechanic", "description": "Replace the seal", "repair_cost": 7000,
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
    assert d["events"] == 8 and d["verified"] == 2 and d["false_positive"] == 1
    assert d["loss_min"] < d["loss"] < d["loss_max"]
    top = d["queue"][0]
    assert top["equipment_code"] == "K-1" and top["priority"] == "Critical"
    q = client.get("/api/quality", headers=h).json()
    assert q["demo"]["events"]["recall"] == 1 and q["demo"]["events"]["fp"] == 1


def test_success_path(client, auth):
    h = auth["engineer"]
    before = client.get("/api/dashboard", headers=h).json()
    eid = top_event(client, h)["id"]
    d = repair(client, h, eid)
    assert not d["comparison"]["can_verify"]
    r = client.post(f"/api/events/{eid}/status", json={"status": "Verified"}, headers=h)
    assert r.status_code == 409 and "Enough readings" in r.json()["detail"]
    d = post(client, h, f"/api/events/{eid}/simulate", {"outcome": "success"})
    assert d["comparison"]["can_verify"] and d["comparison"]["reduction"] > 0.95
    d = post(client, h, f"/api/events/{eid}/status", {"status": "Verified"})
    assert d["status"] == "Verified"
    after = client.get("/api/dashboard", headers=h).json()
    assert after["events"] == before["events"]
    assert after["prevented"] > before["prevented"]


def test_failed_repair_is_not_verified(client, auth):
    h = auth["engineer"]
    eid = top_event(client, h)["id"]
    loss = repair(client, h, eid)["loss"]
    d = post(client, h, f"/api/events/{eid}/simulate", {"outcome": "failure"})
    assert not d["comparison"]["can_verify"]
    assert len(d["repeat_event_ids"]) == 1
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
    s = {"price_per_m3": 0.6, "methane_fraction": 0.92, "uncertainty": 0.35, "forecast_days": 30}
    assert client.put("/api/settings", json=s, headers=e).status_code == 403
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
    assert r["imported"] == 48 and r["rejected"] == 0 and len(r["new_events"]) == 1
    ev = client.get(f"/api/events/{r['new_events'][0]}", headers=h).json()
    assert ev["source"] == "csv" and ev["equipment_code"] == "S-2"
    again = upload(client, h, sample).json()
    assert again["imported"] == 0 and again["duplicates"] == 48
    head = b"equipment_id,recorded_at,methane_concentration,pressure,temperature,gas_flow\n"
    bad = upload(client, h, head + b"X-9,2099-01-01T00:00:00,abc,1,1,1\nS-2,nope,5,1,1,1\n").json()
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
