import { config } from "dotenv";
import { pathToFileURL } from "node:url";

// Read-only diagnostics. Reports never include tokens, secrets, or raw API errors.
export async function inspectInstagram(env, appId, fetcher = fetch) {
  const checks = [];
  const version = env.META_API_VERSION || "v27.0";
  const accountId = env.INSTAGRAM_ACCOUNT_ID || "";
  const token = env.INSTAGRAM_ACCESS_TOKEN || "";
  let subscriptionDetails;
  const add = (check, status, details = {}) => checks.push({ check, status, ...details });
  const report = () => ({
    status: checks.some(({ status }) => ["fail", "error", "unknown"].includes(status)) ? "needs_attention" : "pass",
    api_version: /^v\d+\.\d+$/.test(version) ? version : "invalid",
    checks,
    ...(subscriptionDetails ? { account_subscription_details: subscriptionDetails } : {}),
    manual_checks: ["Allow access to messages pada akun Instagram penerima", "Status Publish dan role akun tester pada app Meta"],
  });

  if (!token || !/^\d+$/.test(accountId) || !/^\d+$/.test(appId || "") || !/^v\d+\.\d+$/.test(version)) {
    add("configuration", "fail", {
      token_filled: Boolean(token),
      account_id_numeric: /^\d+$/.test(accountId),
      app_id_numeric: /^\d+$/.test(appId || ""),
      version_valid: /^v\d+\.\d+$/.test(version),
      usage: "npm run meta:check -- META_APP_ID",
    });
    return report();
  }

  async function get(check, path, bearer, params = {}) {
    const url = new URL(`https://graph.facebook.com/${version}/${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    try {
      const response = await fetcher(url, {
        method: "GET",
        headers: { Authorization: `Bearer ${bearer}`, Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      });
      const payload = await response.json();
      if (!response.ok || payload.error) {
        add(check, "error", {
          http_status: response.status,
          error_code: Number.isFinite(payload.error?.code) ? payload.error.code : null,
          error_subcode: Number.isFinite(payload.error?.error_subcode) ? payload.error.error_subcode : null,
        });
        return null;
      }
      return payload;
    } catch {
      add(check, "error", { reason: "Koneksi ke Meta atau pembacaan respons gagal." });
      return null;
    }
  }

  if (env.META_APP_SECRET) {
    const debug = await get("token_metadata", "debug_token", `${appId}|${env.META_APP_SECRET}`, { input_token: token });
    if (debug?.data) {
      const valid = debug.data.is_valid === true;
      add("token_valid", valid ? "pass" : "fail");
      add("token_app_matches", String(debug.data.app_id) === appId ? "pass" : "fail");
      const required = ["instagram_basic", "instagram_manage_messages"];
      const granted = Array.isArray(debug.data.scopes) ? debug.data.scopes : [];
      const missing = required.filter((scope) => !granted.includes(scope));
      add("messaging_permissions", missing.length ? "fail" : "pass", { missing_permissions: missing });
      if (!valid) return report();
    } else if (debug) {
      add("token_metadata", "unknown", { reason: "Respons Meta tidak memuat metadata token." });
    }
  } else {
    add("token_metadata", "skipped", { reason: "META_APP_SECRET belum diisi." });
  }

  const assigned = await get("assigned_accounts", "me/assigned_instagram_accounts", token, { fields: "id,username" });
  if (assigned) {
    if (Array.isArray(assigned.data)) {
      const matching = assigned.data.some((account) => String(account.id) === accountId);
      add("configured_account_assigned", matching ? "pass" : "fail");
    } else {
      add("assigned_accounts", "unknown", { reason: "Respons Meta tidak memuat daftar akun." });
    }
  }

  const subscriptions = await get("account_subscription", `${accountId}/subscribed_apps`, token);
  if (subscriptions) {
    if (Array.isArray(subscriptions.data)) {
      const safeId = (value) => typeof value === "string" && /^\d+$/.test(value) ? value : null;
      const safeFields = (value) => Array.isArray(value) && value.every((field) => typeof field === "string" && /^[a-z][a-z_]{0,63}$/.test(field)) ? value : null;
      const safeName = (value) => {
        if (typeof value !== "string") return null;
        let name = value;
        for (const secret of [token, env.META_APP_SECRET].filter(Boolean)) name = name.split(secret).join("[redacted]");
        return name.slice(0, 120);
      };
      const entries = subscriptions.data.map((entry) => ({
        id: safeId(entry?.id),
        app_id: safeId(entry?.app_id),
        name: safeName(entry?.name),
        subscribed_fields: safeFields(entry?.subscribed_fields),
      }));
      const hasMore = Boolean(subscriptions.paging?.next);
      subscriptionDetails = { entry_count: entries.length, has_more: hasMore, entries };
      const app = entries.find((entry) => (entry.app_id || entry.id) === appId);
      add("app_subscribed_to_account", app ? "pass" : entries.length || hasMore ? "unknown" : "fail",
        !app && (entries.length || hasMore) ? { reason: "App ID belum cocok dengan respons yang diterima; identitas subscription belum terkonfirmasi." } : {});
      if (app) {
        const fields = app.subscribed_fields;
        const known = fields !== null;
        add("messages_subscribed", known ? fields.includes("messages") ? "pass" : "fail" : "unknown",
          known ? { subscribed_fields: fields } : {});
      }
    } else {
      add("account_subscription", "unknown", { reason: "Respons Meta tidak memuat daftar subscription." });
    }
  }
  return report();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  config({ path: ".env.local", override: true, quiet: true });
  const result = await inspectInstagram(process.env, process.argv[2] || process.env.META_APP_ID);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.status === "pass" ? 0 : 1;
}
