/**
 * Cliente Meta Ads — chama o backend proxy /api/meta-ads
 *
 * IMPORTANTE: O token da API Meta NUNCA é exposto no frontend.
 * Tudo passa pelo server/index.js que mantém o token em variável de ambiente.
 */

const API_URL = '/api/meta-ads';
const TIMEOUT_MS = 30_000;

// ──────────────────────────────────────────────────────────────────────
// TYPES
// ──────────────────────────────────────────────────────────────────────

export interface MetaInsightAction {
  action_type: string; // ex: 'onsite_conversion.messaging_conversation_started_7d'
  value: string;
}

export interface MetaInsightCostPerAction {
  action_type: string;
  value: string;
}

export interface MetaInsightDaily {
  date_start: string;
  date_stop: string;
  spend: string;
  impressions: string;
  reach: string;
  frequency: string;
  cpm: string;
  cpc?: string;
  ctr?: string;
  clicks?: string;
  actions?: MetaInsightAction[];
  cost_per_action_type?: MetaInsightCostPerAction[];
}

export interface MetaCampaignInsight {
  campaign_id: string;
  campaign_name: string;
  spend: string;
  impressions: string;
  reach: string;
  frequency: string;
  cpm: string;
  ctr?: string;
  clicks?: string;
  actions?: MetaInsightAction[];
  cost_per_action_type?: MetaInsightCostPerAction[];
}

export interface MetaCampaign {
  id: string;
  name: string;
  status: string;
  objective: string;
  daily_budget?: string;
  lifetime_budget?: string;
  created_time: string;
  updated_time: string;
}

export interface MetaAccountInfo {
  name: string;
  account_status: number;
  amount_spent: string;
  balance: string;
  currency: string;
  timezone_name: string;
}

// ──────────────────────────────────────────────────────────────────────
// LOW-LEVEL FETCH
// ──────────────────────────────────────────────────────────────────────

async function metaCall<T = any>(body: unknown): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => 'sem detalhes');
      throw new Error(`Meta Ads API ${res.status}: ${text}`);
    }

    return res.json();
  } finally {
    clearTimeout(timer);
  }
}

// ──────────────────────────────────────────────────────────────────────
// HIGH-LEVEL HELPERS
// ──────────────────────────────────────────────────────────────────────

export async function getAccountInfo(): Promise<MetaAccountInfo> {
  return metaCall({ action: 'account_info' });
}

export async function getCampaigns(): Promise<{ data: MetaCampaign[] }> {
  return metaCall({ action: 'campaigns' });
}

export async function getInsightsDaily(
  datePreset: 'today' | 'yesterday' | 'last_7d' | 'last_14d' | 'last_30d' | 'this_month' = 'last_7d'
): Promise<{ data: MetaInsightDaily[] }> {
  return metaCall({ action: 'insights', date_preset: datePreset });
}

export async function getInsightsRange(since: string, until: string): Promise<{ data: MetaInsightDaily[] }> {
  return metaCall({ action: 'insights_range', since, until });
}

export async function getInsightsByCampaign(
  datePreset: 'today' | 'yesterday' | 'last_7d' | 'last_14d' | 'last_30d' | 'this_month' = 'last_7d'
): Promise<{ data: MetaCampaignInsight[] }> {
  return metaCall({ action: 'insights_by_campaign', date_preset: datePreset });
}

// ──────────────────────────────────────────────────────────────────────
// PARSERS — extrai métricas específicas dos insights
// ──────────────────────────────────────────────────────────────────────

const CONVERSATION_ACTION = 'onsite_conversion.messaging_conversation_started_7d';
const PURCHASE_ACTION = 'purchase';

export function getConversationCount(insight: MetaInsightDaily | MetaCampaignInsight): number {
  const a = insight.actions?.find(x => x.action_type === CONVERSATION_ACTION);
  return a ? Number(a.value) : 0;
}

export function getCostPerConversation(insight: MetaInsightDaily | MetaCampaignInsight): number {
  const cpa = insight.cost_per_action_type?.find(x => x.action_type === CONVERSATION_ACTION);
  return cpa ? Number(cpa.value) : 0;
}

export function getPurchaseCount(insight: MetaInsightDaily | MetaCampaignInsight): number {
  const a = insight.actions?.find(x => x.action_type === PURCHASE_ACTION);
  return a ? Number(a.value) : 0;
}

// ──────────────────────────────────────────────────────────────────────
// CONVERTER PRA FORMATO DA PÁGINA
// ──────────────────────────────────────────────────────────────────────

export interface DailyMetric {
  date: string;          // formato curto "DD/MM"
  conversas: number;
  gasto: number;
  cpa: number;
  vendas: number;
  receita: number;
  // campos derivados (mock por enquanto até ter dados reais do bot)
  leads: number;
  testes: number;
  roas: number;
}

export function convertInsightToDaily(insight: MetaInsightDaily, ticketMedio = 34.91): DailyMetric {
  const dataParts = insight.date_start.split('-');
  const dateShort = `${dataParts[2]}/${dataParts[1]}`;

  const gasto = Number(insight.spend);
  const conversas = getConversationCount(insight);
  const cpa = conversas > 0 ? gasto / conversas : 0;
  const vendas = getPurchaseCount(insight);
  const receita = vendas * ticketMedio;
  const roas = gasto > 0 ? receita / gasto : 0;

  return {
    date: dateShort,
    conversas,
    gasto,
    cpa,
    vendas,
    receita,
    roas,
    leads: conversas,    // proxy enquanto não temos BotConversa API
    testes: Math.floor(conversas * 0.45), // proxy ~ taxa de teste 45%
  };
}

export interface CampaignMetric {
  id: string;
  nome: string;
  status: 'Ativa' | 'Pausada' | 'Em análise';
  conversas: number;
  gasto: number;
  cpa: number;
  vendas: number;
  receita: number;
  frequencia: number;
  hook: string;
}

export function convertCampaignInsight(
  ci: MetaCampaignInsight,
  campaignStatus = 'ACTIVE',
  ticketMedio = 34.91
): CampaignMetric {
  const gasto = Number(ci.spend);
  const conversas = getConversationCount(ci);
  const vendas = getPurchaseCount(ci);
  const cpa = conversas > 0 ? gasto / conversas : 0;
  const receita = vendas * ticketMedio;

  // Mapeia status Meta → label português
  const statusMap: Record<string, 'Ativa' | 'Pausada' | 'Em análise'> = {
    ACTIVE: 'Ativa',
    PAUSED: 'Pausada',
    PENDING_REVIEW: 'Em análise',
    IN_PROCESS: 'Em análise',
  };

  // Tenta inferir hook do nome
  const nome = ci.campaign_name;
  let hook = 'Não identificado';
  if (/1real|menos.*1.*dia|R\$1/i.test(nome)) hook = 'Custo (Menos R$1/dia)';
  else if (/estádio|estadio|identidade/i.test(nome)) hook = 'Identidade (Estádio)';
  else if (/frustra|trav/i.test(nome)) hook = 'Frustração';
  else if (/compar|netflix/i.test(nome)) hook = 'Comparação';
  else if (/social|prova/i.test(nome)) hook = 'Prova social';

  return {
    id: ci.campaign_id,
    nome,
    status: statusMap[campaignStatus] || 'Ativa',
    conversas,
    gasto,
    cpa,
    vendas,
    receita,
    frequencia: Number(ci.frequency) || 0,
    hook,
  };
}
