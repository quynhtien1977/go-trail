import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";
import { canAccessRouteGroup } from "@/server/auth/route-policy";
import { getAuthSecret } from "@/server/auth/env";
import { getLoginPath } from "@/lib/auth-portal";
import { portalAccessDeniedDocument } from "@/lib/portal-access-denied";

// Preliminary JWT route gate only. Handlers/services must verify current DB access again.
export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/staff/login") return NextResponse.next();
  const token = await getToken({ req: request, secret: getAuthSecret(), secureCookie: process.env.NODE_ENV === "production" });
  if (!token?.sub || !token.role || !token.authenticated_at || Date.now() / 1000 - token.authenticated_at >= 8 * 60 * 60) {
    const login = new URL(getLoginPath(request.nextUrl.pathname), request.url);
    login.searchParams.set("callbackUrl", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(login);
  }
  if (!canAccessRouteGroup(token.role, request.nextUrl.pathname)) {
    return new NextResponse(portalAccessDeniedDocument, {
      status: 403,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
    });
  }
  return NextResponse.next();
}
export const config = { matcher: ["/account/:path*", "/leader/:path*", "/staff/:path*", "/admin/:path*"] };
