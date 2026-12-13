# SafeReturn consolidated print groups

Revision `0076_print_groups` adds a disabled-by-default intake switch, generation groups, ordered membership and two artifact slots per group. Per-order print revisions remain the binding point for QA and shipment history. They reference group membership and have no legacy file or legacy render job. Existing durable jobs gain independent group render and cleanup kinds. A partial unique index reserves each order until an explicitly authorized recovery releases it.

The migration preserves legacy records, queues and payment and allocation procedures. Deploy the migration with intake disabled, then the API, workers and admin frontend. Enable intake after isolated provider and workflow acceptance. Disabling intake resumes legacy handoff for unreserved orders. Existing group work and cleanup still require the group-capable backend and worker. The migration is forward-only to preserve historical membership, QA and deletion evidence.

## Workflow and payment integration

Previously, settlement and allocation emitted `allocation.ready`. The print worker consumed that event, enqueued a legacy order job and uploaded its individual PDF to private Supabase Storage.

With consolidated intake enabled, settlement continues recording verification and allocating QR identities, including replay and shortage recovery. The database handoff stops creating new automatic individual print jobs. Print Jobs reports verified orders awaiting production and blockers for other verified orders. Existing accepted legacy queue entries retain their processing and downloads.

Generate PDFs takes one eligibility snapshot and sorts by payment verification time, then order UUID. Orders verified after that snapshot enter a future operation. If a selected order changes eligibility before its row is locked, staff receive a conflict and can refresh. The preview is informational. The receipt gives the accepted counts.

One transaction reserves the eligible membership, stores the frozen manifest, creates both artifact slots and enqueues the job. A global advisory lock coordinates intake with concurrent requests and cutover. A partial unique index prevents an order from entering two reserved groups. Same-key replay returns the original receipt, including an empty result. Worker leases are renewed during rendering and provider I/O. Completion and error writes check the lease. PDF rendering and Cloudinary operations run outside transactions holding production rows.

```mermaid
flowchart LR
  subgraph Former workflow
    A[Payment verified] --> B[QR allocation]
    B --> C[Automatic order job]
    C --> D[One Supabase PDF per order]
  end
  subgraph Consolidated workflow
    E[Payment verified] --> F[QR allocation]
    F --> G[Awaiting generation]
    G --> H[Operations confirms Generate PDFs]
    H --> I[Durable group job]
    I --> J[Two private Cloudinary PDFs]
    J --> K[Per-order QA and shipment]
    K --> L[Cleanup after all deliveries]
    J --> M[Authorized manual cleanup]
    L --> N[PostgreSQL group history]
    M --> N
  end
```

## Documents, physical QA and fulfillment

- Both PDFs use the same ordered manifest, A4 pages and 10 mm production margins. The sticker PDF centers order headings, uses small left-aligned historical product headings and places each product's sizes and copies together. The existing vector artwork, purchased template, logo, QR encoding and physical dimensions are reused. Each placement is counted before publication.
- The delivery PDF uses the immutable checkout record for recipient, phone, address, city, province and postal code where available. It includes a sticker count to support packing. The encrypted group payload and shipping fingerprint bind the document to that historical snapshot. Customer profile address changes leave this record intact. A changed purchase snapshot blocks the affected production binding. An authorized correction for a placed order remains an order-reconciliation decision.
- Per-order production revisions preserve the existing QA and shipment entry points. QA binds the shared sticker checksum, the specific order's frozen manifest and its measured copies and observations. Each order passes scanning, artwork, quiet-zone, dimensions, bilingual readability and packing checks independently. An incorrect physical impression can be reprinted from the verified shared artifact and reinspected. A defect in the shared PDF requires reconciliation before corrective production for any printed, inspected or dispatched orders.

## Database inventory

