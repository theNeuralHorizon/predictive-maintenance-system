"""A missing sensor reading must be refused, never scored as if it were normal."""
import pytest
from fastapi.testclient import TestClient

from backend.api.routes import get_current_user
from backend.main import app
from backend.utils.metrics import metrics_collector

MACHINE = {
    "Air temperature [K]": 298.1,
    "Process temperature [K]": 308.6,
    "Rotational speed [rpm]": 1551,
    "Torque [Nm]": 42.8,
    "Tool wear [min]": 0,
}
ENGINE = {
    "engine_rpm": 2500,
    "oil_pressure_psi": 40,
    "coolant_temp_c": 90,
    "vibration_level": 0.5,
    "engine_temp_c": 100,
}


@pytest.fixture
def client():
    app.dependency_overrides[get_current_user] = lambda: {"sub": "tester"}
    yield TestClient(app)
    app.dependency_overrides.pop(get_current_user, None)


def without(readings, name):
    return {k: v for k, v in readings.items() if k != name}


def names_field(response, field):
    return any(field in error["loc"] for error in response.json()["detail"])


@pytest.mark.parametrize("path", ["/api/predict", "/api/ingest"])
@pytest.mark.parametrize("field", MACHINE)
def test_machine_reading_missing_or_null(client, path, field):
    before = metrics_collector._predictions_total
    for body in (without(MACHINE, field), {**MACHINE, field: None}):
        response = client.post(path, json=body)
        assert response.status_code == 422
        assert names_field(response, field)
    assert metrics_collector._predictions_total == before


@pytest.mark.parametrize("field", ENGINE)
def test_engine_reading_missing_or_null(client, field):
    for bad in (without(ENGINE, field), {**ENGINE, field: None}):
        response = client.post("/api/predict/sequence", json={"sequence": [ENGINE, bad]})
        assert response.status_code == 422
        assert names_field(response, field)


def test_empty_sequence_is_refused(client):
    assert client.post("/api/predict/sequence", json={"sequence": []}).status_code == 422


def test_infinite_reading_is_refused(client):
    response = client.post("/api/predict", json={**MACHINE, "Torque [Nm]": "inf"})
    assert response.status_code == 422


def test_complete_readings_still_work(client):
    # The web app sends the short names, the docs use the dataset's column names.
    short = {
        "air_temperature": 298.1,
        "process_temperature": 308.6,
        "rotational_speed": 1551,
        "torque": 42.8,
        "tool_wear": 0,
    }
    for body in (MACHINE, short):
        assert client.post("/api/predict", json=body).status_code == 200
        assert client.post("/api/ingest", json=body).status_code == 202
    assert client.post("/api/predict/sequence", json={"sequence": [ENGINE] * 10}).status_code == 200


def test_zero_is_a_real_reading(client):
    assert client.post("/api/predict", json={**MACHINE, "Torque [Nm]": 0}).status_code == 200
