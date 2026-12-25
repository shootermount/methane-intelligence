import os
import tempfile

# Tests use a temporary database and never touch demo data.
os.environ["DB_PATH"] = os.path.join(tempfile.mkdtemp(), "test.db")

import pytest
from fastapi.testclient import TestClient


@pytest.fixture(scope="session")
def client():
    from app.main import app
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="session")
def auth(client):
    def headers(role):
        return {"Authorization": "Bearer " + client.post("/api/auth/demo", json={"role": role}).json()["token"]}
    return {"engineer": headers("engineer"), "manager": headers("manager")}


@pytest.fixture
def fresh(client, auth):
    assert client.post("/api/demo/reset", headers=auth["engineer"]).status_code == 200
