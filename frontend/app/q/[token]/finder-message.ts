"use server";

import { ownerApi } from "../../../lib/qr-server";
import { ApiError } from "../../../lib/api/transport";

export async function submitFinderMessage(
  token: string,
  _state: string,
  formData: FormData,
) {
  const email = String(formData.get("finder_email") ?? "").trim();
  const phone = String(formData.get("finder_phone") ?? "").trim().replace(/[\s()-]/g, "");
  if (!email && !phone) return JSON.stringify({ status: "invalid_contact" });
  const latitude = Number(String(formData.get("latitude") ?? "").trim());
  const longitude = Number(String(formData.get("longitude") ?? "").trim());
  const hasCoordinates = String(formData.get("latitude") ?? "").trim() !== ""
    && String(formData.get("longitude") ?? "").trim() !== ""
    && Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
  const rawAccuracy = String(formData.get("accuracy_m") ?? "").trim();
  const accuracy = rawAccuracy ? Number(rawAccuracy) : null;
  const capturedAt = formData.get("captured_at");
  const consent = formData.get("location_consent") === "on";
  if (consent && (!hasCoordinates || (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100000))
    || (capturedAt !== null && (typeof capturedAt !== "string" || !Number.isFinite(Date.parse(capturedAt)))))) {
    return JSON.stringify({ status: "invalid_location" });
  }
  const location =
    consent
      ? {
          latitude,
          longitude,
          accuracy_m: accuracy,
          ...(typeof capturedAt === "string" && Number.isFinite(Date.parse(capturedAt))
            ? { captured_at: new Date(capturedAt).toISOString() }
            : {}),
        }
      : null;
  try {
    // Persisting a message with encrypted coordinates does extra cryptographic and DB work.
    const receipt = await ownerApi(undefined, 25000)<{ status: string }>(`/public/qr/${token}/finder-messages`, "POST", {
      finder_name: String(formData.get("finder_name") ?? "").trim() || null,
      finder_email: email || null,
      finder_phone: phone || null,
      preferred_contact: formData.get("preferred_contact") || null,
      message: formData.get("message"),
      consent_version: "finder-public-v1",
      contact_consent_accepted: formData.get("contact_consent_accepted") === "on",
      location,
      location_consent: location !== null,
      turnstile_token: formData.get("cf-turnstile-response") || null,
    }, undefined, String(formData.get("idempotency_key") ?? ""));
    return JSON.stringify({ status: receipt.status === "accepted" ? "accepted" : "unavailable" });
  } catch (error) {
    const status = error instanceof ApiError ? (error.status === 422 ? "invalid_contact" : error.status === 429 ? "limited" : "unavailable") : "unavailable"; // "limited": too many attempts, said plainly instead of "could not be submitted"
    return JSON.stringify({ status });
  }
}
