import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Origin": "*",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeMsisdn(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/\D/g, "");
  const msisdn = digits.startsWith("0")
    ? `254${digits.slice(1)}`
    : digits.startsWith("254")
    ? digits
    : "";
  return /^254[71]\d{8}$/.test(msisdn) ? msisdn : null;
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required function secret: ${name}`);
  return value;
}

function darajaTimestamp(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    month: "2-digit",
    second: "2-digit",
    timeZone: "Africa/Nairobi",
    year: "numeric",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}${values.month}${values.day}${values.hour}${values.minute}${values.second}`;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization");
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return jsonResponse({ error: "Sign in before starting checkout." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Supabase function environment is missing required platform credentials.");
    return jsonResponse({ error: "Payment service is not configured." }, 500);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return jsonResponse({ error: "Your session is invalid or has expired. Sign in again." }, 401);
  }

  let body: { application_id?: unknown; phone?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400);
  }
  if (
    typeof body.application_id !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(body.application_id)
  ) {
    return jsonResponse({ error: "A valid application_id is required." }, 400);
  }
  const msisdn = normalizeMsisdn(body.phone);
  if (!msisdn) {
    return jsonResponse({ error: "Enter a valid Kenyan mobile number starting 07 or 01." }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: application, error: applicationError } = await adminClient
    .from("applications")
    .select("id, reference, applicant_id, payment_status, payment_amount")
    .eq("id", body.application_id)
    .eq("applicant_id", authData.user.id)
    .maybeSingle();

  if (applicationError) {
    console.error("Could not load checkout application:", applicationError.message);
    return jsonResponse({ error: "Could not load this application for payment." }, 500);
  }
  if (!application) return jsonResponse({ error: "Application was not found for your account." }, 404);
  if (application.payment_status === "paid") {
    return jsonResponse({ error: "This application has already been paid." }, 409);
  }
  if (!["unpaid", "failed"].includes(application.payment_status)) {
    return jsonResponse({ error: "A payment request is already being processed." }, 409);
  }

  let consumerKey: string;
  let consumerSecret: string;
  let shortcode: string;
  let passkey: string;
  let callbackUrl: string;
  try {
    consumerKey = requiredEnv("DARAJA_CONSUMER_KEY");
    consumerSecret = requiredEnv("DARAJA_CONSUMER_SECRET");
    shortcode = requiredEnv("DARAJA_SHORTCODE");
    passkey = requiredEnv("DARAJA_PASSKEY");
    callbackUrl = requiredEnv("DARAJA_CALLBACK_URL");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Daraja configuration is missing.");
    return jsonResponse({ error: "Daraja payment service is not configured." }, 500);
  }
  if (shortcode !== "174379") {
    return jsonResponse({ error: "Daraja Sandbox requires shortcode 174379." }, 500);
  }

  let accessTokenResponse: Response;
  try {
    accessTokenResponse = await fetch(
      "https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials",
      {
        headers: {
          Authorization: `Basic ${btoa(`${consumerKey}:${consumerSecret}`)}`,
        },
      },
    );
  } catch (error) {
    console.error("Daraja OAuth request failed:", error);
    return jsonResponse({ error: "Could not connect to Daraja Sandbox." }, 502);
  }
  const tokenResult = await accessTokenResponse.json().catch(() => ({}));
  if (!accessTokenResponse.ok || typeof tokenResult.access_token !== "string") {
    console.error("Daraja OAuth returned an error:", tokenResult);
    return jsonResponse({ error: "Daraja Sandbox rejected the configured credentials." }, 502);
  }

  const timestamp = darajaTimestamp();
  const password = btoa(`${shortcode}${passkey}${timestamp}`);
  const { data: reservedApplication, error: reserveError } = await adminClient
    .from("applications")
    .update({
      checkout_request_id: null,
      merchant_request_id: null,
      mpesa_receipt: null,
      paid_at: null,
      payment_phone: `+${msisdn}`,
      payment_status: "pending",
    })
    .eq("id", application.id)
    .eq("applicant_id", authData.user.id)
    .in("payment_status", ["unpaid", "failed"])
    .select("id")
    .maybeSingle();

  if (reserveError) {
    console.error("Could not reserve application payment:", reserveError.message);
    return jsonResponse({ error: "Could not start payment for this application." }, 500);
  }
  if (!reservedApplication) {
    return jsonResponse({ error: "A payment request is already being processed." }, 409);
  }

  let darajaResponse: Response;
  try {
    darajaResponse = await fetch(
      "https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenResult.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          AccountReference: String(application.reference || application.id).slice(0, 12),
          Amount: application.payment_amount,
          BusinessShortCode: shortcode,
          CallBackURL: callbackUrl,
          PartyA: msisdn,
          PartyB: shortcode,
          Password: password,
          PhoneNumber: msisdn,
          TransactionDesc: "Application verification",
          TransactionType: "CustomerPayBillOnline",
          Timestamp: timestamp,
        }),
      },
    );
  } catch (error) {
    console.error("Daraja STK Push outcome is unknown:", error);
    return jsonResponse({
      error: "Daraja did not return a response. The payment remains pending; do not retry yet.",
      payment_status: "pending",
    }, 502);
  }

  const darajaResult = await darajaResponse.json().catch(() => ({}));
  if (!darajaResponse.ok || darajaResult.ResponseCode !== "0") {
    const { error: failError } = await adminClient
      .from("applications")
      .update({ payment_status: "failed" })
      .eq("id", application.id)
      .eq("payment_status", "pending")
      .is("checkout_request_id", null);
    if (failError) console.error("Could not mark rejected Daraja request failed:", failError.message);
    return jsonResponse({ error: "Daraja Sandbox did not accept the STK Push.", daraja: darajaResult }, 502);
  }

  const { error: saveError } = await adminClient
    .from("applications")
    .update({
      checkout_request_id: darajaResult.CheckoutRequestID,
      merchant_request_id: darajaResult.MerchantRequestID,
    })
    .eq("id", application.id)
    .eq("payment_status", "pending");
  if (saveError || !darajaResult.CheckoutRequestID || !darajaResult.MerchantRequestID) {
    console.error("Daraja accepted STK Push but request IDs could not be saved:", saveError?.message);
    return jsonResponse({
      error: "Daraja accepted the payment request, but its tracking IDs could not be saved. Contact support.",
      daraja: darajaResult,
    }, 500);
  }

  return jsonResponse(darajaResult);
});
