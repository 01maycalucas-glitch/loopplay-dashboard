import { useState, useMemo, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer,
  Legend, FunnelChart, Funnel, LabelList, Cell
} from 'recharts';
import {
  TrendingUp, TrendingDown, DollarSign, Target, Users, ShoppingBag,
  Activity, AlertCircle, CheckCircle2, AlertTriangle, RefreshCw, Wifi, WifiOff,
  Plus, Trash2
} from 'lucide-react';
import {
  getInsightsDaily, getInsightsByCampaign, convertInsightToDaily, convertCampaignInsight,
  type DailyMetric as MetaDailyMetric, type CampaignMetric as MetaCampaignMetric
} from '@/lib/metaAds';

// ====================================================================
// MOCK DATA — substituir por integração com Meta Ads API + BotConversa
// ====================================================================

interface DailyMetric {
  date: string;
  leads: number;
  testes: number;
  vendas: number;
  gasto: number;
  receita: number;
  conversas: number;
  cpa: number;
  roas: number;
}

const MOCK_DAILY_DATA: DailyMetric[] = [
  // Nova campanha - reset 19/05 (apenas fallback se Meta API falhar)
  { date: '19/05', leads: 0,  testes: 0,  vendas: 0, gasto: 0,    receita: 0,    conversas: 0,  cpa: 0,    roas: 0 },
  { date: '20/05', leads: 22, testes: 10, vendas: 1, gasto: 50.00, receita: 24.90, conversas: 22, cpa: 2.27, roas: 0.50 },
  { date: '21/05', leads: 23, testes: 11, vendas: 1, gasto: 50.00, receita: 24.90, conversas: 23, cpa: 2.17, roas: 0.50 },
];

