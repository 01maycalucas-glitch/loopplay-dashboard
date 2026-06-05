import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = express();
app.use(express.json());

const API_URL   = "https://api.painel.best";
const USERNAME  = process.env.THEBEST_USERNAME || "";
const PASSWORD  = process.env.THEBEST_PASSWORD || "";

// ── Meta Ads API ─────────────────────────────────────────────────────────────
const META_API_VERSION    = process.env.META_API_VERSION    || "v19.0";
const META_AD_ACCOUNT_ID  = process.env.META_AD_ACCOUNT_ID  || "";
// Token gerado em business.facebook.com/settings/system-users (System User Token)
// Permissões: ads_read, ads_management, business_management
const META_SYSTEM_TOKEN   = process.env.META_SYSTEM_TOKEN   || "";
const META_GRAPH_URL      = `https://graph.facebook.com/${META_API_VERSION}`;

async function fetchMeta(path, params = {}) {
  const url = new URL(`${META_GRAPH_URL}${path}`);
  url.searchParams.set('access_token', META_SYSTEM_TOKEN);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url.toString());
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Meta API ${res.status}: ${errText}`);
  }
  return res.json();
}

// ── Token cache com auto-refresh ─────────────────────────────────────────────
let cachedToken   = null;
let tokenExpireAt = 0; // Unix timestamp em ms

async function getToken() {
  if (cachedToken && Date.now() < tokenExpireAt - 60_000) return cachedToken;
  console.log("[AUTH] Renovando token JWT...");
  const res = await fetch(`${API_URL}/auth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: USERNAME, password: PASSWORD })
  });
  if (!res.ok) throw new Error(`Falha ao autenticar: ${res.status}`);
  const data = await res.json();
  cachedToken   = data.access;
  tokenExpireAt = Date.now() + 5.5 * 60 * 60 * 1000; // 5h30 (token dura 6h)
  console.log("[AUTH] Token renovado com sucesso.");
  return cachedToken;
}

const fetchBest = async (endpoint) => {
  const token = await getToken();
  const res = await fetch(`${API_URL}${endpoint}`, {
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json"
    }
  });
  if (!res.ok) throw new Error(`REST API status: ${res.status}`);
  return res.json();
};

const fetchOldApi = async (action, extra = {}) => {
  if (!process.env.THEBEST_API_KEY) {
    throw new Error('THEBEST_API_KEY não está configurado para fallback antigo');
  }
  const body = new URLSearchParams({ key: process.env.THEBEST_API_KEY, action, ...extra });
  const res = await fetch('https://painel.best/api.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) throw new Error(`Old API status: ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Old API decode failed: ${err.message}`);
  }
};

