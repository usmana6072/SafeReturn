"""Real cryptographic JWT verification with controlled public-key transport."""

import json
import time
import uuid

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from app.core.auth import JWTVerifier
from app.core.config import Settings

ORIGIN = "https://project.test"


def keyset(private, kid="one", algorithm="ES256"):
    jwk = json.loads(
        jwt.algorithms.get_default_algorithms()[algorithm].to_jwk(private.public_key())
    )
    return {**jwk, "kid": kid, "alg": algorithm, "use": "sig", "key_ops": ["verify"]}


def claims(**overrides):
    return {
        "iss": ORIGIN + "/auth/v1",
        "aud": "authenticated",
        "sub": str(uuid.uuid4()),
        "session_id": str(uuid.uuid4()),
        "role": "authenticated",
        "aal": "aal1",
        "is_anonymous": False,
        "iat": int(time.time()) - 1,
        "exp": int(time.time()) + 300,
        **overrides,
    }


def signed(private, payload=None, *, kid="one", algorithm="ES256", headers=None):
    return jwt.encode(
        payload or claims(),
        private,
        algorithm=algorithm,
        headers={"kid": kid, **(headers or {})},
    )


@pytest.fixture
def verifier():
    private = ec.generate_private_key(ec.SECP256R1())
    calls = []
    state = {"keys": [keyset(private)], "now": 100.0, "status": 200}

    def transport(request):
        calls.append(request)
        assert str(request.url) == ORIGIN + "/auth/v1/.well-known/jwks.json"
        assert "authorization" not in request.headers
        return httpx.Response(state["status"], json={"keys": state["keys"]})

    provider = JWTVerifier(
        Settings(supabase_url=ORIGIN),
        transport=httpx.MockTransport(transport),
        clock=lambda: state["now"],
    )
    try:
        yield provider, private, state, calls
    finally:
        provider.close()