interface CampaignMetric {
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

const MOCK_CAMPAIGNS: CampaignMetric[] = [
  // Nova campanha (BM IR Porcelanatos - conta 1300137795560979)
  {
    id: 'camp-new',
    nome: 'Campanha Engajamento — 19/05',
    status: 'Ativa',
    conversas: 45,
    gasto: 100.00,
    cpa: 2.22,
    vendas: 2,
    receita: 49.80,
    frequencia: 1.20,
    hook: 'Hook Penalti / Cultural',
  },
];

// ====================================================================
// VENDAS MANUAIS (localStorage)
// ====================================================================

interface ManualSale {
  id: string;
  data: string;        // YYYY-MM-DD
  plano: '1tela' | '2telas' | '4telas' | 'promo';
  valor: number;
  hook?: string;
  obs?: string;
  criadoEm: string;
}

const STORAGE_KEY = 'nexsstream_vendas_manuais';

const PLANOS: Record<ManualSale['plano'], { label: string; valor: number }> = {
  '1tela':  { label: '🥉 1 tela',  valor: 29.90 },
  '2telas': { label: '🥈 2 telas', valor: 49.90 },
  '4telas': { label: '🥇 4 telas', valor: 79.90 },
  'promo':  { label: '🎯 Promo',   valor: 24.90 },
};

function loadVendas(): ManualSale[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveVendas(vendas: ManualSale[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(vendas));
}

// ====================================================================
// HELPERS
// ====================================================================

const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtPct = (v: number) => `${(v * 100).toFixed(1)}%`;

function getStatusColor(value: number, thresholds: { green: number; yellow: number }, inverse = false) {
  if (inverse) {
    if (value <= thresholds.green) return 'text-green-600';
    if (value <= thresholds.yellow) return 'text-yellow-600';
    return 'text-red-600';
  }
  if (value >= thresholds.green) return 'text-green-600';
  if (value >= thresholds.yellow) return 'text-yellow-600';
  return 'text-red-600';
}

// ====================================================================
// COMPONENT
// ====================================================================

type PeriodoOption = 'today' | 'yesterday' | 'last_7d' | 'last_14d' | 'last_30d' | 'this_month';

const PERIODO_LABELS: Record<PeriodoOption, string> = {
  today: 'Hoje',
  yesterday: 'Ontem',
  last_7d: 'Últimos 7 dias',
  last_14d: 'Últimos 14 dias',
  last_30d: 'Últimos 30 dias',
  this_month: 'Mês atual',
};

export default function MetricasAnuncioPage() {
  const [periodo, setPeriodo] = useState<PeriodoOption>('last_7d');
  const [dailyData, setDailyData] = useState<MetaDailyMetric[]>([]);
  const [campaigns, setCampaigns] = useState<MetaCampaignMetric[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usingMock, setUsingMock] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);

  // Vendas manuais
  const [vendas, setVendas] = useState<ManualSale[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [novaVenda, setNovaVenda] = useState<{
    data: string;
    plano: ManualSale['plano'];
    valor: string;
    hook: string;
    obs: string;
  }>({
    data: new Date().toISOString().split('T')[0],
    plano: '1tela',
    valor: '29.90',
    hook: '',
    obs: '',
  });

  // Carrega vendas do localStorage
  useEffect(() => {
    setVendas(loadVendas());
  }, []);

  // Salva vendas
  function adicionarVenda() {
    const venda: ManualSale = {
      id: Date.now().toString(),
      data: novaVenda.data,
      plano: novaVenda.plano,
      valor: parseFloat(novaVenda.valor) || PLANOS[novaVenda.plano].valor,
      hook: novaVenda.hook || undefined,
      obs: novaVenda.obs || undefined,
      criadoEm: new Date().toISOString(),
    };
    const novaLista = [venda, ...vendas];
    setVendas(novaLista);
    saveVendas(novaLista);
    setModalOpen(false);
    // Reset form
    setNovaVenda({
      data: new Date().toISOString().split('T')[0],
      plano: '1tela',
      valor: '29.90',
      hook: '',
      obs: '',
    });
  }

  function removerVenda(id: string) {
    const novaLista = vendas.filter(v => v.id !== id);
    setVendas(novaLista);
    saveVendas(novaLista);
  }

  // Auto-update valor quando plano muda
  useEffect(() => {
    setNovaVenda(prev => ({ ...prev, valor: PLANOS[prev.plano].valor.toString() }));
  }, [novaVenda.plano]);

  // Métricas das vendas manuais
  const vendasMetrics = useMemo(() => {
    const total = vendas.length;
    const receita = vendas.reduce((s, v) => s + v.valor, 0);
    const aov = total > 0 ? receita / total : 0;
    return { total, receita, aov };
  }, [vendas]);

  // ─── Fetch dados reais Meta Ads ─────────────────────────────────────────
  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [insightsRes, campaignsRes] = await Promise.all([
        getInsightsDaily(periodo),
        getInsightsByCampaign(periodo),
      ]);

      const daily = (insightsRes.data || [])
        .map(i => convertInsightToDaily(i))
        .sort((a, b) => a.date.localeCompare(b.date));
      setDailyData(daily);

      const camps = (campaignsRes.data || []).map(c => convertCampaignInsight(c));
      setCampaigns(camps);

      setUsingMock(false);
      setLastUpdate(new Date());
    } catch (err: any) {
      console.error('[MetricasAnuncio] Erro:', err);
      setError(err.message || 'Erro ao carregar dados');
      // Fallback pro mock se falhar
      setDailyData(MOCK_DAILY_DATA);
      setCampaigns(MOCK_CAMPAIGNS);
      setUsingMock(true);
    } finally {
      setLoading(false);
    }
  }, [periodo]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Cálculos agregados
  const metrics = useMemo(() => {
    const data = dailyData.length > 0 ? dailyData : MOCK_DAILY_DATA;
    const totalLeads = data.reduce((s, d) => s + d.leads, 0);
    const totalTestes = data.reduce((s, d) => s + d.testes, 0);
    const totalGasto = data.reduce((s, d) => s + d.gasto, 0);
    const totalConversas = data.reduce((s, d) => s + d.conversas, 0);

    // Vendas: usa vendas manuais se houver, senão usa o mock/api
    const totalVendas = vendas.length > 0
      ? vendas.length
      : data.reduce((s, d) => s + d.vendas, 0);
    const totalReceita = vendas.length > 0
      ? vendas.reduce((s, v) => s + v.valor, 0)
      : data.reduce((s, d) => s + d.receita, 0);

    const cpa = totalConversas ? totalGasto / totalConversas : 0;
    const roas = totalGasto ? totalReceita / totalGasto : 0;
    const taxaTeste = totalLeads ? totalTestes / totalLeads : 0;
    const taxaVenda = totalTestes ? totalVendas / totalTestes : 0;
    const aov = totalVendas ? totalReceita / totalVendas : 0;

    // Frequência média ponderada (a partir das campanhas reais)
    const camps = campaigns.length > 0 ? campaigns : MOCK_CAMPAIGNS;
    const totalConversasCamp = camps.reduce((s, c) => s + c.conversas, 0);
    const freqMedia = totalConversasCamp > 0
      ? camps.reduce((s, c) => s + c.frequencia * c.conversas, 0) / totalConversasCamp
      : 0;

    return {
      totalLeads, totalTestes, totalVendas, totalGasto, totalReceita,
      totalConversas, cpa, roas, taxaTeste, taxaVenda, aov, freqMedia,
    };
  }, [dailyData, campaigns, vendas]);

