const TABLES = {
  laxmi_day_night: "laxmi_day_night",
  neo_bazar: "neo_bazar"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

async function supabaseRequest(env, path, options = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Server configuration missing: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  const url = env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/" + path;
  const response = await fetch(url, {
    ...options,
    headers: {
      "apikey": env.SUPABASE_SERVICE_ROLE_KEY,
      "Authorization": `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...(options.headers || {})
    }
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Supabase HTTP ${response.status}: ${body}`);
  return body ? JSON.parse(body) : null;
}

function validRow(row) {
  return row && /^\d{4}-\d{2}-\d{2}$/.test(row.record_date || "") &&
    typeof row.open_panel === "string" && typeof row.jodi === "string" &&
    typeof row.close_panel === "string" && row.open_panel.trim() &&
    row.jodi.trim() && row.close_panel.trim();
}

async function saveOne(env, table, row) {
  const payload = {
    record_date: row.record_date,
    open_panel: row.open_panel.trim(),
    jodi: row.jodi.trim(),
    close_panel: row.close_panel.trim()
  };

  if (table === "neo_bazar") {
    await supabaseRequest(env, `${table}?on_conflict=record_date`, {
      method: "POST",
      headers: { "Prefer": "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(payload)
    });
    return;
  }

  const existing = await supabaseRequest(env,
    `${table}?record_date=eq.${encodeURIComponent(payload.record_date)}&select=id&limit=1`,
    { method: "GET" }
  );
  if (existing && existing.length) {
    await supabaseRequest(env, `${table}?id=eq.${existing[0].id}`, {
      method: "PATCH",
      headers: { "Prefer": "return=minimal" },
      body: JSON.stringify({
        open_panel: payload.open_panel,
        jodi: payload.jodi,
        close_panel: payload.close_panel
      })
    });
  } else {
    await supabaseRequest(env, table, {
      method: "POST",
      headers: { "Prefer": "return=minimal" },
      body: JSON.stringify(payload)
    });
  }
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  try {
    if (request.method === "GET") {
      const market = url.searchParams.get("market") || "";
      const table = TABLES[market];
      if (!table) return json({ error: "Invalid market" }, 400);
      const records = await supabaseRequest(env,
        `${table}?select=record_date,open_panel,jodi,close_panel&order=record_date.desc&limit=1000`,
        { method: "GET" }
      );
      return json({ records });
    }

    if (request.method === "POST") {
      const body = await request.json();
      const table = TABLES[body.market];
      if (!table) return json({ error: "Invalid market" }, 400);
      if (!validRow(body)) return json({ error: "Date, Open Panel, Jodi and Close Panel are required. Date must be YYYY-MM-DD." }, 400);
      await saveOne(env, table, body);
      return json({ ok: true });
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (error) {
    return json({ error: error.message || "Server error" }, 500);
  }
}
