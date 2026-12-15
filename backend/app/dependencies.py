from datetime import UTC, datetime

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import AccountStatus, Role, User, UserSession
from app.security import token_digest


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Autentikasi diperlukan.")
    session = db.scalar(select(UserSession).where(
        UserSession.token_hash == token_digest(token),
        UserSession.revoked_at.is_(None),
        UserSession.expires_at > datetime.now(UTC),
    ))
    user = db.get(User, session.user_id) if session else None
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sesi tidak valid atau telah berakhir.")
    return user


def require_owner(user: User = Depends(get_current_user)) -> User:
    if user.role != Role.OWNER or user.account_status != AccountStatus.ACTIVE:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Akses Owner diperlukan.")
    return user