app.post('/api/thebest', async (req, res) => {
  const { action, ...params } = req.body || {};
  console.log(`[API] action=${action || 'undefined'}`, JSON.stringify(params));

  try {
    // ── info: usa REST API ──────────────────────────────────────────────────────
    if (action === 'info') {
      const [userRes, salesInfo, trialsInfo] = await Promise.all([
        fetchBest('/user/').catch(() => ({})),
        fetchBest('/lines/?page=1&page_size=100&is_trial=false').catch(() => ({ last_page: 0, count: 0 })),
        fetchBest('/lines/?page=1&page_size=100&is_trial=true').catch(() => ({ last_page: 0, count: 0 })),
      ]);

      let resellers = [];
      try {
        const resellersRes = await fetchBest('/resellers/?page=1&page_size=100');
        if (resellersRes?.results?.length) {
          resellers = resellersRes.results.map((r) => ({
            id: r.id,
            username: r.username,
            credits: r.credits ?? 0,
            active_lines_count: r.active_lines_count ?? 0,
          }));
        }
      } catch (err) {
        if (process.env.THEBEST_API_KEY) {
          try {
            const oldRes = await fetchOldApi('resellers');
            const oldList = Array.isArray(oldRes) ? oldRes : oldRes?.data || [];
            if (Array.isArray(oldList)) {
              resellers = oldList.map((r) => ({
                id: r.id ?? null,
                username: r.username || r.name || '',
                credits: r.credits ?? 0,
                active_lines_count: r.active_lines_count ?? 0,
              }));
            }
          } catch {
            // fallback: keep resellers empty
          }
        }
      }

      const credits  = userRes?.credits  ?? 0;
      const username = userRes?.username ?? null;
      const totalSalesPages  = salesInfo.last_page  || 0;
      const totalTrialsPages = trialsInfo.last_page || 0;
      console.log(`[API] info → username=${username} credits=${credits} salesPages=${totalSalesPages} trialsPages=${totalTrialsPages} resellers=${resellers.length}`);
      return res.json({
        master: { id: userRes?.id || null, username, credits, active_lines_count: userRes?.active_lines_count || 0, trial_lines_count: userRes?.trial_lines_count || 0, expired_lines_count: userRes?.expired_lines_count || 0, lines_count: userRes?.lines_count || 0 },
        resellers,
        total_trials_all_time: trialsInfo.count || 0, total_trials_pages: totalTrialsPages,
        total_sales_all_time:  salesInfo.count  || 0, total_sales_pages:  totalSalesPages,
      });
    }

    // ── fetch_sales ────────────────────────────────────────────────────────────
    if (action === 'fetch_sales') {
      const pageFrom = params.page_from || 1;
      const pageTo   = Math.min(params.page_to || pageFrom + 39, pageFrom + 39);
      const promises = [];
      for (let p = pageFrom; p <= pageTo; p++) {
        promises.push(fetchBest(`/lines/?page=${p}&page_size=100&is_trial=false`).catch(() => ({ results: [] })));
      }
      const responses = await Promise.all(promises);
      const lines = [];
      for (const r of responses) {
        for (const l of (r.results || [])) {
          lines.push({ id: l.id, uid: l.user_id, uu: l.user_username, s: l.status, c: l.created_at, w: l.updated_at, e: l.exp_date, p: l.phone || '', u: l.username, src: l.notes || '', pw: l.password || '', em: l.email || '' });
        }
      }
      return res.json({ page_from: pageFrom, page_to: pageTo, lines, count: lines.length });
    }

    // ── fetch_trials ───────────────────────────────────────────────────────────
    if (action === 'fetch_trials') {
      const pageFrom = params.page_from || 1;
      const pageTo   = Math.min(params.page_to || pageFrom + 39, pageFrom + 39);
      const promises = [];
      for (let p = pageFrom; p <= pageTo; p++) {
        promises.push(fetchBest(`/lines/?page=${p}&page_size=100&is_trial=true`).catch(() => ({ results: [] })));
      }
      const responses = await Promise.all(promises);
      const lines = [];
      for (const r of responses) {
        for (const l of (r.results || [])) {
          lines.push({ id: l.id, uid: l.user_id, uu: l.user_username, s: l.status, c: l.created_at, w: l.updated_at, e: l.exp_date, p: l.phone || '', u: l.username, src: l.notes || '', pw: l.password || '', em: l.email || '' });
        }
      }
      return res.json({ page_from: pageFrom, page_to: pageTo, lines, count: lines.length });
    }

    // ── fetch_conversion_logs ──────────────────────────────────────────────────
    if (action === 'fetch_conversion_logs') {
      const page = params.page || 1;
      const r = await fetchBest(`/user/logs/?action=trial-conversion&page=${page}&page_size=100`).catch(() => ({ results: [], last_page: 1 }));
      return res.json({ page, last_page: r.last_page || 1, results: r.results || [] });
    }

    // ── fetch_extend_logs ──────────────────────────────────────────────────────
    if (action === 'fetch_extend_logs') {
      const page = params.page || 1;
      const r = await fetchBest(`/user/logs/?action=extend&page=${page}&page_size=100`).catch(() => ({ results: [], last_page: 1 }));
      return res.json({ page, last_page: r.last_page || 1, results: r.results || [] });
    }

    // ── count_renewals ─────────────────────────────────────────────────────────
    if (action === 'count_renewals') {
      const planDays  = params.plan_days || 29;
      const firstPage = await fetchBest('/lines/?page=1&page_size=100&is_trial=false');
      const totalPages = firstPage.last_page || 1;
      const allLines  = [...(firstPage.results || [])];
      const BATCH = 10;
      for (let from = 2; from <= totalPages; from += BATCH) {
        const to = Math.min(from + BATCH - 1, totalPages);
        const batch = [];
        for (let p = from; p <= to; p++) batch.push(fetchBest(`/lines/?page=${p}&page_size=100&is_trial=false`).catch(() => ({ results: [] })));
        for (const r of await Promise.all(batch)) if (r.results?.length) allLines.push(...r.results);
      }
      let totalRenewals = 0;
      const renewalsByOwner = {};
      const uniquePhones   = new Set();
      for (const l of allLines) {
        if (!l.exp_date || !l.created_at) continue;
        const phone = l.phone || l.username;
        if (phone) uniquePhones.add(phone);
        const numRen = Math.max(0, Math.floor((l.exp_date - l.created_at) / (planDays * 86400)) - 1);
        if (numRen > 0) {
          totalRenewals += numRen;
          const owner = l.user_username || 'unknown';
          renewalsByOwner[owner] = (renewalsByOwner[owner] || 0) + numRen;
        }
      }
      return res.json({
        plan_days: planDays, total_renewals: totalRenewals,
        total_sales: allLines.length, unique_clients: uniquePhones.size,
        renewals_by_owner: Object.entries(renewalsByOwner).sort((a, b) => b[1] - a[1]).map(([owner, count]) => ({ owner, count })),
      });
    }

    // ── logs ───────────────────────────────────────────────────────────────────
    if (action === 'logs') {
      const page     = params.page || 1;
      const pageSize = params.page_size || 100;
      const [logsRes, overviewRes] = await Promise.all([
        fetchBest(`/user/logs/?page=${page}&page_size=${pageSize}`).catch(e => ({ error: e.message })),
        fetchBest('/apps/overview/').catch(e => ({ error: e.message })),
      ]);
      return res.json({ logs: logsRes, overview: overviewRes });
    }

    // ── rank_report ────────────────────────────────────────────────────────────
    if (action === 'rank_report') {
      const dateStr  = params.date || new Date().toISOString().split('T')[0];
      const dayStart = Math.floor(new Date(dateStr + 'T00:00:00-03:00').getTime() / 1000);
      const dayEnd   = dayStart + 86400 - 1;

      const salesByOwner = {};
      let salesPage = 1, salesDone = false;
      while (!salesDone) {
        const logRes = await fetchBest(`/user/logs/?action=trial-conversion&page=${salesPage}&page_size=100`).catch(() => ({ results: [], last_page: 1 }));
        const rows = logRes.results || [];
        if (!rows.length) { salesDone = true; break; }
        let foundOlder = false;
        for (const log of rows) {
          const ts = log.created_at || log.date || 0;
          if (ts < dayStart) foundOlder = true;
          if (ts >= dayStart && ts <= dayEnd) { const o = log.user_username || 'Unknown'; salesByOwner[o] = (salesByOwner[o] || 0) + 1; }
        }
        if (foundOlder || salesPage >= (logRes.last_page || 1)) salesDone = true;
        salesPage++;
      }

      const testsByOwner = {};
      const trialsInfo   = await fetchBest('/lines/?page=1&page_size=100&is_trial=true').catch(() => ({ last_page: 1, results: [] }));
      const trialPages   = trialsInfo.last_page || 1;
      const BATCH = 20;
      for (let from = 1; from <= trialPages; from += BATCH) {
        const to = Math.min(from + BATCH - 1, trialPages);
        const batch = [];
        for (let p = from; p <= to; p++) batch.push(fetchBest(`/lines/?page=${p}&page_size=100&is_trial=true`).catch(() => ({ results: [] })));
        for (const r of await Promise.all(batch)) {
          for (const l of (r.results || [])) {
            if (l.created_at >= dayStart && l.created_at <= dayEnd) { const o = l.user_username || 'Unknown'; testsByOwner[o] = (testsByOwner[o] || 0) + 1; }
          }
        }
      }

      const renewsByOwner = {};
      const salesInfo  = await fetchBest('/lines/?page=1&page_size=100&is_trial=false').catch(() => ({ last_page: 1, results: [] }));
      const salesPages = salesInfo.last_page || 1;
      for (let from = 1; from <= salesPages; from += BATCH) {
        const to = Math.min(from + BATCH - 1, salesPages);
        const batch = [];
        for (let p = from; p <= to; p++) batch.push(fetchBest(`/lines/?page=${p}&page_size=100&is_trial=false`).catch(() => ({ results: [] })));
        for (const r of await Promise.all(batch)) {
          for (const l of (r.results || [])) {
            const upd = l.updated_at, cre = l.created_at;
            if (upd >= dayStart && upd <= dayEnd && cre && (upd - cre) > 2 * 86400) { const o = l.user_username || 'Unknown'; renewsByOwner[o] = (renewsByOwner[o] || 0) + 1; }
          }
        }
      }

      const allOwners = new Set([...Object.keys(salesByOwner), ...Object.keys(testsByOwner), ...Object.keys(renewsByOwner)]);
      const rankRows  = Array.from(allOwners).map(owner => {
        const tests = testsByOwner[owner] || 0, sales = salesByOwner[owner] || 0, renew = renewsByOwner[owner] || 0;
        return { owner, tests, sales, renewals: renew, conversion: tests > 0 ? Math.round((sales / tests) * 1000) / 10 : 0 };
      }).sort((a, b) => b.sales - a.sales);
      const totals = rankRows.reduce((acc, r) => ({ tests: acc.tests + r.tests, sales: acc.sales + r.sales, renewals: acc.renewals + r.renewals }), { tests: 0, sales: 0, renewals: 0 });
      return res.json({ date: dateStr, rows: rankRows, totals });
    }

    console.warn(`[API] Ação desconhecida: ${action}`);
    return res.status(400).json({ error: `Ação desconhecida: ${action}` });

  } catch (err) {
    console.error(`[API] ERRO action=${action}:`, err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// META ADS API
// ═══════════════════════════════════════════════════════════════════════════

app.post('/api/meta-ads', async (req, res) => {
  const { action, ...params } = req.body || {};
  console.log(`[META] action=${action || 'undefined'}`, JSON.stringify(params));

  if (!META_SYSTEM_TOKEN) {
    return res.status(500).json({ error: 'META_SYSTEM_TOKEN não configurado no .env' });
  }

  try {
    // ── account_info: dados da conta de anúncios ─────────────────────────────
    if (action === 'account_info') {
      const data = await fetchMeta(`/act_${META_AD_ACCOUNT_ID}`, {
        fields: 'name,account_status,amount_spent,balance,currency,timezone_name'
      });
      return res.json(data);
    }

    // ── campaigns: lista campanhas ─────────────────────────────────────────
    if (action === 'campaigns') {
      const data = await fetchMeta(`/act_${META_AD_ACCOUNT_ID}/campaigns`, {
        fields: 'id,name,status,objective,daily_budget,lifetime_budget,created_time,updated_time',
        limit: 50,
      });
      return res.json(data);
    }

    // ── insights: métricas agregadas por dia ─────────────────────────────────
    if (action === 'insights') {
      const datePreset = params.date_preset || 'last_7d';
      const breakdown = params.breakdown || 'date'; // date | campaign | ad

      let endpoint = `/act_${META_AD_ACCOUNT_ID}/insights`;
      const queryParams = {
        fields: 'spend,impressions,reach,frequency,cpm,cpc,ctr,clicks,actions,action_values,cost_per_action_type',
        date_preset: datePreset,
        time_increment: '1', // por dia
        limit: 100,
      };

      if (breakdown === 'campaign') {
        queryParams.level = 'campaign';
        delete queryParams.time_increment;
      } else if (breakdown === 'ad') {
        queryParams.level = 'ad';
        delete queryParams.time_increment;
      }

      const data = await fetchMeta(endpoint, queryParams);
      return res.json(data);
    }

    // ── insights_range: métricas por período personalizado ──────────────────
    if (action === 'insights_range') {
      const since = params.since; // YYYY-MM-DD
      const until = params.until; // YYYY-MM-DD
      if (!since || !until) {
        return res.status(400).json({ error: 'since e until são obrigatórios' });
      }
      const data = await fetchMeta(`/act_${META_AD_ACCOUNT_ID}/insights`, {
        fields: 'spend,impressions,reach,frequency,cpm,cpc,ctr,clicks,actions,action_values,cost_per_action_type',
        time_range: JSON.stringify({ since, until }),
        time_increment: '1',
        limit: 100,
      });
      return res.json(data);
    }

    // ── insights_by_campaign: métricas por campanha + insights de cada uma ──
    if (action === 'insights_by_campaign') {
      const datePreset = params.date_preset || 'last_7d';
      const data = await fetchMeta(`/act_${META_AD_ACCOUNT_ID}/insights`, {
        fields: 'campaign_id,campaign_name,spend,impressions,reach,frequency,cpm,cpc,ctr,clicks,actions,cost_per_action_type',
        date_preset: datePreset,
        level: 'campaign',
        limit: 50,
      });
      return res.json(data);
    }

    console.warn(`[META] Ação desconhecida: ${action}`);
    return res.status(400).json({ error: `Ação Meta desconhecida: ${action}` });

  } catch (err) {
    console.error(`[META] ERRO action=${action}:`, err.message);
    return res.status(500).json({ error: err.message });
  }
});

app.listen(3001, () => console.log(`[API] Servidor rodando na porta 3001 (usuário: ${USERNAME || 'NÃO configurado'})`));
