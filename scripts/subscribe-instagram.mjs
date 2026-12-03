import { config } from "dotenv";
import { pathToFileURL } from "node:url";
import { inspectInstagram } from "./check-instagram.mjs";

export async function subscribeInstagramMessages(env, appId, fetcher = fetch) {
  const before = await inspectInstagram(env, appId, fetcher);
  const passed = (name) => before.checks.some((check) => check.check === name && check.status === "pass");
  const required = ["token_valid", "token_app_matches", "messaging_permissions", "configured_account_assigned"];
  const appSubscription = before.checks.find((check) => check.check === "app_subscribed_to_account");
  const messageSubscription = before.checks.find((check) => check.check === "messages_subscribed");
  if (!required.every(passed) || !["pass", "fail"].includes(appSubscription?.status) ||
      (appSubscription.status === "pass" && !["pass", "fail"].includes(messageSubscription?.status))) {
    return { ...before, status: "blocked", subscription_action: "not_changed", reason: "Perbaiki hasil pemeriksaan token, izin, akun, atau pembacaan subscription terlebih dahulu." };
  }
  if (passed("app_subscribed_to_account") && passed("messages_subscribed")) {
    return { ...before, subscription_action: "already_enabled" };
  }

  const fields = [...new Set([...(messageSubscription?.subscribed_fields || []), "messages"])];
  const url = `https://graph.facebook.com/${before.api_version}/${env.INSTAGRAM_ACCOUNT_ID}/subscribed_apps`;
  try {
    const response = await fetcher(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.INSTAGRAM_ACCESS_TOKEN}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({ subscribed_fields: fields.join(",") }),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const payload = await response.json();
    if (!response.ok || payload.success !== true) {
      return {
        status: "needs_attention", subscription_action: "not_confirmed",
        http_status: response.status,
        error_code: Number.isFinite(payload.error?.code) ? payload.error.code : null,
        error_subcode: Number.isFinite(payload.error?.error_subcode) ? payload.error.error_subcode : null,
      };
    }
  } catch {
    return {
      status: "needs_attention", subscription_action: "not_confirmed",
      reason: "Koneksi atau pembacaan respons gagal. Jalankan meta:check untuk memeriksa status terbaru.",
    };
  }

  const after = await inspectInstagram(env, appId, fetcher);
  const verified = ["app_subscribed_to_account", "messages_subscribed"].every((name) =>
    after.checks.some((check) => check.check === name && check.status === "pass"));
  return { ...after, subscription_action: verified ? "enabled_and_verified" : "accepted_not_verified" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  config({ path: ".env.local", override: true, quiet: true });
  const result = await subscribeInstagramMessages(process.env, process.argv[2] || process.env.META_APP_ID);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.status === "pass" ? 0 : 1;
}