| Object | Columns and constraints |
| --- | --- |
| `print_group_intake` | `singleton` Boolean PK and `enabled` Boolean default false. |
| `print_groups` | `id` UUID PK, unique `reference`, `requested_by` Auth FK, `created_at`, positive `revision`, checked `status`, positive `order_count` and `logical_count`, `copy_count` at least logical count, nonnegative `attempts`, `failure_code`, `ready_at`, `deletion_source`, `deletion_reason`, `deletion_requested_by` Auth FK, `deletion_requested_at`, `deleted_at`. Checks bind manual deletion to actor and reason and require a deleted timestamp for deleted groups. Indexes cover recent and ready groups. |
| `print_group_orders` | PK `(group_id,order_id)`, FKs to groups and orders, unique `job_id` with composite FK to the same order and group revision on `print_jobs`, unique `(group_id,sequence)`, `order_number`, `logical_count`, `copy_count`, `manifest_sha256`, `shipping_sha256`, `payload_ciphertext`, `payload_key_version`, `released_at`. An immutable-membership trigger permits post-deletion payload purging and explicit recovery release. An order index supports lookups and the partial unique `print_group_orders_reserved` index covers rows where `released_at IS NULL`. |
| `print_group_artifacts` | `id` UUID PK, `group_id` FK, unique `(group_id,kind)` with sticker and delivery kinds, unique `public_id`, unique provider `asset_id`, checked `resource_type='raw'` and `delivery_type='authenticated'`, `provider_version`, `sha256_hex`, capped `size_bytes`, `uploaded_at`, `deleted_at`. An uploaded row requires provider identity and checksum metadata. |
| `print_jobs` | Nullable `print_group_id` FK and unique `(id,order_id,print_group_id)` bind per-order QA and shipment revisions. Legacy lists show standalone legacy records. |
| `durable_jobs` | Nullable `print_group_id` FK and aggregate binding check. The two added job kinds are `print.group.render` and `print.group.cleanup`. A partial queue index covers group jobs that are pending, retrying or leased. |

The deferred completeness trigger checks the membership totals, contiguous sequence and two artifact slots. A ready or deleted group requires both corresponding provider outcomes. RLS and database grants limit group tables to the API and worker roles. Existing print eligibility, activation, QA and retention functions use scoped group bindings. Operations dashboard counts remain per-order. The single-QR API also reports intake and blocked-order counts. Financial reporting continues using verified settlements.

## Administration API

FastAPI uses `/api/v1/admin/print-groups`. Browser calls use `/admin/print-jobs/group-api`. Both layers require a verified Operations staff session with AAL2. The BFF checks `printing.manage`, and delivery PDF downloads require `fulfillment.manage`. Delete and regenerate require Security Admin or Superadmin in addition to Operations, with `storage.holds` checked by the BFF. FastAPI checks genuine authentication within 300 seconds for both destructive operations. The relay admits browser mutations from the configured site Origin and forwards bearer requests without a browser Origin header. Responses use private no-store transport.

| Method and relative path | Contract |
| --- | --- |
| GET `/pending-orders` | `offset` and `limit` 1–60. Returns intake state, eligible and blocked totals, copy count and bounded order rows with verification, allocation and blocker data. |
| GET `/` | `history`, optional `order_id`, `offset` and `limit` 1–40. Returns active or archived group records, group counts, deletion authority and `has_more`. |
| GET `/{group_id}` | Returns status, revision, timestamps, counts, sequence, order QA and shipment states, both filenames, checksums, sizes and deletion outcomes. Deletion actor and reason require the destructive role intersection. |
| POST `/generate` | `{"confirmed":true}` plus `Idempotency-Key`. HTTP 202 contains status, group ID/reference, order/copy counts and blocked count. Empty results have null group/reference and zero order/copy counts. |
| POST `/{group_id}/retry` | `{"confirmed":true,"revision":N}` plus key. HTTP 202 queues the failed group with the same manifest. |
| POST `/{group_id}/delete` | `{"confirmed":true,"revision":N,"reason":"..."}` plus key. Trimmed reason must have 4–500 characters. HTTP 202 reports durable cleanup state. Accepted deletions are idempotent. |
| POST `/{group_id}/regenerate` | `{"confirmed":true,"revision":N,"unprinted_confirmed":true}` plus key. HTTP 202 returns a newly accepted group or a genuine empty result. |
| POST `/{group_id}/download/{kind}` | `stickers` or `delivery`. HTTP 200 returns verified PDF bytes as an attachment. Provider IDs and signatures stay server-side. |

Physical QA uses the existing GET and POST `/api/v1/admin/print-jobs/{job_id}/physical-qa` through the existing admin workflow BFF. Group details link each order to its shipment workspace.

## Private storage and deletion

