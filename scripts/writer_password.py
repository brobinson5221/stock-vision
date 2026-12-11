# ruff: noqa: INP001 -- Standalone setup helper for the private storage writer.
"""Make a password for the storage writer and the SQL that sets it.

The SQL holds only a SCRAM verifier, so running it in the Supabase SQL editor
never puts the password itself in the database's statement logs.
"""

import base64
import hashlib
import hmac
import secrets

ITERATIONS = 4096


def scram_verifier(password, salt=None, iterations=ITERATIONS):
    """Return the SCRAM-SHA-256 verifier PostgreSQL stores for this password."""
    salt = salt if salt is not None else secrets.token_bytes(16)
    salted = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
    client_key = hmac.digest(salted, b"Client Key", "sha256")
    stored_key = hashlib.sha256(client_key).digest()
    server_key = hmac.digest(salted, b"Server Key", "sha256")

    def encode(value):
        return base64.b64encode(value).decode()

    return f"SCRAM-SHA-256${iterations}:{encode(salt)}${encode(stored_key)}:{encode(server_key)}"


def main():
    # URL-safe, so it goes into the DSN without escaping.
    password = secrets.token_urlsafe(32)
    print("Run this in the Supabase SQL editor:\n")
    print(
        f"alter role stock_vision_writer login password '{scram_verifier(password)}';\n",
    )
    print("Put this password only in the Hostless DSN setting, then clear the terminal:\n")
    print(password)


if __name__ == "__main__":
    main()
