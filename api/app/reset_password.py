"""`./quizbuilder password`: a new password for someone locked out, from the server itself.

Reads the email and the new password from standard input, so neither ends up in the
process list or the shell history.
"""
import asyncio
import sys

from sqlalchemy import func, select

from app.auth import hash_password
from app.db import AsyncSessionLocal
from app.models.core import User


async def main() -> int:
    email, password = sys.stdin.readline().strip(), sys.stdin.readline().rstrip("\n")
    if len(password) < 8:
        print("The password needs at least 8 characters.")
        return 1
    async with AsyncSessionLocal() as db:
        user = (await db.execute(select(User).where(func.lower(User.email) == email.lower()))).scalars().first()
        if not user:
            admins = (await db.execute(select(User.email).where(User.role == "admin"))).scalars().all()
            print(f"There is no account with the email {email}. Administrators here: {', '.join(admins)}")
            return 1
        user.password_hash, user.is_active, user.force_password_reset = hash_password(password), True, False
        await db.commit()
    print("Password changed.")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