  // Dados do funil
  const funilData = [
    { name: 'Leads', value: metrics.totalLeads, fill: '#3b82f6' },
    { name: 'Testes', value: metrics.totalTestes, fill: '#22c55e' },
    { name: 'Vendas', value: metrics.totalVendas, fill: '#f97316' },
  ];

  // Alertas dinâmicos
  const alertas = [];
  if (metrics.roas < 1) alertas.push({ tipo: 'warning', msg: `ROAS ${metrics.roas.toFixed(2)} — incubando vendas, aguardar fechamento dos testes` });
  if (metrics.roas >= 1.5) alertas.push({ tipo: 'success', msg: 'ROAS saudável — oportunidade de escalar +20%' });
  if (metrics.taxaTeste >= 0.40) alertas.push({ tipo: 'success', msg: `Taxa de teste ${fmtPct(metrics.taxaTeste)} — público hiperqualificado` });
  if (metrics.taxaVenda < 0.10) alertas.push({ tipo: 'info', msg: 'Taxa teste→venda baixa — implementar follow-up agressivo' });
  const testesIncubando = metrics.totalTestes - metrics.totalVendas;
  if (testesIncubando >= 40) alertas.push({ tipo: 'info', msg: `${testesIncubando} testes incubando — planejar campanha de remarketing` });
  (campaigns.length > 0 ? campaigns : MOCK_CAMPAIGNS).forEach(c => {
    if (c.frequencia > 2.5) alertas.push({ tipo: 'warning', msg: `${c.nome}: frequência ${c.frequencia} — renovar criativo` });
  });

