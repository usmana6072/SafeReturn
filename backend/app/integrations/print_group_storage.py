"""Authenticated raw PDF storage. Signed provider credentials stay on the backend."""

import hashlib
import re
import time
from urllib.parse import quote

import httpx

from app.core.print_group_render import MAX_BYTES
from app.core.print_render import PrintUnavailable

PREFIX = "safereturn/private/print-groups/"
ASSET_ID = re.compile(r"[a-fA-F0-9]{32}")


class GroupStore:
    def __init__(self, settings, transport=None):
        cloud = settings.cloudinary_cloud_name or ""
        if not re.fullmatch(r"[A-Za-z0-9_-]+", cloud) or not (
            settings.cloudinary_api_key and settings.cloudinary_api_secret
        ):
            raise PrintUnavailable("group_storage_not_configured")
        self.key = settings.cloudinary_api_key.get_secret_value()
        self.secret = settings.cloudinary_api_secret.get_secret_value()
        if not self.key or not self.secret:
            raise PrintUnavailable("group_storage_not_configured")
        self.origin = f"https://api.cloudinary.com/v1_1/{cloud}/"
        self.transport = transport

    def client(self):
        return httpx.Client(
            base_url=self.origin,
            timeout=15,
            follow_redirects=False,
            transport=self.transport,
        )

    def sign(self, fields):
        fields = dict(fields, timestamp=str(int(time.time())))
        value = "&".join(f"{key}={value}" for key, value in sorted(fields.items()))
        signature = hashlib.sha256((value + self.secret).encode()).hexdigest()
        return dict(fields, signature=signature, api_key=self.key)

    def metadata(self, public_id, value):
        if not isinstance(value, dict) or (
            value.get("public_id") != public_id
            or value.get("resource_type") != "raw"
            or value.get("type") != "authenticated"
            or not ASSET_ID.fullmatch(str(value.get("asset_id", "")))
            or type(value.get("version")) is not int
            or value["version"] <= 0
        ):
            raise PrintUnavailable("group_storage_identity_mismatch")
        return value["asset_id"], value["version"]

    def lookup(self, client, public_id):
        response = client.get(
            "resources/raw/authenticated/" + quote(public_id, safe=""),
            auth=(self.key, self.secret),
        )
        if response.status_code == 404:
            return None
        if response.status_code != 200:
            raise PrintUnavailable("group_storage_lookup_failed")
        return self.metadata(public_id, response.json())

    def upload(self, artifact, path):
        public_id = artifact["public_id"]
        try:
            with self.client() as client:
                identity = None
                try:
                    with path.open("rb") as file:
                        response = client.post(
                            "raw/upload",
                            data=self.sign(
                                {
                                    "public_id": public_id,
                                    "type": "authenticated",
                                    "overwrite": "false",
                                    "backup": "false",
                                }
                            ),
                            files={"file": (path.name, file, "application/pdf")},
                        )
                    if response.is_success:
                        identity = self.metadata(public_id, response.json())
                except httpx.TransportError:
                    # Cloudinary can commit the upload even if its response was lost.
                    pass
                identity = identity or self.lookup(client, public_id)
                if identity is None:
                    raise PrintUnavailable("group_storage_upload_failed")
                self.verify(client, identity[0], artifact, collect=False)
                return identity
        except (httpx.HTTPError, ValueError) as error:
            if isinstance(error, PrintUnavailable):
                raise
            raise PrintUnavailable("group_storage_upload_failed") from None

    def verify(self, client, asset_id, artifact, *, collect):
        if (
            not ASSET_ID.fullmatch(asset_id)
            or not 0 < artifact["size_bytes"] <= MAX_BYTES
        ):
            raise PrintUnavailable("group_storage_invalid_artifact")
        params = self.sign(
            {"asset_id": asset_id, "expires_at": str(int(time.time()) + 60)}
        )
        checksum = hashlib.sha256()
        size = 0
        prefix = bytearray()
        data = bytearray()
        with client.stream("GET", "asset/download", params=params) as response:
            if response.status_code != 200:
                raise PrintUnavailable("group_storage_download_failed")
            for block in response.iter_bytes(65536):
                size += len(block)
                if size > artifact["size_bytes"]:
                    raise PrintUnavailable("group_storage_integrity_failed")
                if len(prefix) < 5:
                    prefix.extend(block[: 5 - len(prefix)])
                checksum.update(block)
                if collect:
                    data.extend(block)
        if (
            prefix != b"%PDF-"
            or size != artifact["size_bytes"]
            or checksum.hexdigest() != artifact["sha256_hex"]
        ):
            raise PrintUnavailable("group_storage_integrity_failed")
        return bytes(data)

    def check(self, artifact):
        try:
            with self.client() as client:
                self.verify(client, artifact["asset_id"], artifact, collect=False)
        except httpx.HTTPError:
            raise PrintUnavailable("group_storage_download_failed") from None

    def download(self, artifact):
        try:
            with self.client() as client:
                return self.verify(client, artifact["asset_id"], artifact, collect=True)
        except httpx.HTTPError:
            raise PrintUnavailable("group_storage_download_failed") from None

    def delete(self, artifact):
        try:
            with self.client() as client:
                asset_id = artifact["asset_id"]
                if asset_id is None:
                    # Resolve an unacknowledged upload only at this reserved private key.
                    found = self.lookup(client, artifact["public_id"])
                    if found is None:
                        return
                    asset_id, _ = found
                if not ASSET_ID.fullmatch(asset_id):
                    raise PrintUnavailable("group_storage_invalid_artifact")
                response = client.post(
                    "raw/destroy",
                    data=self.sign(
                        {
                            "asset_id": asset_id,
                            "invalidate": "true",
                        }
                    ),
                )
                if not response.is_success or response.json().get("result") not in (
                    "ok",
                    "not found",
                ):
                    raise PrintUnavailable("group_storage_delete_failed")
        except (httpx.HTTPError, ValueError) as error:
            if isinstance(error, PrintUnavailable):
                raise
            raise PrintUnavailable("group_storage_delete_failed") from None


def group_store(request):
    return GroupStore(
        request.app.state.settings,
        getattr(request.app.state, "print_group_storage_transport", None),
    )
