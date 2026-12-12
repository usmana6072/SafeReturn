import { createAuthClient } from "./lib/auth/client";
import { NextRequest, NextResponse } from "next/server";
import { authConfig } from "./lib/auth/config";

// Forwards the requested path to server components as `x-sr-path` (CP.01.03): the customer layout
// uses it only as a login `returnTo`, after validating it with safeReturnPath. It is never used
// for authorization. On matched routes a client-supplied value is overwritten; elsewhere the layout
// may see a client value, which can at most send that same user to a same-origin page after login.
function next(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set("x-sr-path", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

export async function proxy(request: NextRequest) {
  let response = next(request);
  response.headers.set("Cache-Control", "private, no-store");
  try {
    const config = authConfig();
    const client = createAuthClient(config, {
        getAll: () => request.cookies.getAll(),
        setAll: (items) => {
          items.forEach(({ name, value }) => request.cookies.set(name, value));
          response = next(request);
          response.headers.set("Cache-Control", "private, no-store");
          items.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
    });
    await client.auth.getUser();
  } catch { /* Pages/actions render a safe unavailable state; never authorize here. */ }
  return response;
}

export const config = { matcher: ["/inbox/:path*", "/orders/:path*", "/independent-qr/:path*", "/settings", "/payments/:path*", "/shipments/:path*", "/checkout/:path*", "/portal/:path*", "/admin/:path*", "/dashboard/:path*", "/my-qr/:path*", "/kits/:path*", "/activate", "/account/:path*", "/login", "/signup", "/auth/continue", "/auth/sign-in", "/auth/sign-up", "/auth/reset-password", "/reset-password"] };
