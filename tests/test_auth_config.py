import pytest
from pydantic import ValidationError

from backend.auth.config import Settings


@pytest.mark.parametrize("secret", ["changethis", "production_secret_key_change_me", "supersecretkey"])
def test_public_placeholder_secrets_are_rejected(secret):
    with pytest.raises(ValidationError):
        Settings(JWT_SECRET_KEY=secret)


def test_empty_secret_becomes_random():
    first = Settings(JWT_SECRET_KEY="").JWT_SECRET_KEY
    second = Settings(JWT_SECRET_KEY="").JWT_SECRET_KEY
    assert len(first) >= 32
    assert first != second


def test_private_secret_is_kept():
    assert Settings(JWT_SECRET_KEY="a-private-value").JWT_SECRET_KEY == "a-private-value"
