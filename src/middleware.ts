import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options?: Record<string, unknown> }[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options as Record<string, string>)
          );
        },
      },
    }
  );

  let user = null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data?.user ?? null;
  } catch {
    // Auth check failed — treat as unauthenticated
    user = null;
  }

  const isAuthPage = request.nextUrl.pathname.startsWith("/login") ||
    request.nextUrl.pathname.startsWith("/register") ||
    request.nextUrl.pathname.startsWith("/forgot-password") ||
    request.nextUrl.pathname.startsWith("/reset-password") ||
    request.nextUrl.pathname.startsWith("/auth/callback");

  // Cron endpoints authenticate via x-cron-secret header — never redirect
  const isCronRoute = request.nextUrl.pathname.startsWith("/api/cron/");

  // Same for admin-tool endpoints that opt into CRON_SECRET auth
  // (currently: MaStR-Backfill kann per SSH getriggert werden). Header
  // wird im Route-Handler nochmal gegen process.env.CRON_SECRET geprüft.
  const hasCronSecretHeader = !!request.headers.get("x-cron-secret");
  const isCronSecretedAdminTool =
    hasCronSecretHeader &&
    request.nextUrl.pathname.startsWith("/api/admin/tools/mastr-backfill");

  // Solarwerkstatt (GreenScout-Dorf) authentifiziert sich mit x-werkstatt-key;
  // der Route-Handler prüft den Schlüssel gegen die gespeicherten Hashes.
  const isWerkstattRoute =
    !!request.headers.get("x-werkstatt-key") &&
    request.nextUrl.pathname.startsWith("/api/werkstatt/");

  // Protect dashboard and admin routes
  if (
    !user &&
    !isAuthPage &&
    !isCronRoute &&
    !isCronSecretedAdminTool &&
    !isWerkstattRoute &&
    request.nextUrl.pathname !== "/"
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Protect admin routes — only admins allowed.
  // DB-backed: read role from user_settings via service-role client.
  // user_metadata.role is NOT trusted (user-writable via auth.updateUser).
  if (user && request.nextUrl.pathname.startsWith("/admin")) {
    const adminClient = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data: profile } = await adminClient
      .from("user_settings")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();
    if (profile?.role !== "admin") {
      const url = request.nextUrl.clone();
      url.pathname = "/dashboard";
      return NextResponse.redirect(url);
    }
  }

  // Redirect logged-in users from auth pages to dashboard
  if (
    user &&
    (request.nextUrl.pathname === "/login" ||
      request.nextUrl.pathname === "/register" ||
      request.nextUrl.pathname === "/")
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