  return (
    <div className="space-y-6 p-6 bg-background min-h-screen">
      {/* HEADER */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">📊 Métricas Anúncio</h1>
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            Performance Meta Ads + funil BotConversa
            {usingMock ? (
              <span className="inline-flex items-center gap-1 text-amber-600 text-xs">
                <WifiOff className="w-3 h-3" /> dados de exemplo (sem conexão)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-green-600 text-xs">
                <Wifi className="w-3 h-3" /> conectado · {lastUpdate?.toLocaleTimeString('pt-BR') || '—'}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Select value={periodo} onValueChange={(v) => setPeriodo(v as PeriodoOption)}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(PERIODO_LABELS).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={loadData} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Carregando...' : 'Atualizar'}
          </Button>
          <Button size="sm" onClick={() => setModalOpen(true)} className="bg-green-600 hover:bg-green-700">
            <Plus className="w-4 h-4 mr-2" />
            Adicionar venda
          </Button>
        </div>
      </div>

      {/* MODAL ADICIONAR VENDA */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>➕ Adicionar Venda</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label htmlFor="data">Data da venda</Label>
              <Input
                id="data"
                type="date"
                value={novaVenda.data}
                onChange={e => setNovaVenda({ ...novaVenda, data: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="plano">Plano</Label>
              <Select
                value={novaVenda.plano}
                onValueChange={(v) => setNovaVenda({ ...novaVenda, plano: v as ManualSale['plano'] })}
              >
                <SelectTrigger id="plano">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(PLANOS).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v.label} — {fmtBRL(v.valor)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="valor">Valor (R$)</Label>
              <Input
                id="valor"
                type="number"
                step="0.01"
                value={novaVenda.valor}
                onChange={e => setNovaVenda({ ...novaVenda, valor: e.target.value })}
              />
              <p className="text-xs text-muted-foreground mt-1">
                Ajuste se houve desconto ou valor diferente
              </p>
            </div>
            <div>
              <Label htmlFor="hook">Hook do anúncio (opcional)</Label>
              <Input
                id="hook"
                placeholder="ex: Hook Penalti, Cultural, Storytelling..."
                value={novaVenda.hook}
                onChange={e => setNovaVenda({ ...novaVenda, hook: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="obs">Observação (opcional)</Label>
              <Input
                id="obs"
                placeholder="ex: cliente recorrente, plano anual..."
                value={novaVenda.obs}
                onChange={e => setNovaVenda({ ...novaVenda, obs: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={adicionarVenda} className="bg-green-600 hover:bg-green-700">
              Adicionar Venda
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ERRO */}
      {error && (
        <Card className="border-red-500/50 bg-red-500/5">
          <CardContent className="pt-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-semibold text-red-900 dark:text-red-200">Erro ao conectar Meta Ads:</p>
                <p className="text-muted-foreground mt-1">{error}</p>
                <p className="text-xs text-muted-foreground mt-2">
                  Verifique se o servidor está rodando e o token está válido. Mostrando dados de exemplo.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* CARDS DE KPI */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KpiCard
          icon={<DollarSign className="w-4 h-4" />}
          label="Receita"
          value={fmtBRL(metrics.totalReceita)}
          subtext={`AOV: ${fmtBRL(metrics.aov)}`}
          color="text-green-600"
        />
        <KpiCard
          icon={<Activity className="w-4 h-4" />}
          label="Gasto"
          value={fmtBRL(metrics.totalGasto)}
          subtext={`CPA: ${fmtBRL(metrics.cpa)}`}
          color="text-blue-600"
        />
        <KpiCard
          icon={metrics.roas >= 1 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
          label="ROAS"
          value={metrics.roas.toFixed(2)}
          subtext={metrics.roas >= 1.5 ? 'Pode escalar ✅' : metrics.roas >= 1 ? 'Estável' : 'Incubando'}
          color={getStatusColor(metrics.roas, { green: 1.5, yellow: 1 })}
        />
        <KpiCard
          icon={<ShoppingBag className="w-4 h-4" />}
          label="Vendas"
          value={metrics.totalVendas.toString()}
          subtext={`${metrics.totalLeads} leads`}
          color="text-orange-600"
        />

        <KpiCard
          icon={<Users className="w-4 h-4" />}
          label="Lead → Teste"
          value={fmtPct(metrics.taxaTeste)}
          subtext={`${metrics.totalTestes} testes`}
          color={getStatusColor(metrics.taxaTeste, { green: 0.35, yellow: 0.25 })}
        />
        <KpiCard
          icon={<Target className="w-4 h-4" />}
          label="Teste → Venda"
          value={fmtPct(metrics.taxaVenda)}
          subtext={`${testesIncubando} incubando`}
          color={getStatusColor(metrics.taxaVenda, { green: 0.15, yellow: 0.08 })}
        />
        <KpiCard
          icon={<Activity className="w-4 h-4" />}
          label="Frequência"
          value={metrics.freqMedia.toFixed(2)}
          subtext={metrics.freqMedia > 2.5 ? 'Renovar criativo' : 'Saudável'}
          color={getStatusColor(metrics.freqMedia, { green: 2, yellow: 2.5 }, true)}
        />
        <KpiCard
          icon={<TrendingUp className="w-4 h-4" />}
          label="vs Mercado"
          value="-33%"
          subtext="Mercado: R$2,32"
          color="text-green-600"
        />
      </div>

      {/* GRÁFICOS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* EVOLUÇÃO MULTI-SÉRIE */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">📈 Evolução Diária</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={dailyData.length > 0 ? dailyData : MOCK_DAILY_DATA}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="date" stroke="hsl(var(--muted-foreground))" />
                <YAxis yAxisId="left" stroke="hsl(var(--muted-foreground))" />
                <YAxis yAxisId="right" orientation="right" stroke="hsl(var(--muted-foreground))" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '8px',
                  }}
                />
                <Legend />
                <Line yAxisId="left" type="monotone" dataKey="leads"  stroke="#3b82f6" strokeWidth={2} name="Leads" />
                <Line yAxisId="left" type="monotone" dataKey="testes" stroke="#22c55e" strokeWidth={2} name="Testes" />
                <Line yAxisId="left" type="monotone" dataKey="vendas" stroke="#f97316" strokeWidth={2} name="Vendas" />
                <Line yAxisId="right" type="monotone" dataKey="roas"   stroke="#ef4444" strokeWidth={2} strokeDasharray="5 5" name="ROAS" />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* GASTO vs RECEITA */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">💰 Gasto vs Receita</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={dailyData.length > 0 ? dailyData : MOCK_DAILY_DATA}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="date" stroke="hsl(var(--muted-foreground))" />
                <YAxis stroke="hsl(var(--muted-foreground))" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '8px',
                  }}
                  formatter={(v: number) => fmtBRL(v)}
                />
                <Legend />
                <Bar dataKey="gasto"   fill="#ef4444" name="Gasto" />
                <Bar dataKey="receita" fill="#22c55e" name="Receita" />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* FUNIL E ALERTAS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* FUNIL */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">🎯 Funil de Conversão</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4 py-4">
              <FunnelStage
                label="Leads"
                value={metrics.totalLeads}
                pct={1}
                color="bg-blue-500"
              />
              <FunnelStage
                label="Testes"
                value={metrics.totalTestes}
                pct={metrics.taxaTeste}
                color="bg-green-500"
              />
              <FunnelStage
                label="Vendas"
                value={metrics.totalVendas}
                pct={metrics.totalVendas / metrics.totalLeads}
                color="bg-orange-500"
              />
              <div className="pt-3 mt-3 border-t border-border">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Testes incubando:</span>
                  <span className="font-bold text-amber-600">{testesIncubando}</span>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  💡 Potencial: {fmtBRL(testesIncubando * 30)} – {fmtBRL(testesIncubando * 50)} com remarketing
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ALERTAS */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">🚨 Alertas Inteligentes</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {alertas.length === 0 ? (
                <p className="text-sm text-muted-foreground">Tudo certo — sem alertas no momento.</p>
              ) : (
                alertas.map((a, i) => (
                  <div key={i} className="flex items-start gap-2 p-2 rounded-md bg-muted/50">
                    {a.tipo === 'success' && <CheckCircle2 className="w-4 h-4 text-green-600 mt-0.5 shrink-0" />}
                    {a.tipo === 'warning' && <AlertTriangle className="w-4 h-4 text-yellow-600 mt-0.5 shrink-0" />}
                    {a.tipo === 'info'    && <AlertCircle    className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />}
                    <span className="text-sm">{a.msg}</span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* TABELA DE CAMPANHAS */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">📊 Performance por Campanha</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Campanha</TableHead>
                <TableHead>Hook</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Conversas</TableHead>
                <TableHead className="text-right">Gasto</TableHead>
                <TableHead className="text-right">CPA</TableHead>
                <TableHead className="text-right">Vendas</TableHead>
                <TableHead className="text-right">ROAS</TableHead>
                <TableHead className="text-right">Frequência</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(campaigns.length > 0 ? campaigns : MOCK_CAMPAIGNS).map((c) => {
                const roasC = c.gasto ? c.receita / c.gasto : 0;
                return (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.nome}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{c.hook}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={c.status === 'Ativa' ? 'default' : 'secondary'}>
                        {c.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">{c.conversas}</TableCell>
                    <TableCell className="text-right">{fmtBRL(c.gasto)}</TableCell>
                    <TableCell className={`text-right font-bold ${getStatusColor(c.cpa, { green: 2, yellow: 4 }, true)}`}>
                      {fmtBRL(c.cpa)}
                    </TableCell>
                    <TableCell className="text-right">{c.vendas}</TableCell>
                    <TableCell className={`text-right font-bold ${getStatusColor(roasC, { green: 1.5, yellow: 1 })}`}>
                      {roasC.toFixed(2)}
                    </TableCell>
                    <TableCell className={`text-right ${getStatusColor(c.frequencia, { green: 2, yellow: 2.5 }, true)}`}>
                      {c.frequencia.toFixed(2)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* INFO INTEGRAÇÕES */}
      <Card className="border-blue-500/30 bg-blue-500/5">
        <CardContent className="pt-6">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
            <div className="text-sm space-y-2">
              <p className="font-semibold text-blue-900 dark:text-blue-200">
                🔌 Status das integrações
              </p>
              <ul className="list-disc pl-4 text-muted-foreground space-y-1">
                <li><b>Meta Marketing API:</b> {usingMock ? '❌ Falha — usando dados de exemplo' : '✅ Conectado'} (conta {`act_1300137795560979`})</li>
                <li><b>Vendas manuais:</b> {vendas.length > 0 ? `✅ ${vendas.length} venda(s) registrada(s)` : '⏳ Use o botão "+ Adicionar venda" pra registrar'}</li>
                <li><b>BotConversa API:</b> ⏳ Não conectado — leads/testes estão sendo estimados pelo número de conversas</li>
                <li><b>Supabase:</b> ⏳ Vendas salvas em localStorage (futuramente migrará pra Supabase)</li>
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* TABELA DE VENDAS REGISTRADAS */}
      {vendas.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">
                💰 Vendas Registradas ({vendas.length})
              </CardTitle>
              <div className="text-sm text-muted-foreground">
                Receita total: <span className="font-bold text-green-600">{fmtBRL(vendasMetrics.receita)}</span>
                {' · '}
                AOV: <span className="font-bold">{fmtBRL(vendasMetrics.aov)}</span>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Plano</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Hook</TableHead>
                  <TableHead>Observação</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vendas.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell>{new Date(v.data + 'T00:00:00').toLocaleDateString('pt-BR')}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{PLANOS[v.plano].label}</Badge>
                    </TableCell>
                    <TableCell className="text-right font-bold text-green-600">{fmtBRL(v.valor)}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">{v.hook || '—'}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">{v.obs || '—'}</TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => removerVenda(v.id)}
                        className="text-red-600 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ====================================================================
// SUB-COMPONENTES
// ====================================================================

interface KpiCardProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  subtext: string;
  color: string;
}

function KpiCard({ icon, label, value, subtext, color }: KpiCardProps) {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-center gap-2 mb-2 text-muted-foreground">
          {icon}
          <span className="text-xs font-medium uppercase tracking-wide">{label}</span>
        </div>
        <div className={`text-2xl font-bold ${color}`}>{value}</div>
        <div className="text-xs text-muted-foreground mt-1">{subtext}</div>
      </CardContent>
    </Card>
  );
}

interface FunnelStageProps {
  label: string;
  value: number;
  pct: number;
  color: string;
}

function FunnelStage({ label, value, pct, color }: FunnelStageProps) {
  return (
    <div>
      <div className="flex justify-between text-sm mb-1">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground">
          {value} ({fmtPct(pct)})
        </span>
      </div>
      <div className="w-full bg-muted rounded-full h-6 overflow-hidden">
        <div
          className={`h-full ${color} transition-all duration-500 flex items-center justify-end px-2`}
          style={{ width: `${Math.max(pct * 100, 5)}%` }}
        >
          <span className="text-xs text-white font-medium">{value}</span>
        </div>
      </div>
    </div>
  );
}
