# ruff: noqa: INP001 -- Standalone setup helper for the private storage writer.
"""Make the SQL that sets the storage writer's password.

The password is typed at a hidden prompt and is never printed.

The SQL holds only a SCRAM verifier, so running it in the Supabase SQL editor
never puts the password itself in the database's statement logs.
"""

import base64
import getpass
import hashlib
import hmac
import re
import secrets
import sys
import warnings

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


def ask(prompt):
    # getpass only warns when it cannot hide the input; stop instead of echoing it.
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            return getpass.getpass(prompt)
        except EOFError, getpass.GetPassWarning:
            sys.exit("Run this in a terminal that can hide input. Nothing was printed.")


def main():
    password = ask("New writer password from your password manager: ")
    # URL-safe, so it goes into the DSN without escaping.
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,}", password):
        sys.exit("Use 32 or more letters, digits, '-' or '_'. Nothing was printed.")
    if ask("Same password again: ") != password:
        sys.exit("The two entries differ. Nothing was printed.")
    print("Run this in the Supabase SQL editor:\n")
    print(f"alter role stock_vision_writer login password '{scram_verifier(password)}';")


if __name__ == "__main__":
    main()
