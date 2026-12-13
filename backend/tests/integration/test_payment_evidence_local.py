"""Test the payment-evidence read with real FastAPI, Auth checks and PostgreSQL."""

import base64
import hashlib
import json
import os
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from independent_finance_fixtures import make_order, seed
from independent_finance_local import local_cluster
from sqlalchemy import create_engine, text
from test_auth import ORIGIN, claims, keyset, signed
from test_health import ASGIClient
from test_payment_reads_safe import PNG

from app.core.auth import JWTVerifier
from app.core.config import Settings
from app.db.session import Database
from app.main import create_app


@pytest.mark.skipif(
    os.environ.get("SAFERETURN_INDEPENDENT_FINANCE_REHEARSAL") != "1",
    reason="Requires disposable PostgreSQL on loopback",
)
def test_uploaded_receipt_is_bound_to_the_reviewed_payment():
    with local_cluster("0076_print_groups") as (url, _, _):
        database = Database(create_engine(url, hide_parameters=True))
        settings = Settings(
            _env_file=None,
            supabase_url=ORIGIN,
            supabase_storage_service_key="synthetic-storage-key",
            payment_reference_key="synthetic-bank-reference-key",
            profile_data_keys=json.dumps({"1": base64.b64encode(b"x" * 32).decode()}),
        )
        signing_key = ec.generate_private_key(ec.SECP256R1())
        verifier = JWTVerifier(
            settings,
            transport=httpx.MockTransport(
                lambda _: httpx.Response(200, json={"keys": [keyset(signing_key)]})
            ),
        )
        try:
            case = seed(SimpleNamespace(connect=database.engine.connect))
            _, finance_user, customer, finance_sid, _ = case
            customer_sid = uuid4()
            with database.engine.begin() as connection:
                connection.execute(
                    text(
                        "INSERT INTO auth.sessions(id,user_id,aal,not_after) VALUES(:id,:user,'aal1',now()+interval '1 hour')"
                    ),
                    {"id": customer_sid, "user": customer},
                )
            order_id, _, _ = make_order(case, submit_payment=False)
            app = create_app(settings, verifier=verifier)
            app.state.database = database
            app.state.jwt_verifier = verifier
            client = ASGIClient(app)

            def headers(user, sid, aal):
                token = signed(
                    signing_key, claims(sub=str(user), session_id=str(sid), aal=aal)
                )
                return {
                    "Authorization": "Bearer " + token,
                    "Idempotency-Key": str(uuid4()),
                }

            buyer = headers(customer, customer_sid, "aal1")
            finance = headers(finance_user, finance_sid, "aal2")
            low_aal = headers(finance_user, finance_sid, "aal1")
            created = client.post(
                f"/api/v1/me/orders/{order_id}/payment-attempts",
                headers=buyer,
                json={
                    "sender_account": "SYNTHETIC1234",
                    "sender_holder_name": "Synthetic payer",
                },
            )
            assert created.status_code == 201, created.text
            attempt_id = created.json()["attempt_id"]
            files = {}
            storage_reads = []

            def private_storage(request):
                if "/bucket/" in request.url.path:
                    return httpx.Response(
                        200,
                        json={
                            "public": False,
                            "file_size_limit": 5_000_000,
                            "allowed_mime_types": ["image/png"],
                        },
                    )
                key = request.url.path.split("private-payment-evidence/", 1)[1]
                assert key.startswith(f"payment-evidence/{attempt_id}/")
                if request.method == "POST":
                    return httpx.Response(
                        200,
                        json={
                            "url": request.url.path.removeprefix("/storage/v1")
                            + "?token=fixture-signature",
                        },
                    )
                if request.method == "PUT":
                    assert request.url.params["token"] == "fixture-signature"
                    files[key] = request.content
                    return httpx.Response(200)
                assert request.url.path.startswith("/storage/v1/object/authenticated/")
                assert (
                    request.headers["authorization"] == "Bearer synthetic-storage-key"
                )
                storage_reads.append(key)
                return httpx.Response(
                    200, content=files[key], headers={"Content-Type": "image/png"}
                )

            storage_transport = httpx.MockTransport(private_storage)
            app.state.payment_storage_transport = storage_transport
            digest = hashlib.sha256(PNG).hexdigest()
            upload = f"/api/v1/me/payment-attempts/{attempt_id}"
            grant = client.post(
                upload + "/evidence-uploads",
                headers=buyer,
                json={
                    "filename": "synthetic.png",
                    "content_type": "image/png",
                    "bytes_size": len(PNG),
                    "sha256": digest,
                },
            )
            assert grant.status_code == 200, grant.text
            with httpx.Client(transport=storage_transport) as storage:
                assert (
                    storage.put(grant.json()["upload_url"], content=PNG).status_code
                    == 200
                )
            finalized = client.post(
                upload + "/evidence-finalize",
                headers=buyer | {"Idempotency-Key": str(uuid4())},
                json={
                    "upload_token": grant.json()["upload_token"],
                    "sha256": digest,
                },
            )
            assert finalized.status_code == 200, finalized.text
            assert finalized.json()["payment_state"] == "under_review"

            projection = client.get(
                f"/api/v1/admin/orders/{order_id}/payment-attempts?view=evidence&attempt_id={attempt_id}",
                headers=finance,
            )
            assert projection.status_code == 200, projection.text
            attempt = projection.json()["items"][0]
            assert "sender_account" not in attempt and "sender_holder" not in attempt
            assert (
                attempt["attempt_id"] == attempt_id
                and attempt["provider_key"] == "manual_bank"
            )
            (attachment,) = attempt["evidence"]
            assert set(attachment) == {"id", "content_type", "bytes_size", "created_at"}
            assert len(storage_reads) == 1
            endpoint = "/api/v1/admin/payment-evidence/" + attachment["id"]
            target = f"{endpoint}?order_id={order_id}&attempt_id={attempt_id}"
            assert client.get(target, headers=buyer).status_code == 403
            assert client.get(target, headers=low_aal).status_code == 403
            assert (
                client.get(
                    f"{endpoint}?order_id={order_id}&attempt_id={uuid4()}",
                    headers=finance,
                ).status_code
                == 404
            )
            assert (
                client.get(
                    f"{endpoint}?order_id={uuid4()}&attempt_id={attempt_id}",
                    headers=finance,
                ).status_code
                == 404
            )
            assert len(storage_reads) == 1

            evidence = client.get(target, headers=finance)
            assert evidence.status_code == 200, evidence.text
            assert evidence.content == PNG
            assert evidence.headers["cache-control"] == "no-store"
            assert evidence.headers["x-payment-attempt-id"] == attempt_id
            assert evidence.headers["x-payment-order-id"] == str(order_id)
            assert "attachment" in evidence.headers["content-disposition"]
            files[storage_reads[0]] = PNG[:-1] + b"X"
            assert client.get(target, headers=finance).status_code == 422
            with database.engine.connect() as connection:
                assert (
                    connection.execute(
                        text(
                            "SELECT count(*) FROM public.audit_events WHERE action='payment.evidence.read'"
                        )
                    ).scalar_one()
                    == 1
                )
                assert (
                    connection.execute(
                        text("SELECT count(*) FROM public.payment_reviews")
                    ).scalar_one()
                    == 0
                )
        finally:
            verifier.close()
            database.close()
