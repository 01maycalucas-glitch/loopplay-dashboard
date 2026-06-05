import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { RefreshCw } from "lucide-react";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer,
  Cell
} from "recharts";
import { useSupabaseQuery } from '@/hooks/useSupabaseQuery';
import {
  computeMetrics,
  CompactLine,
  MasterInfo,
  ResellerInfo,
  DEFAULT_PLAN_DAYS,
} from "@/utils/thebestMetrics";
import { getUpcomingRenewals, formatUpcomingRenewals, getUpcomingRenewalsChartData } from "@/utils/renewalAnalysis";

interface TrafficExpense { date: string; amount: number; user_id?: string; }
interface CreditRow { quantity: number; sale_price: number; revenue?: number; }
import { apiCall } from "@/lib/api";

export default function Dashboard() {
  const [masterInfo, setMasterInfo] = useState<MasterInfo | null>(null);
  const [resellersInfo, setResellersInfo] = useState<ResellerInfo[]>([]);
  const [salesLines, setSalesLines] = useState<CompactLine[]>([]);
  const [trialLines, setTrialLines] = useState<CompactLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsLoaded, setDetailsLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncProgress, setSyncProgress] = useState({ current: 0, total: 0, status: '' });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [viewFilter, setViewFilter] = useState("all");
  const [resellerQuery, setResellerQuery] = useState('');
  const [apiSummary, setApiSummary] = useState<{ total_sales: number; total_trials: number }>({ total_sales: 0, total_trials: 0 });
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [ticketMedio, setTicketMedio] = useState(34.91);
  const [custoCreditoMaster,    setCustoCreditoMaster]    = useState(6.50);
  const [custoCreditoReseller,  setCustoCreditoReseller]  = useState(10.00);
  const [planDays, setPlanDays] = useState(DEFAULT_PLAN_DAYS);
  const [originBot,     setOriginBot]     = useState<string>('all');
  const [originDateIni, setOriginDateIni] = useState('');
  const [originDateFim, setOriginDateFim] = useState('');
  // Métricas de hoje via logs reais (algoritmo rank_script.py)
  const [todayStats, setTodayStats] = useState<{ tests: number; sales: number; renewals: number; salesByOwner: Record<string,number>; renewalsByOwner: Record<string,number>; loaded: boolean }>(
    { tests: 0, sales: 0, renewals: 0, salesByOwner: {}, renewalsByOwner: {}, loaded: false }
  );
  const [periodLogs, setPeriodLogs] = useState<{ date: string; type: 'sale'|'renewal'; owner: string; ts: number; cost: number }[]>([]);

  const { data: expenses } = useSupabaseQuery<TrafficExpense>(['traffic_expenses'], 'traffic_expenses');
  const { data: creditsData } = useSupabaseQuery<CreditRow>(['credits'], 'credits');

  // Calcula ticket médio automaticamente dos dados reais de vendas no Supabase
  const ticketCalculado = useMemo(() => {
    if (!creditsData?.length) return null;
    const totalReceita  = creditsData.reduce((s, c) => s + (c.sale_price * c.quantity), 0);
    const totalCreditos = creditsData.reduce((s, c) => s + c.quantity, 0);
    if (totalCreditos === 0) return null;
    return Math.round((totalReceita / totalCreditos) * 100) / 100;
  }, [creditsData]);

  // Aplica o ticket calculado automaticamente (só na primeira carga)
  useEffect(() => {
    if (ticketCalculado !== null) setTicketMedio(ticketCalculado);
  }, [ticketCalculado]);

  const loadBusy = useRef(false); // anti double-run (React StrictMode)

  const loadAllData = useCallback(async () => {
    if (loadBusy.current) return;
    loadBusy.current = true;
    setDetailsLoading(true);
    setErrorMessage(null);
    setSyncProgress({ current: 0, total: 0, status: 'Carregando informações do painel...' });

    try {
      const info = await apiCall({ action: 'info' });
      setMasterInfo(info.master);
      setResellersInfo(info.resellers || []);

      const totalSalesPages  = info.total_sales_pages  || 0;
      const totalTrialsPages = info.total_trials_pages || 0;
      const totalPages = totalSalesPages + totalTrialsPages;
      const CONCURRENCY = 5; // 5 workers simultâneos do browser, cada um busca 1 página

      setSyncProgress({ current: 0, total: totalPages, status: 'Baixando dados...' });
      const accSales: CompactLine[] = [];
      const accTrials: CompactLine[] = [];
      let done = 0;

      // Busca páginas com concorrência limitada: 1 página por Edge Function call
      const fetchPages = async (action: string, total: number, acc: CompactLine[]) => {
        const queue = Array.from({ length: total }, (_, i) => i + 1);
        const worker = async () => {
          while (queue.length > 0) {
            const page = queue.shift();
            if (page === undefined) break;
            try {
              const r = await apiCall({ action, page_from: page, page_to: page });
              if (r.lines?.length > 0) r.lines.forEach((l: CompactLine) => acc.push(l));
            } catch { /* página falhou, continua */ }
            done++;
            setSyncProgress({
              current: done,
              total: totalPages,
              status: `${accSales.length} vendas / ${accTrials.length} testes...`
            });
          }
        };
        await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      };

      await fetchPages('fetch_sales', totalSalesPages, accSales);
      setSalesLines([...accSales]);

      await fetchPages('fetch_trials', totalTrialsPages, accTrials);
      setTrialLines([...accTrials]);

      setSyncProgress({
        current: totalPages,
        total: totalPages,
        status: `✅ ${accSales.length} vendas + ${accTrials.length} testes carregados!`
      });
      setDetailsLoaded(true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('Erro ao carregar dados:', e);
      setSyncProgress({ current: 0, total: 0, status: `Erro: ${msg}` });
      setErrorMessage(msg);
    } finally {
      loadBusy.current = false;
      setDetailsLoading(false);
    }
  }, []);


  // Busca dados de hoje via logs reais (idêntico ao rank_script.py) — considerando viewFilter
  const fetchTodayStats = useCallback(async () => {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const tsToDate = (ts: number) => {
      const d = new Date(ts * 1000);
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    };
    let sales = 0, renewals = 0;
    const salesByOwner: Record<string, number> = {};
    const renewalsByOwner: Record<string, number> = {};
    const mu = masterInfo?.username || '';

    // Vendas de hoje: /user/logs/?action=trial-conversion
    for (let page = 1; page <= 100; page++) {
      try {
        const r = await apiCall({ action: 'fetch_conversion_logs', page });
        if (!r.results?.length) break;
        let stop = false;
        for (const log of r.results) {
          const d = tsToDate(log.created_at || 0);
          if (d < today) { stop = true; break; }
          if (d === today) {
            const owner = log.user_username || 'Unknown';
            // Aplicar filtro de viewFilter:
            let incluir = false;
            if (viewFilter === 'all') incluir = true;
            else if (viewFilter === 'master') incluir = (owner === mu || owner === `${mu} (Master)`);
            else if (viewFilter === 'resellers') incluir = (owner !== mu && owner !== `${mu} (Master)`);
            else incluir = (owner === viewFilter);
            
            if (incluir) {
              sales++;
              salesByOwner[owner] = (salesByOwner[owner] || 0) + 1;
            }
          }
        }
        if (stop) break;
      } catch { break; }
    }
    // Renovações de hoje: /user/logs/?action=extend
    for (let page = 1; page <= 100; page++) {
      try {
        const r = await apiCall({ action: 'fetch_extend_logs', page });
        if (!r.results?.length) break;
        let stop = false;
        for (const log of r.results) {
          const d = tsToDate(log.created_at || 0);
          if (d < today) { stop = true; break; }
          if (d === today) {
            const owner = log.user_username || 'Unknown';
            // Aplicar filtro de viewFilter:
            let incluir = false;
            if (viewFilter === 'all') incluir = true;
            else if (viewFilter === 'master') incluir = (owner === mu || owner === `${mu} (Master)`);
            else if (viewFilter === 'resellers') incluir = (owner !== mu && owner !== `${mu} (Master)`);
            else incluir = (owner === viewFilter);
            
            if (incluir) {
              renewals++;
              renewalsByOwner[owner] = (renewalsByOwner[owner] || 0) + 1;
            }
          }
        }
        if (stop) break;
      } catch { break; }
    }
    setTodayStats(prev => ({ ...prev, sales, renewals, salesByOwner, renewalsByOwner, loaded: true }));
  }, [viewFilter, masterInfo]);


  // Recalcular testes de hoje quando trialLines carregar — aplicar filtro de viewFilter
  useEffect(() => {
    if (!trialLines.length) return;
    const _d = new Date();
    const today = `${_d.getFullYear()}-${String(_d.getMonth()+1).padStart(2,'0')}-${String(_d.getDate()).padStart(2,'0')}`;
    const tsToDate = (ts: number) => {
      const d = new Date(ts * 1000);
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    };
    const mu = masterInfo?.username || '';
    const count = trialLines.filter(l => {
      if (tsToDate(l.c) !== today) return false;
      // Aplicar filtro de viewFilter
      if (viewFilter === 'all') return true;
      if (viewFilter === 'master') return l.uid === masterInfo?.id;
      if (viewFilter === 'resellers') return l.uid !== masterInfo?.id;
      // Reseller específico
      return l.uu === viewFilter;
    }).length;
    setTodayStats(prev => ({ ...prev, tests: count }));
  }, [trialLines, viewFilter, masterInfo]);

  // Busca logs de vendas/renovações para o período via logs reais (mesma estrutura da SalesPage)
  const fetchPeriodLogs = useCallback(async (sd: string, ed: string) => {
    const fromTs = Math.floor(new Date(sd + "T00:00:00").getTime() / 1000);
    const toTs   = Math.floor(new Date(ed + "T23:59:59").getTime() / 1000);
    if ((toTs - fromTs) / 86400 > 180) return; // limita a 180 dias
    const toLocalDate = (ts: number) => {
      const d = new Date(ts * 1000);
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    };
    const logs: { date: string; type: 'sale'|'renewal'; owner: string; ts: number; cost: number }[] = [];
    for (let p = 1; p <= 500; p++) {
      try {
        const r = await apiCall({ action: 'fetch_conversion_logs', page: p });
        if (!r.results?.length) break;
        let stop = false;
        for (const log of r.results) {
          const ts = log.created_at || 0;
          if (ts < fromTs) { stop = true; break; }
          if (ts <= toTs) logs.push({ date: toLocalDate(ts), type: 'sale', owner: log.user_username || 'Unknown', ts, cost: Math.abs(log.cost ?? 1) });
        }
        if (stop) break;
      } catch { break; }
    }
    for (let p = 1; p <= 500; p++) {
      try {
        const r = await apiCall({ action: 'fetch_extend_logs', page: p });
        if (!r.results?.length) break;
        let stop = false;
        for (const log of r.results) {
          const ts = log.created_at || 0;
          if (ts < fromTs) { stop = true; break; }
          if (ts <= toTs) logs.push({ date: toLocalDate(ts), type: 'renewal', owner: log.user_username || 'Unknown', ts, cost: Math.abs(log.cost ?? 1) });
        }
        if (stop) break;
      } catch { break; }
    }
    setPeriodLogs(logs);
  }, []);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    setSyncProgress({ current: 0, total: 0, status: 'Carregando informações do painel...' });
    try {
      const info = await apiCall({ action: 'info' });
      setMasterInfo(info.master);
      setResellersInfo(info.resellers || []);
      setApiSummary({ 
        total_sales: info.total_sales_all_time || 0,
        total_trials: info.total_trials_all_time || 0
      });
      setSalesLines([]);
      setTrialLines([]);
      setTodayStats({ tests: 0, sales: 0, renewals: 0, salesByOwner: {}, renewalsByOwner: {}, loaded: false });
      setPeriodLogs([]);
      setDetailsLoaded(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('Erro ao carregar resumo:', e);
      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  // Função de refresh manual — corrige o problema do .then() em undefined
  const handleRefresh = useCallback(async () => {
    if (refreshing || loading || detailsLoading) return;
    setRefreshing(true);
    loadBusy.current = false; // Desbloqueia em caso de travamento anterior
    try {
      await loadAllData();
      await Promise.all([
        fetchTodayStats(),
        fetchPeriodLogs(startDate, endDate),
      ]);
    } catch (e) {
      console.error('Erro ao carregar dados:', e);
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, loading, detailsLoading, loadAllData, fetchTodayStats, fetchPeriodLogs, startDate, endDate]);

  // Refetch period logs quando datas mudam (só após carga inicial, sem race)
  useEffect(() => {
    if (loading || !detailsLoaded) return;
    fetchPeriodLogs(startDate, endDate);
  }, [startDate, endDate, loading, detailsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Refetch today stats quando viewFilter mudar (para filtrar corretamente)
  useEffect(() => {
    if (loading || !detailsLoaded) return;
    fetchTodayStats();
  }, [viewFilter, loading, detailsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps


  // Compute metrics using shared utility — SEM todayStats na dep (evita re-render durante fetch)
  const data = useMemo(() => {
    if (!masterInfo) return null;
    const metrics = computeMetrics(salesLines, trialLines, masterInfo, resellersInfo, viewFilter, startDate, endDate, planDays);
    return {
      ...metrics,
      credits: masterInfo.credits ?? 0,
      gestor_revenue: (metrics.sales + metrics.renewals) * ticketMedio,
      total_sales_loaded: salesLines.length,
      total_trials_loaded: trialLines.length,
      renewal_conversion: metrics.renewal_rate,
      avg_client_time: 0,
      renewals_by_day: metrics.renewals_per_day,
    };
  }, [salesLines, trialLines, masterInfo, resellersInfo, viewFilter, startDate, endDate, ticketMedio, planDays]);

  const resellerOptions = useMemo(() => {
    const names = new Set<string>(data?.all_resellers || []);
    if (masterInfo?.username) names.add(masterInfo.username);
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
  }, [data, masterInfo]);

  const handleResellerSearch = useCallback(async () => {
    const q = resellerQuery.trim();
    if (!q) {
      setViewFilter('all');
      return;
    }
    const lowerQ = q.toLowerCase();
    if (masterInfo?.username && masterInfo.username.toLowerCase() === lowerQ) {
      setViewFilter('master');
      if (!detailsLoaded && !loading && !detailsLoading) {
        await loadAllData();
      }
      return;
    }
    if (!data?.all_resellers?.length) return;
    const exact = data.all_resellers.find(r => r.toLowerCase() === lowerQ);
    if (exact) {
      setViewFilter(exact);
      return;
    }
    const partial = data.all_resellers.find(r => r.toLowerCase().includes(lowerQ));
    if (partial) {
      setViewFilter(partial);
      return;
    }
    if (masterInfo?.username && masterInfo.username.toLowerCase().includes(lowerQ)) {
      setViewFilter('master');
      if (!detailsLoaded && !loading && !detailsLoading) {
        await loadAllData();
      }
      return;
    }
    // Se não encontrou, mantém o filtro original para evitar aplicar um filtro inválido.
  }, [data, resellerQuery, masterInfo, detailsLoaded, loading, detailsLoading, loadAllData]);

  useEffect(() => {
    if (!data) return;
    if (viewFilter === 'all' || viewFilter === 'master' || viewFilter === 'resellers') {
      setResellerQuery('');
      return;
    }
    setResellerQuery(viewFilter);
  }, [viewFilter, data]);

  useEffect(() => {
    const isMasterOrReseller = viewFilter === 'master' || (viewFilter !== 'all' && viewFilter !== 'resellers');
    if (!isMasterOrReseller) return;
    if (detailsLoaded || loading || detailsLoading) return;
    if (!masterInfo) return;
    loadAllData();
  }, [viewFilter, detailsLoaded, loading, detailsLoading, loadAllData, masterInfo]);

  // Agrupa vendas por origem (campo notes: "Bot 2 | Via API", "Site", etc.)
  const salesByOrigin = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of salesLines) {
      const origin = (line.src && line.src.trim()) ? line.src.trim() : 'Sem nota';
      map[origin] = (map[origin] || 0) + 1;
    }
    return Object.entries(map)
      .map(([name, sales]) => ({ name, sales }))
      .sort((a, b) => b.sales - a.sales);
  }, [salesLines]);

  /* Lista de origens únicas para o select */
  const originOptions = useMemo(() => salesByOrigin.map(r => r.name), [salesByOrigin]);

  /* salesByOrigin com filtro de bot + data de criação */
  const salesByOriginFiltered = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of salesLines) {
      const origin = (line.src && line.src.trim()) ? line.src.trim() : 'Sem nota';
      if (originBot !== 'all' && origin !== originBot) continue;
      if (originDateIni || originDateFim) {
        const d = new Date(line.c * 1000);
        if (originDateIni && d < new Date(originDateIni + 'T00:00:00')) continue;
        if (originDateFim && d > new Date(originDateFim + 'T23:59:59')) continue;
      }
      map[origin] = (map[origin] || 0) + 1;
    }
    return Object.entries(map)
      .map(([name, sales]) => ({ name, sales }))
      .sort((a, b) => b.sales - a.sales);
  }, [salesLines, originBot, originDateIni, originDateFim]);

  const originFilteredTotal = useMemo(
    () => salesByOriginFiltered.reduce((s, r) => s + r.sales, 0),
    [salesByOriginFiltered]
  );

  // Override leve com dados reais de hoje — dependente de todayStats (rápido, sem computeMetrics)
  const derivedStats = useMemo(() => {
    if (!data) return null;
    const _d = new Date();
    const todayStr = `${_d.getFullYear()}-${String(_d.getMonth()+1).padStart(2,'0')}-${String(_d.getDate()).padStart(2,'0')}`;
    const realSales    = todayStats.loaded ? todayStats.sales    : data.sales;
    const realRenewals = todayStats.loaded ? todayStats.renewals : data.renewals;
    const gestor_revenue = (realSales + realRenewals) * ticketMedio;
    const sales_per_day = todayStats.loaded
      ? [...data.sales_per_day.filter((p: any) => p.date !== todayStr), { date: todayStr, sales: todayStats.sales }].sort((a: any, b: any) => a.date.localeCompare(b.date))
      : data.sales_per_day;
    const renewals_by_day = todayStats.loaded
      ? [...data.renewals_by_day.filter((p: any) => p.date !== todayStr), { date: todayStr, renewals: todayStats.renewals }].sort((a: any, b: any) => a.date.localeCompare(b.date))
      : data.renewals_by_day;
    return { ...data, gestor_revenue, sales_per_day, renewals_by_day };
  }, [data, todayStats, ticketMedio]);

  // Métricas de período via logs reais — filtradas por viewFilter (sem re-fetch)
  const logMetrics = useMemo(() => {
    if (!periodLogs.length || !masterInfo) return null;
    const mu = masterInfo.username || '';
    const filt = periodLogs.filter(l => {
      if (viewFilter === 'master')    return l.owner === mu || l.owner === `${mu} (Master)`;
      if (viewFilter === 'resellers') return l.owner !== mu && l.owner !== `${mu} (Master)`;
      if (viewFilter !== 'all')       return l.owner === viewFilter;
      return true;
    });
    const sales    = filt.filter(l => l.type === 'sale').length;
    const renewals = filt.filter(l => l.type === 'renewal').length;
    const sdMap: Record<string, number> = {};
    const rdMap: Record<string, number> = {};
    for (const l of filt) {
      if (l.type === 'sale')    sdMap[l.date] = (sdMap[l.date] || 0) + 1;
      if (l.type === 'renewal') rdMap[l.date] = (rdMap[l.date] || 0) + 1;
    }
    const allDates = new Set([...Object.keys(sdMap), ...Object.keys(rdMap)]);
    const salesPerDay    = Array.from(allDates).sort().map(d => ({ date: d, sales: sdMap[d] || 0 }));
    const renewalsByDay  = Array.from(allDates).sort().map(d => ({ date: d, renewals: rdMap[d] || 0 }));
    const gestor_revenue = (sales + renewals) * ticketMedio;
    const tests          = data?.tests ?? 0;
    const conv           = (tests + sales) > 0 ? ((sales / (tests + sales)) * 100).toFixed(1) : '0.0';
    const activeClients  = masterInfo?.active_lines_count ?? 0;
    const renRate        = activeClients > 0 ? ((renewals / activeClients) * 100).toFixed(1) : '0.0';
    // Custo de créditos por transação
    const creditCost = filt.reduce((acc, l) => {
      const isMaster = l.owner === mu || l.owner === `${mu} (Master)`;
      return acc + l.cost * (isMaster ? custoCreditoMaster : custoCreditoReseller);
    }, 0);
    return { sales, renewals, salesPerDay, renewalsByDay, gestor_revenue, conv, renRate, creditCost };
  }, [periodLogs, viewFilter, masterInfo, ticketMedio, custoCreditoMaster, custoCreditoReseller, data]);

  const totalTraffic = useMemo(() => {
    const mu = masterInfo?.username || '';
    // Regra: o lançamento é feito no dia seguinte (D+1), então a data real = e.date - 1 dia
    const shiftDate = (d: string) => {
      const dt = new Date(d + 'T12:00:00');
      dt.setDate(dt.getDate() - 1);
      return dt.toISOString().split('T')[0];
    };
    return (expenses || []).filter(e => {
      const realDate = shiftDate(e.date);
      if (realDate < startDate || realDate > endDate) return false;
      if (viewFilter === 'master')    return !e.user_id || e.user_id === mu || e.user_id === 'master';
      if (viewFilter === 'resellers') return !!e.user_id && e.user_id !== mu && e.user_id !== 'master';
      if (viewFilter !== 'all')       return e.user_id === viewFilter;
      return true;
    }).reduce((acc, curr) => acc + Number(curr.amount), 0);
  }, [expenses, viewFilter, startDate, endDate, masterInfo]);



  // Sempre consistente com os KPIs exibidos (evita discrepância com derivedStats/todayStats)
  const displaySales = detailsLoaded
    ? (logMetrics?.sales ?? data?.sales ?? 0)
    : (viewFilter === 'all'
      ? (logMetrics?.sales ?? apiSummary.total_sales)
      : 0);
  const displayRenewals = detailsLoaded
    ? (logMetrics?.renewals ?? data?.renewals ?? 0)
    : (viewFilter === 'all' ? (logMetrics?.renewals ?? 0) : 0);
  const displayTests = detailsLoaded
    ? (data?.tests ?? 0)
    : (viewFilter === 'all' ? apiSummary.total_trials : 0);
  const displayFaturamento = (displaySales + displayRenewals) * ticketMedio;
  const displayCreditCost = logMetrics?.creditCost ?? 0;

  // Altura responsiva dos gráficos
  const chartHeight = useMemo(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth < 768 ? 200 : 300;
    }
    return 300;
  }, []);

  const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#14b8a6', '#f43f5e', '#6366f1'];


  if (loading) {
    const pct = syncProgress.total > 0 ? Math.round((syncProgress.current / syncProgress.total) * 100) : 0;
    return (
      <div className="p-10 flex flex-col items-center justify-center gap-6 min-h-[60vh]">
        <div className="text-2xl font-bold">📊 Carregando Dashboard</div>
        <div className="w-96 h-4 bg-gray-800 rounded-full overflow-hidden">
          <div className="h-full bg-gradient-to-r from-blue-500 to-emerald-500 rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-sm text-muted-foreground animate-pulse">{syncProgress.status || 'Iniciando...'}</p>
        {syncProgress.total > 0 && <p className="text-xs text-muted-foreground">{pct}% completo</p>}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-10 flex flex-col items-center justify-center gap-6 min-h-[60vh]">
        <div className="text-2xl font-bold">⚠️ Nenhum dado carregado</div>
        <p className="text-sm text-muted-foreground">A API não retornou dados. Verifique a conexão e tente novamente.</p>
        <button onClick={loadAllData} className="h-9 px-5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium">
          <RefreshCw className="w-4 h-4" /> Recarregar
        </button>
      </div>
    );
  }



  return (
    <div className="p-2 sm:p-4 md:p-8 space-y-8 animate-in fade-in zoom-in duration-500">
      <div className="flex flex-col gap-4 border-b border-border/50 pb-6">
        <div>
          <h1 className="text-lg sm:text-2xl md:text-3xl font-bold tracking-tight">Dashboard Central</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Visão financeira e de vendas combinada.
            <span className="text-emerald-500 ml-2">
              {detailsLoaded ? `✅ ${salesLines.length} vendas + ${trialLines.length} testes carregados` : '⏳ Detalhes ainda não carregados'}
            </span>
          </p>
        </div>

        <div className="bg-card rounded-xl border border-border shadow-sm p-3 mt-2 xl:mt-0 w-full xl:w-auto">
          <div className="flex flex-wrap gap-3 items-end">
            {/* Visão */}
            <div className="flex flex-col gap-1 min-w-[160px] flex-1">
              <label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">Visão</label>
              <select className="h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-sm" value={viewFilter} onChange={e => setViewFilter(e.target.value)}>
                <option value="all">🌳 Toda a Árvore</option>
                <option value="master">👑 Apenas Master</option>
                <option value="resellers">👥 Revendedores</option>
                <option disabled>──────────────</option>
                {data?.all_resellers?.map(r => <option key={r} value={r}>👤 {r}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1 min-w-[220px]">
              <label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">Buscar Revenda</label>
              <div className="flex items-center gap-2">
                <input
                  list="dashboard-resellers"
                  value={resellerQuery}
                  onChange={e => setResellerQuery(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleResellerSearch()}
                  placeholder="Digite nome do revendedor"
                  className="h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-sm"
                />
                <button
                  type="button"
                  onClick={handleResellerSearch}
                  className="h-9 rounded-md bg-blue-600 hover:bg-blue-500 text-white px-3 text-sm"
                >
                  Buscar
                </button>
              </div>
              <datalist id="dashboard-resellers">
                {resellerOptions.map(r => <option key={r} value={r} />)}
              </datalist>
            </div>
            {/* Período */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">De</label>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 py-1 text-sm text-white" />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">Até</label>
              <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 py-1 text-sm text-white" />
            </div>
            {/* Ticket */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-blue-400 tracking-wider flex items-center gap-1">
                Ticket (R$)
                {ticketCalculado !== null && (
                  <span className="text-[9px] font-normal text-emerald-400 normal-case tracking-normal">● auto</span>
                )}
              </label>
              <input
                type="number"
                value={ticketMedio}
                onChange={e => setTicketMedio(Number(e.target.value))}
                title={ticketCalculado !== null ? `Calculado dos seus dados: R$ ${ticketCalculado.toFixed(2)}` : 'Informe o ticket médio manualmente'}
                className="h-9 w-24 rounded-md border border-blue-500/30 bg-blue-500/5 px-2 py-1 text-sm text-white"
              />
            </div>
            {/* Custo crédito master */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-orange-400 tracking-wider">Custo/créd (R$)</label>
              <input type="number" step="0.01" value={custoCreditoMaster} onChange={e => setCustoCreditoMaster(Number(e.target.value))} title="Seu custo por crédito (master)" className="h-9 w-24 rounded-md border border-orange-500/30 bg-orange-500/5 px-2 py-1 text-sm text-white" />
            </div>
            {/* Plano */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-purple-400 tracking-wider">Plano (dias)</label>
              <input type="number" min={1} max={90} value={planDays} onChange={e => setPlanDays(Math.max(1, Number(e.target.value)))} className="h-9 w-24 rounded-md border border-purple-500/30 bg-purple-500/5 px-2 py-1 text-sm text-white" />
            </div>
            {/* Reload */}
            <button
              onClick={handleRefresh}
              disabled={refreshing || loading || detailsLoading}
              className="h-9 px-4 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-all flex items-center gap-2 shadow-md shadow-blue-900/30"
              title={detailsLoaded ? 'Recarregar todos os dados' : 'Carregar dados completos'}
            >
              <RefreshCw className={`w-4 h-4 ${(refreshing || detailsLoading) ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">
                {detailsLoaded ? (refreshing ? 'Atualizando...' : 'Atualizar') : (detailsLoading ? 'Carregando...' : 'Carregar detalhes')}
              </span>
            </button>
            {!detailsLoaded && !loading && (
              <div className="text-xs text-muted-foreground">Os detalhes de vendas/testes serão buscados somente quando você clicar em "Carregar detalhes".</div>
            )}
          </div>
        </div>
      </div>

      {/* ── Cards de HOJE (dados reais via logs) ── */}
      {todayStats.loaded && (
        <div className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">📅 Hoje — Dados Reais (via logs do painel)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <DCard title="Testes Hoje" value={todayStats.tests.toLocaleString()} accent="#8b5cf6" />
            <DCard title="Vendas Hoje" value={todayStats.sales.toLocaleString()} accent="#10b981" />
            <DCard title="Renovações Hoje" value={todayStats.renewals.toLocaleString()} accent="#3b82f6" />
          </div>
        </div>
      )}

      {/* Próximas Renovações - Card Premium */}
      {salesLines.length > 0 && (() => {
        const renewalMap = getUpcomingRenewals(salesLines, planDays, 30);
        const upcomingRenewals = formatUpcomingRenewals(renewalMap);
        return (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-gradient-to-br from-purple-950/30 to-background p-6 shadow-sm hover:shadow-lg transition-all">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <RefreshCw className="w-5 h-5 text-purple-400" />
                  <span>Próximas Renovações (30 dias)</span>
                </h2>
                <div className="flex items-center gap-3">
                  <div className="text-3xl font-bold text-purple-400">{upcomingRenewals.next30days}</div>
                  <button
                    onClick={handleRefresh}
                    disabled={refreshing || loading}
                    className="h-8 w-8 rounded-lg bg-purple-600/20 hover:bg-purple-600/40 disabled:opacity-40 disabled:cursor-not-allowed text-purple-300 transition-all flex items-center justify-center border border-purple-500/30"
                    title="Atualizar dados de renovações"
                  >
                    <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Grid de Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3">
                  <div className="text-xs text-muted-foreground font-semibold mb-1">HOJE</div>
                  <div className="text-2xl font-bold text-red-400">{upcomingRenewals.today}</div>
                </div>
                <div className="rounded-lg border border-orange-500/30 bg-orange-500/10 p-3">
                  <div className="text-xs text-muted-foreground font-semibold mb-1">AMANHÃ</div>
                  <div className="text-2xl font-bold text-orange-400">{upcomingRenewals.tomorrow}</div>
                </div>
                <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3">
                  <div className="text-xs text-muted-foreground font-semibold mb-1">PRÓX. 7 DIAS</div>
                  <div className="text-2xl font-bold text-yellow-400">{upcomingRenewals.next7days}</div>
                </div>
                <div className="rounded-lg border border-purple-500/30 bg-purple-500/10 p-3">
                  <div className="text-xs text-muted-foreground font-semibold mb-1">PRÓX. 30 DIAS</div>
                  <div className="text-2xl font-bold text-purple-400">{upcomingRenewals.next30days}</div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        <DCard title="Ativos Totais" value={data.active_clients.toLocaleString()} accent="#f59e0b" />
        <DCard title="Vendas Novas (Período)" value={displaySales.toLocaleString()} accent="#10b981" />
        <DCard title="Testes (Período)" value={displayTests.toLocaleString()} accent="#8b5cf6" />
        <DCard title="Renovações (Período)" value={(logMetrics?.renewals ?? data?.renewals ?? 0).toLocaleString()} accent="#3b82f6" />
        <DCard title="Clientes Únicos" value={data.unique_clients.toLocaleString()} accent="#a855f7" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
        <DCard title="Conv. (Teste→Venda)" value={`${logMetrics?.conv ?? data.sales_conversion}%`} accent="#22c55e" />
        <DCard title="Taxa de Renovação" value={`${logMetrics?.renRate ?? data.renewal_conversion}%`} accent="#0ea5e9" />
        <DCard title="Faturamento (Período)" value={`R$ ${(displayFaturamento).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`} accent="#14b8a6" className="bg-gradient-to-br from-emerald-950/50 to-background border-emerald-900/50" />
        <DCard title="Tráfego Pago" value={`R$ ${totalTraffic.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`} accent="#ef4444" className="border-red-900/30 bg-red-950/20" />
        <DCard title="Créditos (R$)" value={`R$ ${displayCreditCost.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`} accent="#f59e0b" className="border-yellow-900/30 bg-yellow-950/20" />
        {(() => {
          const liquido = displayFaturamento - totalTraffic - displayCreditCost;
          const isNeg   = liquido < 0;
          return (
            <DCard
              title="Faturamento Líquido"
              value={`${isNeg ? '▼ ' : ''}R$ ${liquido.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
              accent={isNeg ? '#ef4444' : '#22c55e'}
              className={isNeg
                ? 'bg-gradient-to-br from-red-950/50 to-background border-red-900/50'
                : 'bg-gradient-to-br from-emerald-950/50 to-background border-emerald-900/50'}
            />
          );
        })()}
      </div>



      {/* Gráfico de Renovações Próximas */}
      {salesLines.length > 0 && (
        <ChartCard title="Renovações Previstas (Próximos 30 dias)">
          <ResponsiveContainer width="100%" height={chartHeight}>
            <BarChart data={getUpcomingRenewalsChartData(salesLines, planDays, 30)}>
              <CartesianGrid strokeDasharray="3 3" stroke="#333" vertical={false} />
              <XAxis dataKey="date" stroke="#888" tick={{ fontSize: 12 }} />
              <YAxis stroke="#888" tick={{ fontSize: 12 }} />
              <Tooltip contentStyle={{ backgroundColor: '#111', borderColor: '#333' }} cursor={{ fill: 'rgba(255,255,255,0.05)' }} />
              <Bar dataKey="renewals" name="Clientes para Renovar" fill="#a855f7" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <ChartCard title="Evolução de Vendas Novas (Período)">
          <ResponsiveContainer width="100%" height={chartHeight}>
            <LineChart data={logMetrics?.salesPerDay ?? (derivedStats ?? data).sales_per_day}>
              <CartesianGrid strokeDasharray="3 3" stroke="#333" />
              <XAxis dataKey="date" stroke="#888" tick={{ fontSize: 12 }} />
              <YAxis stroke="#888" tick={{ fontSize: 12 }} />
              <Tooltip contentStyle={{ backgroundColor: '#111', borderColor: '#333' }} />
              <Line type="monotone" dataKey="sales" name="Vendas Novas" stroke="#10b981" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 8 }} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Renovações por Dia (Período)">
          <ResponsiveContainer width="100%" height={chartHeight}>
            <BarChart data={logMetrics?.renewalsByDay ?? (derivedStats ?? data).renewals_by_day}>
              <CartesianGrid strokeDasharray="3 3" stroke="#333" vertical={false} />
              <XAxis dataKey="date" stroke="#888" tick={{ fontSize: 12 }} />
              <YAxis stroke="#888" tick={{ fontSize: 12 }} />
              <Tooltip contentStyle={{ backgroundColor: '#111', borderColor: '#333' }} cursor={{ fill: 'rgba(255,255,255,0.05)' }} />
              <Bar dataKey="renewals" name="Renovações" fill="#3b82f6" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <ChartCard title={todayStats.loaded ? "Volume de Vendas por Revendedor (Hoje)" : "Volume de Vendas por Revendedor (Período)"}>
          <ResponsiveContainer width="100%" height={chartHeight}>
            <BarChart
              data={todayStats.loaded
                ? Object.entries(todayStats.salesByOwner)
                    .map(([name, sales]) => ({ name, sales }))
                    .sort((a, b) => b.sales - a.sales)
                : data.sales_by_reseller}
              layout="vertical" margin={{ left: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#333" horizontal={true} vertical={false} />
              <XAxis type="number" stroke="#888" />
              <YAxis dataKey="name" type="category" stroke="#888" tick={{ fontSize: 12 }} width={120} />
              <Tooltip contentStyle={{ backgroundColor: '#111', borderColor: '#333' }} cursor={{ fill: 'rgba(255,255,255,0.05)' }} />
              <Bar dataKey="sales" name="Vendas" radius={[0, 4, 4, 0]}>
                {(todayStats.loaded
                  ? Object.entries(todayStats.salesByOwner).map(([name, sales]) => ({ name, sales })).sort((a, b) => b.sales - a.sales)
                  : data.sales_by_reseller
                ).map((_: any, i: number) => <Cell key={`cell-${i}`} fill={COLORS[i % COLORS.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Ranking e Créditos por Revendedor">
          <div className="overflow-x-auto scrollbar-thin scrollbar-thumb-gray-600 h-[250px] md:h-[300px]">
            <table className="w-full text-sm text-left">
              <thead className="text-[10px] uppercase bg-black/40 text-muted-foreground sticky top-0 border-b border-border">
                <tr>
                  <th className="px-4 py-3">Revendedor</th>
                  <th className="px-4 py-3">Vendas</th>
                  <th className="px-4 py-3">Renovações</th>
                  <th className="px-4 py-3 text-right">Créditos</th>
                </tr>
              </thead>
              <tbody>
                {data.sales_by_reseller.map((r: any, i: number) => {
                  // Lookup de nome: tenta r.name, depois sem sufixo ' (Master)'
                  const nameKey = r.name as string;
                  const nameNoSuffix = nameKey.replace(/\s*\(Master\)\s*/i,'').trim();
                  const todaySales    = todayStats.loaded ? (todayStats.salesByOwner[nameKey]    ?? todayStats.salesByOwner[nameNoSuffix]    ?? 0) : null;
                  const todayRenewals = todayStats.loaded ? (todayStats.renewalsByOwner[nameKey] ?? todayStats.renewalsByOwner[nameNoSuffix] ?? 0) : null;
                  return (
                  <tr key={r.name} className="border-b border-border/50 hover:bg-white/5 transition-colors">
                    <td className="px-4 py-3 font-medium flex items-center gap-2">
                      <div className="w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }}>{i + 1}</div>
                      <span className="truncate max-w-[120px]" title={r.name}>{r.name}</span>
                    </td>
                    <td className="px-4 py-3 text-emerald-400 font-bold">{todaySales ?? r.sales}</td>
                    <td className="px-4 py-3 text-blue-400 font-bold">{todayRenewals ?? r.renewals}</td>
                    <td className="px-4 py-3 text-right font-mono">{r.credits?.toFixed(2) || '0.00'}</td>
                  </tr>
                  );
                })}
                {data.sales_by_reseller.length === 0 && (
                  <tr><td colSpan={4} className="text-center py-8 text-muted-foreground">Nenhuma venda no período.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </ChartCard>
      </div>

      {/* Vendas por Origem (notes: "Bot 2 | Via API", "Site", etc.) */}
      {salesByOrigin.length > 0 && (
        <ChartCard title="📌 Vendas por Origem (Bot / Site / Manual)">
          {/* Filtros */}
          <div className="flex flex-wrap items-center gap-3 mb-4 pb-4 border-b border-border/30">
            {/* Select de origem */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap">Origem:</span>
              <select
                value={originBot}
                onChange={e => setOriginBot(e.target.value)}
                className="h-8 px-2 rounded-lg border border-input bg-background text-xs text-white"
              >
                <option value="all">Todas</option>
                {originOptions.map(o => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
            </div>
            {/* Filtro de data */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap">Criação:</span>
              <input
                type="date"
                value={originDateIni}
                onChange={e => setOriginDateIni(e.target.value)}
                className="h-8 px-2 rounded-lg border border-input bg-background text-xs text-white"
              />
              <span className="text-[11px] text-muted-foreground">até</span>
              <input
                type="date"
                value={originDateFim}
                onChange={e => setOriginDateFim(e.target.value)}
                className="h-8 px-2 rounded-lg border border-input bg-background text-xs text-white"
              />
              {(originDateIni || originDateFim || originBot !== 'all') && (
                <button
                  onClick={() => { setOriginBot('all'); setOriginDateIni(''); setOriginDateFim(''); }}
                  className="h-8 px-2.5 rounded-lg border border-border text-[11px] text-muted-foreground hover:text-white hover:border-zinc-500 transition-colors"
                >
                  Limpar
                </button>
              )}
            </div>
            <span className="ml-auto text-xs text-muted-foreground">
              {originFilteredTotal.toLocaleString()} venda{originFilteredTotal !== 1 ? 's' : ''}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={salesByOriginFiltered} layout="vertical" margin={{ left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#333" horizontal={true} vertical={false} />
                <XAxis type="number" stroke="#888" tick={{ fontSize: 12 }} />
                <YAxis dataKey="name" type="category" stroke="#888" tick={{ fontSize: 11 }} width={160} />
                <Tooltip contentStyle={{ backgroundColor: '#111', borderColor: '#333' }} cursor={{ fill: 'rgba(255,255,255,0.05)' }} />
                <Bar dataKey="sales" name="Vendas" radius={[0, 4, 4, 0]}>
                  {salesByOriginFiltered.map((_: any, i: number) => <Cell key={`origin-${i}`} fill={COLORS[i % COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <div className="overflow-x-auto scrollbar-thin scrollbar-thumb-gray-600">
              <table className="w-full text-sm text-left">
                <thead className="text-[10px] uppercase bg-black/40 text-muted-foreground border-b border-border">
                  <tr>
                    <th className="px-3 py-2">Origem</th>
                    <th className="px-3 py-2 text-right">Vendas</th>
                    <th className="px-3 py-2 text-right">%</th>
                  </tr>
                </thead>
                <tbody>
                  {salesByOriginFiltered.map((r, i) => (
                    <tr key={r.name} className="border-b border-border/50 hover:bg-white/5">
                      <td className="px-3 py-2 flex items-center gap-2">
                        <div className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                        <span className="truncate max-w-[200px]" title={r.name}>{r.name}</span>
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-emerald-400">{r.sales}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">
                        {originFilteredTotal > 0 ? ((r.sales / originFilteredTotal) * 100).toFixed(1) : '0.0'}%
                      </td>
                    </tr>
                  ))}
                  {salesByOriginFiltered.length === 0 && (
                    <tr><td colSpan={3} className="text-center py-6 text-muted-foreground text-xs">Nenhuma venda no filtro selecionado.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </ChartCard>
      )}
    </div>
  );
}

function DCard({ title, value, accent, className }: { title: string; value: string | number; accent: string; className?: string }) {
  return (
    <div className={`relative overflow-hidden rounded-xl border border-border bg-card p-6 shadow-sm hover:shadow-md transition-all group ${className || ''}`}>
      <div className="absolute top-0 right-0 w-32 h-32 opacity-10 rounded-full blur-2xl -mr-10 -mt-10 transition-opacity group-hover:opacity-20" style={{ backgroundColor: accent }} />
      <div className="text-sm font-medium text-muted-foreground mb-2 relative z-10">{title}</div>
      <div className="text-3xl font-bold tracking-tight relative z-10">{value}</div>
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
      <h3 className="text-lg font-semibold mb-6">{title}</h3>
      {children}
    </div>
  );
}