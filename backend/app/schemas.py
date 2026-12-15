from datetime import datetime
from uuid import UUID

from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models import AccountStatus, Role


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        if not any(char.islower() for char in value) or not any(char.isupper() for char in value) or not any(char.isdigit() for char in value) or not any(not char.isalnum() and not char.isspace() for char in value):
            raise ValueError("Password harus memuat huruf kecil, huruf besar, angka, dan simbol.")
        return value


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    name: str
    email: EmailStr
    role: Role
    account_status: AccountStatus
    created_at: datetime
    approved_at: datetime | None


class QuotaOut(BaseModel):
    quota_limit: int | None
    quota_used: int
    remaining: int | None
    is_unlimited: bool
    period_start: datetime | None
    period_end: datetime | None
    period_expired: bool


class OwnerUserOut(UserOut):
    quota: QuotaOut | None


class StatusUpdate(BaseModel):
    account_status: AccountStatus


class QuotaUpdate(BaseModel):
    quota_limit: int | None = Field(default=None, ge=0)
    is_unlimited: bool = False
    period_start: datetime | None = None
    period_end: datetime | None = None

    @model_validator(mode="after")
    def validate_quota(self):
        if not self.is_unlimited and self.quota_limit is None:
            raise ValueError("quota_limit wajib diisi kecuali akses unlimited.")
        if self.period_start and self.period_end and self.period_end <= self.period_start:
            raise ValueError("period_end harus setelah period_start.")
        return self


class OwnerOverview(BaseModel):
    total_users: int
    active_users: int
    pending_users: int
    suspended_users: int
    quota_used: int
    quota_limit: int


class ChatSendRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=12000)
    conversation_id: UUID | None = None
    mode: Literal["auto", "local", "web_search"] = "auto"
    stream: bool = False
    attachment_ids: list[UUID] = Field(default_factory=list, max_length=10)

    @field_validator("prompt")
    @classmethod
    def trim_prompt(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Pesan tidak boleh kosong.")
        return value


class ChatStatusOut(BaseModel):
    available: bool
    model: str | None
    message: str


class ChatSourceOut(BaseModel):
    title: str
    url: str
    snippet: str = ""
    published_date: str | None = None
    prompt_injection_detected: bool = False


class ChatMessageOut(BaseModel):
    id: UUID
    role: str
    content: str
    prompt_tokens: int | None
    completion_tokens: int | None
    created_at: datetime
    mode: Literal["local", "web_search"] | None = None
    sources: list[ChatSourceOut] = Field(default_factory=list)


class ConversationOut(BaseModel):
    id: UUID
    title: str
    updated_at: datetime


class ConversationDetailOut(ConversationOut):
    messages: list[ChatMessageOut]


class EditMessageRequest(BaseModel):
    content: str = Field(min_length=1, max_length=12000)

    @field_validator("content")
    @classmethod
    def trim_content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Pesan tidak boleh kosong.")
        return value


class SearchSourceOut(BaseModel):
    title: str
    url: str
    snippet: str
    published_date: str | None
    content: str
    fetch_error: str | None
    prompt_injection_detected: bool


class ChatReplyOut(BaseModel):
    conversation_id: UUID
    user_message: ChatMessageOut
    assistant_message: ChatMessageOut
    model: str
    total_tokens: int
    requested_mode: Literal["auto", "local", "web_search"] = "auto"
    mode: Literal["local", "web_search"] = "local"
    sources: list[ChatSourceOut] = Field(default_factory=list)
    notice: str | None = None


class SearchCheckRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    claim: str | None = Field(default=None, max_length=4_000)
    num_results: int = Field(default=5, ge=1, le=10)
    fetch_pages: int = Field(default=3, ge=0, le=5)

    @field_validator("query")
    @classmethod
    def trim_query(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Query pencarian tidak boleh kosong.")
        return value

    @field_validator("claim")
    @classmethod
    def trim_claim(cls, value: str | None) -> str | None:
        value = value.strip() if value else value
        return value or None


class SearchCheckOut(BaseModel):
    available: bool
    result_count: int
    model: str | None
    answer: str | None
    message: str
    sources: list[SearchSourceOut]


class FileGenerateRequest(BaseModel):
    format: Literal["pdf", "xlsx", "csv", "docx", "txt", "md"]
    title: str = Field(default="AZIZ AI", max_length=160)
    content: str | list[dict[str, object]] = Field(min_length=1)

    @field_validator("content")
    @classmethod
    def bound_export_content(cls, value):
        if isinstance(value, str):
            if len(value) > 500_000:
                raise ValueError("Konten file maksimal 500.000 karakter.")
        elif len(value) > 10_000 or sum(len(str(row)) for row in value) > 500_000:
            raise ValueError("Konten tabel terlalu besar untuk diekspor.")
        return value


class AttachmentOut(BaseModel):
    id: UUID
    filename: str
    media_type: str
    summary: str
    extraction_notice: str | None = None
