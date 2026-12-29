import gc
import secrets
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from openlaserpi.core import Config
from openlaserpi.main import create_app


@pytest.fixture(scope="module")
def collect_before_usb():
    # Hundreds of previous FastAPI test apps leave cycles. Schedule a full
    # collection on the idle side of the PTY fixture. GC remains enabled,
    # including during the deliberate stall and watchdog tests.
    gc.collect()


@pytest.fixture
def setup_data():
    return dict(
        name="owner",
        password=secrets.token_urlsafe(18),
        language="de",
        mode="simulation",
        profile="simulator",
        safety=True,
    )


@pytest.fixture
def api(tmp_path: Path):
    with TestClient(
        create_app(Config(tmp_path, tmp_path / "web", simulation_rate=40)),
        headers={"x-openlaserpi": "1"},
    ) as client:
        yield client


@pytest.fixture
def client(api, setup_data):
    assert api.post("/api/setup", json=setup_data).status_code == 200
    return api


@pytest.fixture
def observed():
    def command(session, action, **kwargs):
        status = session.get("/api/status").json()
        return dict(
            action=action, instance=status["instance"], epoch=status["machine"]["epoch"], **kwargs
        )

    return command


@pytest.fixture
def example_profiles(client):
    """Opt in to the old immutable example records for compatibility tests."""
    from openlaserpi.configuration.profiles import builtin_profiles

    db = client.app.state.service.db
    for key, model in builtin_profiles().items():
        if not model.simulated:
            client.portal.call(db.save, "profiles", key, model.name, model.model_dump(), "fixture")
