import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type AdminRequest = {
  action?: string;
  page?: number;
  perPage?: number;
  userId?: string;
  banned?: boolean;
};

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return respond({ error: "Method not allowed." }, 405);
  }

  const authorization = request.headers.get("Authorization");
  const accessToken = authorization?.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length)
    : "";
  if (!accessToken) {
    return respond({ error: "Sign in is required." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Required Supabase function environment variables are missing.");
    return respond({ error: "The admin service is not configured." }, 500);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return respond({ error: "Your session is invalid or expired. Sign in again." }, 401);
  }

  const adminIds = (Deno.env.get("ADMIN_USER_IDS") || "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
  if (adminIds.length === 0) {
    console.error("ADMIN_USER_IDS is not configured.");
    return respond({ error: "Administrator access has not been configured." }, 500);
  }
  if (!adminIds.includes(authData.user.id.toLowerCase())) {
    return respond({ error: "You are not authorized to use the admin page." }, 403);
  }

  let body: AdminRequest;
  try {
    const parsedBody: unknown = await request.json();
    if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
      return respond({ error: "A valid JSON request body is required." }, 400);
    }
    body = parsedBody as AdminRequest;
  } catch {
    return respond({ error: "A valid JSON request body is required." }, 400);
  }

  if (body.action === "check") {
    return respond({ authorized: true });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (body.action === "list") {
    const page = body.page ?? 1;
    const perPage = body.perPage ?? 25;
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(perPage) || perPage < 1 || perPage > 50) {
      return respond({ error: "Invalid page settings." }, 400);
    }

    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) {
      console.error("Could not list Auth users:", error.message);
      return respond({ error: "Could not load users." }, 502);
    }

    const users = data.users.map((user) => ({
      id: user.id,
      email: user.email ?? null,
      phone: user.phone ?? null,
      createdAt: user.created_at,
      lastSignInAt: user.last_sign_in_at ?? null,
      bannedUntil: user.banned_until ?? null,
    }));

    return respond({ users, page, perPage, hasMore: users.length === perPage });
  }

  if (body.action === "set_ban") {
    if (!body.userId || typeof body.banned !== "boolean") {
      return respond({ error: "A user ID and access state are required." }, 400);
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.userId)) {
      return respond({ error: "The user ID is invalid." }, 400);
    }
    if (body.userId.toLowerCase() === authData.user.id.toLowerCase()) {
      return respond({ error: "You cannot suspend your own admin account." }, 400);
    }

    const { error } = await adminClient.auth.admin.updateUserById(body.userId, {
      ban_duration: body.banned ? "720h" : "none",
    });
    if (error) {
      console.error("Could not update Auth user:", error.message);
      return respond({ error: "Could not update this account." }, 502);
    }
    return respond({ updated: true });
  }

  return respond({ error: "Unknown admin action." }, 400);
});
