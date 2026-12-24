
import secrets

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings

# Values published in this repository's history; never valid as a real secret.
_PUBLIC_JWT_SECRETS = {"changethis", "production_secret_key_change_me", "supersecretkey"}

class Settings(BaseSettings):
    GITHUB_CLIENT_ID: str = ""
    GITHUB_CLIENT_SECRET: str = ""
    # Unset or empty: use a random per-process key (logins reset on restart).
    JWT_SECRET_KEY: str = Field(default="", validate_default=True)
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours
    FRONTEND_URL: str = "http://localhost:5173"
    BACKEND_URL: str = "" # Optional: Force specific backend URL (e.g. for Render)

    @field_validator("JWT_SECRET_KEY")
    @classmethod
    def _require_private_secret(cls, value: str) -> str:
        if value in _PUBLIC_JWT_SECRETS:
            raise ValueError("JWT_SECRET_KEY is a public placeholder; set a private random value")
        return value or secrets.token_urlsafe(48)

    class Config:
        env_file = ".env"
        extra = "ignore" 

settings = Settings()
