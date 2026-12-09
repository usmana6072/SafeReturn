import { NextRequest, NextResponse } from "next/server";
import { authClient } from "../../../lib/auth/server";
import { authConfig } from "../../../lib/auth/config";
import { recoveryTicket } from "../../../lib/auth/recovery";
import { cookies } from "next/headers";
import { readTicket, ScanTicket, ActivationTicket } from "../../../lib/scan-ticket";

export async function GET(request: NextRequest) {
  const isRecovery = request.nextUrl.searchParams.getAll("flow").length === 1
    && request.nextUrl.searchParams.get("flow") === "recovery";
  let target = isRecovery ? "/reset-password?error=invalid" : "/login?confirmation=failed";
  try {
    const codes = request.nextUrl.searchParams.getAll("code");
    if (codes.length === 1 && /^[A-Za-z0-9_-]{1,1024}$/.test(codes[0])) {
      const client = await authClient();
      let recovery = false;
      const { data: { subscription } } = client.auth.onAuthStateChange((event) => {
        if (event === "PASSWORD_RECOVERY") recovery = true;
      });
      const { data, error } = await client.auth.exchangeCodeForSession(codes[0]);
      subscription.unsubscribe();
      if (!error && data.session) {
        const jar = await cookies();
        target = readTicket<ScanTicket>(jar.get("sr-scan")?.value, "scan") || readTicket<ActivationTicket>(jar.get("sr-activation")?.value, "activation") ? "/activate" : "/auth/continue";
        if (recovery) {
          (await cookies()).set("sr-recovery", recoveryTicket(data.session.access_token), {
            httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600,
          });
          target = "/reset-password";
        } else if (isRecovery) {
          await client.auth.signOut({ scope: "local" });
          target = "/reset-password?error=invalid";
        }
      }
    }
    return NextResponse.redirect(new URL(target, authConfig().origin), {
      headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  } catch {
    try {
      return NextResponse.redirect(new URL(target, authConfig().origin), {
        headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
      });
    } catch {
      return new NextResponse("Confirmation unavailable. Return to login and try again.", {
      status: 503, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
      });
    }
  }
}