The worker uploads authenticated raw PDFs to `safereturn/private/print-groups/{uuid}/1/` with the existing Cloudinary credentials, `overwrite=false` and `backup=false`. It records upload intent, recovers unknown outcomes at the same deterministic identity, and verifies the bytes against SHA-256 by asset ID. The API verifies the downloaded bytes and rechecks group state before returning them. [Cloudinary media access control](https://cloudinary.com/documentation/control_access_to_media) · [Cloudinary Upload API](https://cloudinary.com/documentation/image_upload_api_reference)

The durable worker checks authoritative delivery states for the fixed membership. Automatic cleanup becomes due only when every order is delivered and applicable holds have cleared. Cancelled, returned and exception states do not count as delivered. Reconciliation also covers delivery and hold release while the worker is offline.

The manual-delete menu is available for ready and terminal failed groups, subject to holds and active packing. Its confirmation shows both filenames, delivery progress, the undelivered-order warning and a required reason. Active generation must finish before deletion. Both cleanup sources use the same durable job, resolve the immutable asset IDs on the backend and report per-file outcomes. Confirmed or already absent artifacts are skipped on retry. The group stays visible during partial failure. [Cloudinary Admin API](https://cloudinary.com/documentation/admin_api)

Deleted groups stay available in history with membership, checksums, QA, timestamps and deletion evidence. Both verified deletions are required before the worker purges the encrypted group payload. Orders, payments, QR allocations, shipments and financial history are retained. Explicit recovery can release eligible, undelivered members of manually deleted groups with no recorded inspection or shipment. The administrator confirms they were never printed. Recovery uses the original QR allocations and creates new QA bindings. Printed, inspected, dispatched, delivered and exceptional orders require separate operational reconciliation if correction is necessary.

## Rollout and capacity

1. Apply `0076_print_groups` through Alembic with separate production authorization. On `main`, verify `0074_payment_instructions` is the installed predecessor. Revision `0076_print_groups` adds the product snapshot reader on `main`. The Codex branch reaches the same feature through `0075_payment_instructions`, where the reader is already installed. Intake starts disabled.
2. Redeploy FastAPI and all print workers, including the embedded worker and any standalone process. Redeploy the admin frontend to Vercel. Existing printing, worker database, and profile-encryption configuration still applies.
3. Verify signed upload, unsigned access denial, authenticated download, checksum recovery and deletion in an approved non-production Cloudinary environment. Check PDF delivery settings, backup policy and the raw file limit. No new environment variables or independent Cloudinary credentials are required.
4. Enable intake after acceptance with an authorized database transaction.

```sql
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('print-group-intake',0));
UPDATE public.print_group_intake SET enabled=true WHERE singleton;
COMMIT;
```

To roll back intake, take the same lock and set `enabled=false`. Keep the group-aware API and worker until reserved groups finish QA, fulfillment and retention. Preserve the migration and audit history.

A group can contain up to 500 orders and 5,000 physical copies, with a file limit of 10,000,000 bytes per PDF. Excess capacity fails visibly, with no partial outputs published. The worker uses temporary files and vector form reuse. Upload verification streams bytes in chunks, and the API holds at most one bounded PDF per authorized download. The deployed worker, Cloudinary account and proxy still require an isolated capacity check at an approved load.

The existing admin shell, visual system and original sticker assets were preserved. Public homepage and customer, storefront and checkout runtime files modified is zero. This integration uses the existing localized administration action and shipment workspace on `main`.

## Synthetic evidence

The local browser evidence uses the actual admin components with synthetic API responses. The sample PDFs use synthetic products and QR destinations and the repository artwork. These generated files are stored in the verification workspace.

- [Sticker PDF](../tmp/print-group-evidence/synthetic-stickers.pdf) and [delivery PDF](../tmp/print-group-evidence/synthetic-delivery.pdf)
- [Awaiting generation](../tmp/print-group-evidence/01-awaiting-generation.png), [confirmation](../tmp/print-group-evidence/02-confirm-generation.png) and [rendering](../tmp/print-group-evidence/03-rendering.png)
- [Ready record and artifact actions](../tmp/print-group-evidence/04-ready-group-actions.png) and [group details with downloads and delivery progress](../tmp/print-group-evidence/05-details-and-delivery-progress.png)
- [Manual deletion confirmation](../tmp/print-group-evidence/06-manual-deletion-warning.png), [pending deletion](../tmp/print-group-evidence/07-deletion-pending.png), [partial deletion](../tmp/print-group-evidence/08-partial-deletion.png) and [deleted group history](../tmp/print-group-evidence/09-deleted-history.png)
- [Failed group and mobile recovery menu](../tmp/print-group-evidence/10-failed-recovery-mobile.png)

| Synthetic orders | Copies | Render time | Sticker pages / bytes | Delivery pages / bytes |
| --- | ---: | ---: | ---: | ---: |
| 1 | 15 | 0.521 s | 2 / 36,686 | 1 / 16,129 |
| 3 | 45 | 1.620 s | 4 / 78,523 | 1 / 16,374 |
| 50 | 750 | 14.278 s | 63 / 1,073,660 | 10 / 27,898 |

The measurements cover local document rendering with 25, 35 and 50 mm sizes, two products per order and no real delivery data. The mocked Cloudinary transport verifies signed request shape, timeout reconciliation, immutable asset ID and byte checksum validation. Live upload speed, provider policies and production physical print acceptance remain unverified.

## Verification and release limits

- The disposable PostgreSQL 17 workflow test passed against the actual Alembic chain and API/worker roles. It exercised rollout gating, verified and blocked allocation, concurrent intake, same-key replay, two artifacts after a partial upload, individual QA, dispatch eligibility, retention after the first delivery, an order hold after the final delivery, partial cleanup and retry, recent authentication for manual deletion, archived history and explicitly authorized regeneration with the same QR identities. Auth identities and the provider store were synthetic.
- Five document, request-validation and Cloudinary transport checks passed. The PDF checks verified document order, one product heading per product/order, 25/35/50 mm geometry, copy totals and centered headings. The scope-specific backend regression passed 146 tests covering print storage, render, worker, console, allocation, typed fulfillment, QA and retention.
- The production frontend build and TypeScript passed. Two BFF tests passed for destructive authorization, input and Origin checks, private delivery download and response projection. Three administration browser tests passed for group display, confirmation, keyboard menu, downloads, deletion states and mobile recovery.
- The legacy Print Jobs browser suite passed 19 checks, typed QA and packing passed three, and customer portal, independent QR and checkout passed 36. One legacy mobile check and one saved-address check initially ran while the build directory was being regenerated. Both passed their isolated reruns after the build.
- The initial broad backend collection required exclusions for a missing Task 62a test dependency and a denied test scratch directory. The direct broad run returned 2,054 passed, 80 failed, 58 errors and one skipped. It included special harness tests requiring their own runner and print regressions corrected and rerun in the focused suite above. The full repository suite remains unverified.
- The implementation was verified on `codex/implemented-workflows-through-57i` at base `b5e4a53`. Verification used local fixtures and a disposable database. Production databases, deployments and Cloudinary assets were untouched.

## Changed files

- Database and durable data access · `backend/alembic/versions/0076_print_groups.py`, `0076_print_groups.sql`, `backend/app/db/print_groups.py`.
- Backend endpoints and compatibility · `backend/app/api/v1/print_groups.py`, `printing.py`, `print_queries.py`, `fulfillment.py`, `single_qr_dashboard.py`, `backend/app/main.py`.
- Rendering, provider and workers · `backend/app/core/print_group_render.py`, `print_render.py`, `backend/app/integrations/print_group_storage.py`, `backend/app/workers/print_groups.py`, `print_service.py`, `printing.py`.
- Admin browser and BFF · `frontend/app/admin/print-jobs/page.tsx`, `group-api/route.ts`, `frontend/components/admin-print-groups.tsx`, `print-group-inspection.tsx`, `admin-print-jobs.module.css`, `admin-order-workflow.tsx`, `frontend/lib/admin-print-groups-contract.ts`.
- Tests · `backend/tests/test_print_groups.py`, `test_print_console.py`, `backend/tests/integration/test_print_groups_postgres.py`, `test_verified_qr_allocation_postgres.py`, `frontend/playwright.print-groups.config.ts`, `frontend/tests/print-groups.spec.ts`, `print-groups-relay.test.cjs`, `qa-browser-bundle.cjs`.
