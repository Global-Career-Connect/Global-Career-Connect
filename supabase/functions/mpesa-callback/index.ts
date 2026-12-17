import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function isAuthorizedCallback(request: Request, configuredCallbackUrl: string): boolean {
  try {
    const configured = new URL(configuredCallbackUrl);
    const incoming = new URL(request.url);
    const configuredToken = configured.searchParams.get("token");
    return Boolean(configuredToken)
      && configured.origin === incoming.origin
      && configured.pathname === incoming.pathname
      && configuredToken === incoming.searchParams.get("token");
  } catch {
    return false;
  }
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const callbackUrl = Deno.env.get("DARAJA_CALLBACK_URL");
  if (!callbackUrl || !isAuthorizedCallback(request, callbackUrl)) {
    return jsonResponse({ error: "Unauthorized callback." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("Supabase callback environment is missing platform credentials.");
    return jsonResponse({ error: "Callback service is not configured." }, 500);
  }

  let payload: {
    Body?: {
      stkCallback?: {
        CheckoutRequestID?: unknown;
        ResultCode?: unknown;
        CallbackMetadata?: { Item?: Array<{ Name?: unknown; Value?: unknown }> };
      };
    };
  };
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Callback body must be valid JSON." }, 400);
  }

  const callback = payload?.Body?.stkCallback;
  if (typeof callback?.CheckoutRequestID !== "string" || typeof callback.ResultCode !== "number") {
    return jsonResponse({ error: "Callback is missing its checkout result." }, 400);
  }
  const receipt = callback.CallbackMetadata?.Item?.find(
    (item) => item.Name === "MpesaReceiptNumber",
  )?.Value;
  if (callback.ResultCode === 0 && typeof receipt !== "string") {
    return jsonResponse({ error: "Successful callback is missing its M-PESA receipt." }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const paid = callback.ResultCode === 0;
  const { data: updatedApplication, error: updateError } = await adminClient
    .from("applications")
    .update({
      mpesa_receipt: paid ? receipt : null,
      paid_at: paid ? new Date().toISOString() : null,
      payment_status: paid ? "paid" : "failed",
    })
    .eq("checkout_request_id", callback.CheckoutRequestID)
    .eq("payment_status", "pending")
    .select("id")
    .maybeSingle();

  if (updateError) {
    console.error("Could not update application from Daraja callback:", updateError.message);
    return jsonResponse({ error: "Could not record payment callback." }, 500);
  }
  if (!updatedApplication) {
    const { data: existingApplication, error: lookupError } = await adminClient
      .from("applications")
      .select("id")
      .eq("checkout_request_id", callback.CheckoutRequestID)
      .maybeSingle();
    if (lookupError) {
      console.error("Could not verify duplicate Daraja callback:", lookupError.message);
      return jsonResponse({ error: "Could not verify payment callback." }, 500);
    }
    if (!existingApplication) return jsonResponse({ error: "Unknown checkout request." }, 404);
  }

  return jsonResponse({ received: true });
});
