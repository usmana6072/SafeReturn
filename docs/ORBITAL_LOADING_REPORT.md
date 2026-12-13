# SafeReturn orbital loading

## Main integration

The main integration preserves the homepage hero, motion, and streamed catalog introduced by the later homepage and portal redesigns. Main uses the section loader for the pending homepage catalog and retains the full-screen component for boundaries that have no usable content. The storefront and portal use their existing route skeletons with the shared indicator. Main also contains the consolidated Print Jobs prerequisite, which carries its own backend migration and release instructions. The verification, asset measurements, and screenshots below describe the original feature-branch implementation.

## Design and architecture

`SafeReturnLoader` in `frontend/components/safereturn-loader.tsx` is the shared presentation component. It accepts a variant, size, locale, contextual message, accessible label, brand and message visibility, and an optional scoped class. The inline SVG uses decorative QR finder shapes and the existing SafeReturn wordmark text.

| Design | Implementation |
| --- | --- |
| Full-screen canvas | Espresso `#2A1D18`, centered with `100dvh` and a `100vh` fallback |
| Orbit sizes | 98 px full-screen, 64 px page, 44 px section, 18 px inline |
| Graphic | Teal `#83B1A1` on espresso, `#337566` on light surfaces, and inherited foreground in controls. The arc has a 2-unit stroke and a fading tail. The inner ring is stationary and the outlined QR symbol is 38 units wide |
| Motion | 1.9 s clockwise linear rotation. The 2.4 s eased pulse reaches 0.90 scale and 0.72 opacity |
| Typography | SafeReturn in Inter with the existing fallbacks, 27 px at weight 600, warm white `#F8EFE5`. Full-screen English message at 11 px in `#B9A99B`. Urdu inherits the locale's typography and uses normal tracking and a 2.1 line height |
| Transitions | 180 ms entry fade. Section and inline graphics have a 140 ms appearance threshold. The ready homepage fades in over 240 ms. App Router fallbacks leave the DOM as soon as content resolves |

## Route coverage

| Area | Integration |
| --- | --- |
| Homepage `/` | Full-screen fallback for the initial catalog read. The ready page keeps its existing sections and interactions |
| `/shop`, `/shop/[sku]`, `/cart`, `/checkout`, `/payments/[orderId]` | Catalog section, inline product links, cart hydration, checkout submissions, saved addresses, and payment reads and submissions |
| Customer portal | Content fallback for dashboard, orders and order details, QR and kits, activation, inbox, shipments, and settings. The dashboard retains its metrics and panel skeletons. Account, shipping addresses and QR actions also have localized feedback |
| Authentication | Login, signup, their `/auth` aliases, recovery, reset password, verification emails, account edits, and staff MFA forms |
| `/admin/**` | Shared page-content boundary and scoped request feedback for overview and trends, orders, payment review and instructions, products with categories and variants, print jobs, shipments, templates and QA, user directory, finance sync and reconciliation, storage and retention, system health, staff security, audit, notifications, support, privacy, inventory, batches, and fulfillment |
| `/q/[token]` | Inline feedback for finder messages and contact verification. Initial Lost & Found and ICE information renders through the existing server response |

The shared loader replaces the admin title-and-panel placeholder, the customer's text-only route status, and generic pending messages in tables and forms. Initial authenticated portal content and internal transitions use the portal surface after authorization. The homepage is the full-screen use case. The root layout remains server-rendered. [Next.js loading boundaries](https://nextjs.org/docs/app/api-reference/file-conventions/loading)

## Request behavior and accessibility

Suspense and actual read, mutation, and navigation states control the indicators. Orders, payment queue, products, and consolidated print groups keep existing records visible during supported refreshes. A failed read resolves into the existing unavailable or permission state. Superseded print group reads are aborted and polls skip overlapping background reads. PDF jobs continue through the recorded queued, rendering, uploading, ready, and failed states independently of the submission indicator.

Status text uses polite announcements and busy states where applicable. Inline buttons retain their accessible names and established focus behavior. Reduced motion stops rotation, pulse, and entry animation while preserving the indicator and its label. A scoped CSS rule makes resolved homepage HTML readable without scripting. Shop, cart, checkout and account preserve complete HTML for document requests and stream their compact fallback on browser fetch navigation. [CSS scripting media feature](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/scripting) · [Fetch destination header](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Dest)

## Changed files

