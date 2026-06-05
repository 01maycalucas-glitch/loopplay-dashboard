import { useEffect, useState, useMemo, useCallback } from "react";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, Cell
} from "recharts";
import { CompactLine, MasterInfo } from "@/utils/thebestMetrics";
import { apiCall } from "@/lib/api";

interface DCardProps {
  title: string;
  value: string | number;
  accent?: string;
  className?: string;
}

function DCard({ title, value, accent = "#3b82f6", className }: DCardProps) {
  return (
    <div className={`relative overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm hover:shadow-md transition-all group ${className || ""}`}>
      <div className="absolute top-0 right-0 w-28 h-28 opacity-10 rounded-full blur-2xl -mr-8 -mt-8 group-hover:opacity-20 transition-opacity" style={{ backgroundColor: accent }} />
      <div className="text-xs font-medium text-muted-foreground mb-1 relative z-10">{title}</div>
      <div className="text-2xl font-bold tracking-tight relative z-10">{value}</div>
    </div>
  );
}

const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4"];

export default function AgentsPage() {
  const [salesLines, setSalesLines] = useState<CompactLine[]>([]);
  const [masterInfo, setMasterInfo] = useState<MasterInfo | null>(null);
  const [resellersInfo, setResellersInfo] = useState<{ id: number; user_id: number | null; username: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState({ current: 0, total: 0, msg: "" });

  // Filters
  const [selectedAgent, setSelectedAgent] = useState("all");
  const [agentQuery, setAgentQuery] = useState("");
  const [ticketMedio, setTicketMedio] = useState(33);

  const handleAgentSearch = useCallback(() => {
    const q = agentQuery.trim().toLowerCase();
    if (!q) {
      setSelectedAgent('all');
      return;
    }
    const exact = resellersInfo.find((r) => r.username.toLowerCase() === q);
    if (exact) {
      setSelectedAgent(exact.username);
      return;
    }
    const partial = resellersInfo.find((r) => r.username.toLowerCase().includes(q));
    if (partial) {
      setSelectedAgent(partial.username);
      return;
    }
  }, [agentQuery, resellersInfo]);

  useEffect(() => {
    if (selectedAgent === 'all' || selectedAgent === 'master' || selectedAgent === 'resellers') {
      setAgentQuery('');
      return;
    }
    setAgentQuery(selectedAgent);
  }, [selectedAgent]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setProgress({ current: 0, total: 0, msg: "Carregando informações do painel..." });
    try {
      const info = await apiCall({ action: "info" });
      setMasterInfo(info.master);
      setResellersInfo((info.resellers || []).map((r: any) => ({
        id: r.id,
        user_id: r.user_id ?? null,
        username: r.username,
      })));

      const totalPages = info.total_sales_pages || 69;
      const CHUNK = 40;
      const chunks = Math.ceil(totalPages / CHUNK);
      setProgress({ current: 0, total: chunks, msg: `Baixando ${info.total_sales_all_time} vendas...` });

      const acc: CompactLine[] = [];
      for (let i = 0; i < chunks; i++) {
        try {
          const r = await apiCall({
            action: "fetch_sales",
            page_from: i * CHUNK + 1,
            page_to: Math.min((i + 1) * CHUNK, totalPages),
          });
          if (r.lines?.length) acc.push(...r.lines);
        } catch { /* skip */ }
        setProgress({ current: i + 1, total: chunks, msg: `${acc.length} vendas carregadas...` });
      }
      setSalesLines(acc);
    } catch (e) {
      console.error(e);
      setProgress({ current: 0, total: 0, msg: "Erro ao carregar." });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadAll();
  }, []);

  // Filtrar linhas por agente selecionado
  const filteredLines = useMemo(() => {
    if (!masterInfo || !salesLines.length) return [];
    if (selectedAgent === "all") return salesLines;
    if (selectedAgent === "master") return salesLines.filter((l) => l.uid === masterInfo.id);
    if (selectedAgent === "resellers") return salesLines.filter((l) => l.uid !== masterInfo.id);

    // Agente específico
    const targetAgent = resellersInfo.find((r) => r.username === selectedAgent);
    if (targetAgent?.user_id) return salesLines.filter((l) => l.uid === targetAgent.user_id);
    return salesLines;
  }, [salesLines, selectedAgent, masterInfo, resellersInfo]);

  // Agrupar por origem (canal/bot)
  const channelPerformance = useMemo(() => {
    const map: Record<string, { name: string; sales: number; revenue: number }> = {};
    for (const line of filteredLines) {
      const channel = (line.src && line.src.trim()) ? line.src.trim() : "Sem nota";
      if (!map[channel]) map[channel] = { name: channel, sales: 0, revenue: 0 };
      map[channel].sales++;
      map[channel].revenue += ticketMedio;
    }
    return Object.values(map).sort((a, b) => b.sales - a.sales);
  }, [filteredLines, ticketMedio]);

  // Métricas agregadas
  const agentMetrics = useMemo(() => {
    const totalSales = filteredLines.length;
    const totalRevenue = totalSales * ticketMedio;
    const topChannel = channelPerformance[0];

    return {
      totalSales,
      totalRevenue,
      topChannel: topChannel?.name || "—",
      topChannelSales: topChannel?.sales || 0,
      avgPerChannel: channelPerformance.length > 0 ? Math.round(totalSales / channelPerformance.length) : 0,
    };
  }, [filteredLines, ticketMedio, channelPerformance]);

  // Últimas vendas
  const latestSales = useMemo(() => {
    return filteredLines.slice(-10).reverse().map((line) => ({
      date: new Date(line.c * 1000).toLocaleDateString("pt-BR"),
      client: line.u || `#${line.id}`,
      phone: line.p || "—",
      origin: (line.src && line.src.trim()) ? line.src.trim() : "Sem nota",
      status: line.s,
    }));
  }, [filteredLines]);

  if (loading) {
    const pct = progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;
    return (
      <div className="p-10 flex flex-col items-center justify-center gap-6 min-h-[60vh]">
        <div className="text-2xl font-bold">🔄 Carregando Dados dos Agentes</div>
        <div className="w-96 h-4 bg-gray-800 rounded-full overflow-hidden">
          <div className="h-full bg-gradient-to-r from-emerald-500 to-blue-500 rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-sm text-muted-foreground animate-pulse">{progress.msg || "Iniciando..."}</p>
        {progress.total > 0 && <p className="text-xs text-muted-foreground">{pct}% completo</p>}
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-8 animate-in fade-in zoom-in duration-500">
      {/* Header com Filtro */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-border/50 pb-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">👥 Performance dos Agentes</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Visualize vendas, renovações e performance por canal de cada agente
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3 bg-card p-3 rounded-xl border border-border shadow-sm">
          <div className="space-y-1 min-w-[240px]">
            <label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">Agente</label>
            <select
              value={selectedAgent}
              onChange={(e) => setSelectedAgent(e.target.value)}
              className="flex h-9 min-w-[200px] rounded-md border border-input bg-background px-3 py-1 text-sm"
            >
              <option value="all">🌳 Todos (Global)</option>
              <option value="master">👑 Master (Apenas Meu)</option>
              <option value="resellers">👥 Revendedores</option>
              <option disabled>──────</option>
              {resellersInfo.map((r) => (
                <option key={r.username} value={r.username}>
                  👤 {r.username}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1 min-w-[260px]">
            <label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">Buscar Revenda</label>
            <div className="flex gap-2">
              <input
                list="agent-resellers"
                type="text"
                value={agentQuery}
                onChange={(e) => setAgentQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAgentSearch()}
                placeholder="Digite nome da revenda"
                className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              />
              <button
                type="button"
                onClick={handleAgentSearch}
                className="h-9 rounded-md bg-blue-600 hover:bg-blue-700 text-white px-3 text-sm"
              >Buscar</button>
            </div>
            <datalist id="agent-resellers">
              {resellersInfo.map((r) => <option key={r.username} value={r.username} />)}
            </datalist>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-bold uppercase text-blue-400 tracking-wider">Ticket (R$)</label>
            <input
              type="number"
              value={ticketMedio}
              onChange={(e) => setTicketMedio(Number(e.target.value))}
              className="flex h-9 w-[70px] rounded-md border border-blue-500/30 bg-blue-500/5 px-3 py-1 text-sm text-white"
            />
          </div>
          <button
            onClick={loadAll}
            className="h-9 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors"
          >
            🔄 Recarregar
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <DCard title="Total de Vendas" value={agentMetrics.totalSales.toLocaleString()} accent="#10b981" />
        <DCard title="Faturamento" value={`R$ ${agentMetrics.totalRevenue.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`} accent="#14b8a6" className="bg-gradient-to-br from-emerald-950/50 to-background border-emerald-900/50" />
        <DCard title="Melhor Canal" value={agentMetrics.topChannel} accent="#f59e0b" />
        <DCard title="Vendas/Canal" value={agentMetrics.avgPerChannel.toLocaleString()} accent="#3b82f6" />
      </div>

      {/* Performance por Canal */}
      {channelPerformance.length > 0 && (
        <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-border">
            <h2 className="text-lg font-semibold">📊 Performance por Canal / Bot</h2>
          </div>

          <div className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Gráfico */}
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={channelPerformance} layout="vertical" margin={{ left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#333" horizontal={true} vertical={false} />
                <XAxis type="number" stroke="#888" tick={{ fontSize: 12 }} />
                <YAxis dataKey="name" type="category" stroke="#888" tick={{ fontSize: 11 }} width={150} />
                <Tooltip contentStyle={{ backgroundColor: "#111", borderColor: "#333" }} cursor={{ fill: "rgba(255,255,255,0.05)" }} />
                <Bar dataKey="sales" name="Vendas" radius={[0, 4, 4, 0]}>
                  {channelPerformance.map((_: any, i: number) => (
                    <Cell key={`channel-${i}`} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>

            {/* Tabela */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase bg-black/40 text-muted-foreground border-b border-border">
                  <tr>
                    <th className="px-3 py-2">Canal</th>
                    <th className="px-3 py-2 text-right">Vendas</th>
                    <th className="px-3 py-2 text-right">%</th>
                    <th className="px-3 py-2 text-right">Faturamento</th>
                  </tr>
                </thead>
                <tbody>
                  {channelPerformance.map((r, i) => (
                    <tr key={r.name} className="border-b border-border/30 hover:bg-white/5">
                      <td className="px-3 py-2 flex items-center gap-2">
                        <div className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                        <span className="truncate max-w-[150px]" title={r.name}>
                          {r.name}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">{r.sales}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">
                        {agentMetrics.totalSales > 0 ? Math.round((r.sales / agentMetrics.totalSales) * 100) : 0}%
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-400 font-bold">
                        R$ {r.revenue.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Últimas Vendas */}
      {latestSales.length > 0 && (
        <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-border">
            <h2 className="text-lg font-semibold">📋 Últimas Vendas</h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase bg-black/40 text-muted-foreground border-b border-border sticky top-0">
                <tr>
                  <th className="px-4 py-3">Data</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Telefone</th>
                  <th className="px-4 py-3">Canal / Origem</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {latestSales.map((sale, idx) => (
                  <tr key={idx} className="border-b border-border/30 hover:bg-white/5 transition-colors">
                    <td className="px-4 py-2.5 font-medium tabular-nums text-sm">{sale.date}</td>
                    <td className="px-4 py-2.5 text-sm">{sale.client}</td>
                    <td className="px-4 py-2.5 text-sm font-mono text-muted-foreground">{sale.phone}</td>
                    <td className="px-4 py-2.5 text-sm">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 text-xs">
                        {sale.origin}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-sm">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                          sale.status === "active"
                            ? "bg-green-500/20 text-green-400"
                            : sale.status === "renewed"
                            ? "bg-blue-500/20 text-blue-400"
                            : "bg-red-500/20 text-red-400"
                        }`}
                      >
                        {sale.status === "active" ? "✓ Ativo" : sale.status === "renewed" ? "↻ Renovado" : "✗ Expirado"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {filteredLines.length === 0 && (
        <div className="text-center py-12 text-muted-foreground">
          <p className="text-lg">Nenhuma venda encontrada para este agente</p>
        </div>
      )}
    </div>
  );
}
