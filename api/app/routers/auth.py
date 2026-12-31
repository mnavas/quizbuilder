import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
import jwt
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    ALGORITHM,
    create_access_token,
    create_refresh_token,
    get_current_user,
    hash_password,
    verify_password,
)
from app.config import settings
from app.db import get_db
from app.models.core import User

router = APIRouter()

# Wrong passwords per (email, address). After FREE_TRIES each new one must wait, a bit
# longer every time, so nobody can sit guessing the instructor's password. In memory:
# one process serves the app, and a restart forgiving everybody is fine.
FREE_TRIES, MAX_WAIT = 6, 300
_failures: dict[tuple[str, str], tuple[int, float]] = {}


def _caller(request: Request) -> str:
    # The web container passes the visitor's address on; the API itself is only
    # reachable from this computer.
    seen = request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
    return seen or (request.client.host if request.client else "")


def _must_wait(key: tuple[str, str]) -> int:
    count, last = _failures.get(key, (0, 0.0))
    if count < FREE_TRIES:
        return 0
    return max(0, round(last + min(MAX_WAIT, 15 * 2 ** (count - FREE_TRIES)) - time.monotonic()))


def _failed(key: tuple[str, str]) -> None:
    now = time.monotonic()
    if len(_failures) > 5000:
        for k in [k for k, (_, last) in _failures.items() if now - last > MAX_WAIT]:
            del _failures[k]
    count, last = _failures.get(key, (0, now))
    _failures[key] = (1 if now - last > 2 * MAX_WAIT else count + 1, now)


class LoginRequest(BaseModel):
    email: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    force_password_reset: bool = False


class RefreshRequest(BaseModel):
    refresh_token: str


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


class UserResponse(BaseModel):
    id: str
    email: str
    role: str
    tenant_id: str
    force_password_reset: bool


@router.post("/login", response_model=TokenResponse)
async def login(body: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)):
    email = body.email.strip().lower()
    key = (email, _caller(request))
    if wait := _must_wait(key):
        raise HTTPException(
            status_code=429, detail=f"Too many wrong passwords. Try again in {wait} seconds.",
            headers={"Retry-After": str(wait)},
        )
    result = await db.execute(select(User).where(func.lower(User.email) == email, User.is_active))
    user = result.scalars().first()
    if not user or not verify_password(body.password, user.password_hash):
        _failed(key)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    _failures.pop(key, None)
    user.last_login = datetime.now(timezone.utc)
    await db.commit()

    return TokenResponse(
        access_token=create_access_token(user.id, user.tenant_id, user.role),
        refresh_token=create_refresh_token(user.id),
        force_password_reset=user.force_password_reset,
    )


@router.post("/refresh", response_model=TokenResponse)
async def refresh(body: RefreshRequest, db: AsyncSession = Depends(get_db)):
    try:
        payload = jwt.decode(body.refresh_token, settings.secret_key, algorithms=[ALGORITHM])
        if payload.get("type") != "refresh":
            raise jwt.InvalidTokenError
        user_id = payload.get("sub")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    result = await db.execute(select(User).where(User.id == user_id, User.is_active))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    return TokenResponse(
        access_token=create_access_token(user.id, user.tenant_id, user.role),
        refresh_token=create_refresh_token(user.id),
        force_password_reset=user.force_password_reset,
    )


@router.get("/me", response_model=UserResponse)
async def me(user: User = Depends(get_current_user)):
    return UserResponse(
        id=user.id,
        email=user.email,
        role=user.role,
        tenant_id=user.tenant_id,
        force_password_reset=user.force_password_reset,
    )


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    body: ChangePasswordRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")
    if len(body.new_password) < 8:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 8 characters")

    user.password_hash = hash_password(body.new_password)
    user.force_password_reset = False
    await db.commit()