- **New shared components** `frontend/components/safereturn-loader.tsx`, `safereturn-loader.module.css`, `route-content-loading.tsx`, `catalog-cart.tsx`.
- **Routes** Under `frontend/app`, `page.tsx`, `home.css`, `shop/page.tsx`, `cart/page.tsx`, `checkout/page.tsx`, `account/page.tsx`, `(customer)/loading.tsx`, `(customer)/dashboard/loading.tsx`, `admin/loading.tsx`, `admin/security/mfa/form.tsx`, `auth/form.tsx`, `auth/email-form.tsx`.
- **Public and customer states** Under `frontend/components`, `catalog.tsx`, `checkout.tsx`, `item-checkout.tsx`, `customer-payment.tsx`, `customer-portal.css`, `customer-submit.tsx`, `dashboard-retry.tsx`, `finder-message.tsx`, `independent-qr.tsx`, `public-actions.tsx`, `qr-lifecycle.tsx`, `shipment-discovery.tsx`, `shipment-refresh.tsx`, `shipping-addresses.tsx`.
- **Admin states** Under `frontend/components`, `admin-add-product.tsx`, `admin-audit-logs.tsx`, `admin-finance-sync.tsx`, `admin-notifications.tsx`, `admin-order-workflow.tsx`, `admin-orders.tsx`, `admin-overview.tsx`, `admin-payments.tsx`, `admin-print-groups.tsx`, `admin-print-jobs.tsx`, `admin-privacy-requests.tsx`, `admin-product-controls.tsx`, `admin-products-list.tsx`, `admin-shipments.tsx`, `admin-staff-permissions.tsx`, `admin-storage-retention.tsx`, `admin-support-cases.tsx`, `admin-system-monitoring.tsx`, `admin-template-details.tsx`, `admin-template-qa.tsx`, `admin-templates-list.tsx`, `admin-ui.tsx`, `admin-users.tsx`, `admin-workspace.module.css`, `catalog-template-picker.tsx`, `inventory-console.tsx`, `orders-console.tsx`, `payment-instructions-admin.tsx`, `print-console.tsx`, `print-group-inspection.tsx`, `system-health.tsx`, `user-directory.tsx`.
- **Verification and report** `frontend/scripts/test-orbital-loader.cjs`, `docs/ORBITAL_LOADING_REPORT.md`.

## Verification and evidence

- `npm run typecheck` and `npm run build` passed on Next.js 16.4.5.
- The production browser suite exercised the homepage at 320, 360, 390, 768, 1024, 1440, and 1920 px in English and Urdu. It verified slow and fast requests, immediate content reveal, simultaneous dashboard reads, superseded navigation, sign-in, background refresh, error recovery, the product 404, login redirects, the ICE page, reduced motion, and the homepage and storefront with scripting disabled. It observed zero unexpected console or runtime errors.
- The existing customer portal suite passed all 18 cases. The admin foundation check passed guest and MFA gating, desktop and mobile navigation, LTR and RTL layout, and 12 module routes. All three print group tests passed, including failure recovery and retention states. Browser tests used synthetic records.
- The homepage, customer portal, and admin retained their existing layouts, images, and brand assets in the browser checks. The visible layout changes are the pending regions, with the dashboard's welcome skeleton replaced by the section loader. The active homepage uses CSS and React for its interactions and motion. GSAP and ScrollTrigger appear in repository guidance only.

| Scenario | Screenshots |
| --- | --- |
| Homepage | [Full-screen](../output/orbital-loader/01-home-fullscreen.png) · [Ready content](../output/orbital-loader/03-home-ready.png) |
| Mobile and accessibility | [Urdu at 390 px](../output/orbital-loader/02-home-urdu-mobile.png) · [Reduced motion](../output/orbital-loader/04-reduced-motion.png) |
| Public and customer | [Storefront section](../output/orbital-loader/05-storefront-section.png) · [Sign-in submission](../output/orbital-loader/06-auth-inline.png) · [Customer dashboard](../output/orbital-loader/07-customer-dashboard.png) · [Customer page content](../output/orbital-loader/08-customer-page-content.png) |
| Administration | [Page content](../output/orbital-loader/09-admin-page-content.png) · [Orders section](../output/orbital-loader/10-admin-table-section.png) · [Inline refresh](../output/orbital-loader/11-admin-inline-refresh.png) |
| PDF job | [Submission](../output/orbital-loader/12-pdf-generation-submitting.png) · [Ready job](../output/orbital-loader/13-pdf-generation-ready.png) |

## Performance

The shared loader measures 819 bytes of JavaScript and 1,020 bytes of CSS gzipped after standalone minification. It requires zero animation dependencies, image requests, or JavaScript animation timers.

Comparing each route's deduplicated JavaScript entries in the production client manifests against the original branch tip (`18fbc66`) gives these gzip changes. The homepage delta includes the Next Link client code for storefront and product navigation. Tailwind emitted a different utility set in the archived baseline build, so the CSS measurement above covers the scoped loader stylesheet.

| Route | JavaScript change |
| --- | ---: |
| `/` | +3,920 B |
| `/shop` | +844 B |
| `/login` | +792 B |
| `/dashboard` | +825 B |
| `/admin/orders` | +786 B |
| `/admin/print-jobs` | +928 B |

## Deployment

The release requires a frontend redeploy. It has zero new dependencies, backend deployments, or database migrations. The active worktree contains the public, customer, and administration surfaces. The secondary worktree and existing untracked files were preserved.
