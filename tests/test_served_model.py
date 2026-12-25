"""The committed model must work through the same code path the API uses.

An offline score is not enough. The model once scored 27 of 68 failures offline
and 0 of 68 through the API, because it was trained on inputs the API never gets.
"""
from sklearn.metrics import confusion_matrix
from sklearn.model_selection import train_test_split

from backend.schemas.request import MachineData
from backend.services.ml_service import ml_service
from ml.data_loader import load_data

TARGET = "Machine failure"
READINGS = [
    "Air temperature [K]",
    "Process temperature [K]",
    "Rotational speed [rpm]",
    "Torque [Nm]",
    "Tool wear [min]",
]


def test_model_uses_only_readings_the_api_receives():
    assert list(ml_service.scaler.feature_names_in_) == READINGS


def test_served_predictions_catch_held_out_failures():
    # Same split as ml/train.py, so none of these rows were trained on.
    df = load_data()
    _, test_df = train_test_split(df, test_size=0.2, random_state=42, stratify=df[TARGET])
    failed = test_df[test_df[TARGET] == 1]
    healthy = test_df[test_df[TARGET] == 0].sample(200, random_state=0)
    rows = [*failed.to_dict("records"), *healthy.to_dict("records")]

    actual = [row[TARGET] for row in rows]
    served = [
        ml_service.predict(MachineData(**{name: row[name] for name in READINGS}))["prediction"]
        for row in rows
    ]

    _, false_alarms, _, caught = confusion_matrix(actual, served).ravel()
    assert caught / len(failed) >= 0.7
    assert false_alarms / len(healthy) <= 0.05
