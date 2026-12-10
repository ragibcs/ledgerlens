from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    processing_port: int = 8000
    log_level: str = "INFO"
    internal_api_token: str = ""
    upload_dir: str = "/app/storage/uploads"

    # OCR settings
    ocr_language: str = "eng"
    ocr_dpi: int = 300
    ocr_max_workers: int = 4
    min_digital_text_chars: int = 40

    # Embedding settings
    embedding_provider: str = "local_hash"
    embedding_dimension: int = 384
    openai_embedding_model: str = "text-embedding-3-small"

    # Multi-provider LLM settings
    llm_provider: str = "auto"
    llm_model: str = ""
    llm_temperature: float = 0.0
    llm_timeout_seconds: float = 45.0
    llm_max_retries: int = 3
    llm_fallback_order: str = "anthropic,openai,gemini,groq,openai_compatible,heuristic"

    # Provider credentials & defaults
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-3-5-sonnet-latest"

    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    groq_api_key: str = ""
    groq_model: str = "llama-3.3-70b-versatile"

    openai_compatible_base_url: str = ""
    openai_compatible_api_key: str = ""
    openai_compatible_model: str = "qwen2.5:14b"

    def fallback_chain(self) -> list[str]:
        return [p.strip().lower() for p in self.llm_fallback_order.split(",") if p.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
