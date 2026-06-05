import { useState, useEffect, useMemo } from 'react';
import { RefreshCw, Download, Search, Users, CheckCircle2, XCircle, FlaskConical, Bot, Phone } from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiCall } from '@/lib/api';
import { CompactLine } from '@/utils/thebestMetrics';

const POR_PAGINA = 50;
type TaggedLine = CompactLine & { _tipo: 'sale' | 'trial' };

function fmt(tel: string) { return tel?.replace(/\D/g, '') || ''; }
function fmtBot(tel: string): string {
  const n = fmt(tel);
  if (!n) return '';
  let com55 = n.startsWith('55') ? n : '55' + n;
  if (com55.length < 12 || com55.length > 13) return '';
  const ddd = parseInt(com55.slice(2, 4), 10);
  if (ddd < 11 || ddd > 99) return '';
  return com55;
}

function badge(s: string, e: number) {
  const agora = Math.floor(Date.now() / 1000);
  const ativo = ['active', 'renewed'].includes(s) && e >= agora;
  if (ativo) return { label: 'active', cor: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' };
  if (s === 'trial') return { label: 'trial', cor: 'bg-purple-500/15 text-purple-400 border-purple-500/30' };
  return { label: 'expired', cor: 'bg-red-500/15 text-red-400 border-red-500/30' };
}

function SimNao({ v }: { v: boolean }) {
  return v
    ? <span className="inline-flex items-center justify-center w-7 h-5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">SIM</span>
    : <span className="inline-flex items-center justify-center w-7 h-5 rounded text-[10px] font-bold bg-zinc-500/15 text-zinc-500 border border-zinc-500/20">NÃO</span>;
}

export default function ClientsPage() {
  const [salesLines, setSalesLines]   = useState<CompactLine[]>([]);
  const [trialLines, setTrialLines]   = useState<CompactLine[]>([]);
  const [loading, setLoading]         = useState(false);
  const [pagina, setPagina]           = useState(1);

  // Filtros
  const [aba, setAba]     = useState<'todos' | 'ativos' | 'inativos' | 'testes'>('todos');
  const [busca, setBusca] = useState('');

  /* ── Carregamento ── */
  const loadAllData = async () => {
    setLoading(true);
    try {
      const meta = await apiCall({ action: 'info' });
      const sp = meta.total_sales_pages || 1;
      const tp = meta.total_trials_pages || 1;

      const salesProm = [];
      for (let i = 1; i <= Math.min(sp, 50); i += 5)
        salesProm.push(apiCall({ action: 'fetch_sales', page_from: i, page_to: Math.min(i + 4, sp) }));
      const salesRes = await Promise.allSettled(salesProm);
      setSalesLines(salesRes
        .filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled')
        .flatMap(r => r.value?.lines || []));

      const trialProm = [];
      for (let i = 1; i <= Math.min(tp, 50); i += 5)
        trialProm.push(apiCall({ action: 'fetch_trials', page_from: i, page_to: Math.min(i + 4, tp) }));
      const trialRes = await Promise.allSettled(trialProm);
      setTrialLines(trialRes
        .filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled')
        .flatMap(r => r.value?.lines || []));
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { loadAllData(); }, []);

  /* ── IDs de testes para lookup rápido ── */
  const trialIds = useMemo(() => new Set(trialLines.map(t => t.id)), [trialLines]);

  /* ── Todos os clientes combinados (sem duplicatas por id+tipo) ── */
  const todos = useMemo((): TaggedLine[] => {
    const agora = Math.floor(Date.now() / 1000);
    const sales  = salesLines.map(l => ({ ...l, _tipo: 'sale'  as const }));
    const trials = trialLines.map(l => ({ ...l, _tipo: 'trial' as const }));
    return [...sales, ...trials]
      .sort((a, b) => b.c - a.c)
      .filter(l => {
        if (aba === 'ativos')   return ['active','renewed'].includes(l.s) && l.e >= agora;
        if (aba === 'inativos') return !(['active','renewed'].includes(l.s) && l.e >= agora) && !trialIds.has(l.id);
        if (aba === 'testes')   return trialIds.has(l.id);
        return true;
      })
      .filter(l => {
        if (!busca) return true;
        const q = busca.toLowerCase();
        return (
          l.u?.toLowerCase().includes(q)  ||
          l.uu?.toLowerCase().includes(q) ||
          String(l.id).includes(q)        ||
          l.p?.includes(q)                ||
          l.src?.toLowerCase().includes(q)
        );
      });
  }, [salesLines, trialLines, aba, busca, trialIds]);

  /* ── Paginação ── */
  const totalPags = Math.max(1, Math.ceil(todos.length / POR_PAGINA));
  const pagina_real = Math.min(pagina, totalPags);
  const paginaAtual = todos.slice((pagina_real - 1) * POR_PAGINA, pagina_real * POR_PAGINA);

  const mudarAba = (nova: typeof aba) => { setAba(nova); setPagina(1); };
  const mudarBusca = (v: string) => { setBusca(v); setPagina(1); };

  /* ── Contadores ── */
  const agora = Math.floor(Date.now() / 1000);
  const counts = useMemo(() => {
    const all = [...salesLines, ...trialLines];
    return {
      total:    all.length,
      ativos:   all.filter(l => ['active','renewed'].includes(l.s) && l.e >= agora).length,
      inativos: all.filter(l => !(['active','renewed'].includes(l.s) && l.e >= agora) && !trialIds.has(l.id)).length,
      testes:   trialLines.length,
    };
  }, [salesLines, trialLines, trialIds, agora]);

  /* ── Export Excel completo ── */
  const exportarExcel = () => {
    const dtEx = (ts: number) => ts ? new Date(ts * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
    const dados = todos.map(l => ({
      'Nome':             l.uu || '',
      'ID':               l.id,
      'Login':            l.u  || '',
      'Telefone':         l.p  || '',
      'Status':           badge(l.s, l.e).label,
      'Testado':          trialIds.has(l.id) ? 'SIM' : 'NÃO',
      'Ativo':            ['active','renewed'].includes(l.s) && l.e >= agora ? 'SIM' : 'NÃO',
      'Data Criação':     dtEx(l.c),
      'Data Expiração':   dtEx(l.e),
      'Data Atualização': dtEx(l.w),
      'Lista M3u':        l.src || '',
    }));
    const ws = XLSX.utils.json_to_sheet(dados);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Clientes');
    ws['!cols'] = [{ wch: 18 },{ wch: 8 },{ wch: 22 },{ wch: 16 },{ wch: 10 },{ wch: 8 },{ wch: 18 },{ wch: 14 },{ wch: 14 },{ wch: 16 },{ wch: 40 }];
    XLSX.writeFile(wb, `clientes_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  /* ── Export BotConversa (todos os válidos filtrados) ── */
  const exportarBotConversa = () => {
    const validos = todos
      .filter(l => !!l.p && fmtBot(l.p) !== '')
      .map(l => ({ tel: fmtBot(l.p), nome: (l.u || '').trim() }));
    if (validos.length === 0) return;

    const LOTE = 200;
    const datStr = new Date().toISOString().slice(0, 10);
    const total = Math.ceil(validos.length / LOTE);

    for (let i = 0; i < total; i++) {
      const fatia = validos.slice(i * LOTE, (i + 1) * LOTE);
      const aoa: string[][] = [
        ['telefone', 'nome', 'etiquetas'],
        ...fatia.map(r => [r.tel, r.nome, 'Cliente']),
      ];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
      for (let row = 1; row <= range.e.r; row++) {
        const addr = XLSX.utils.encode_cell({ r: row, c: 0 });
        if (ws[addr]) { ws[addr].t = 's'; ws[addr].v = String(ws[addr].v); }
      }
      ws['!cols'] = [{ wch: 16 },{ wch: 26 },{ wch: 12 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Contatos');
      const sufixo = total > 1 ? `_parte${i+1}de${total}` : '';
      XLSX.writeFile(wb, `botconversa_clientes${sufixo}_${datStr}.xlsx`);
    }
  };

  const botValidos = useMemo(() => todos.filter(l => !!l.p && fmtBot(l.p) !== '').length, [todos]);

  /* ── Render ── */
  return (
    <div className="flex flex-col gap-6">

      {/* Header estilo FinDash */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-lg sm:text-2xl md:text-3xl font-bold tracking-tight flex items-center gap-2">
            <Users className="w-7 h-7 text-primary" />
            Clientes
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Consulte e exporte a lista completa de clientes
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={loadAllData}
            disabled={loading}
            className="h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 shadow-md shadow-blue-900/30"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{loading ? 'Buscando...' : 'Buscar Clientes'}</span>
          </button>
          <button
            onClick={exportarExcel}
            disabled={todos.length === 0 || loading}
            className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 shadow-md shadow-emerald-900/30"
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">Exportar Excel ({todos.length.toLocaleString()})</span>
            <span className="sm:hidden">Excel</span>
          </button>
          <button
            onClick={exportarBotConversa}
            disabled={botValidos === 0 || loading}
            className="h-9 px-3 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 shadow-md shadow-orange-900/30"
            title={`${botValidos} números válidos para BotConversa`}
          >
            <Bot className="w-4 h-4" />
            <span className="hidden sm:inline">BotConversa ({botValidos})</span>
            <span className="sm:hidden">Bot</span>
          </button>
        </div>
      </div>

      {/* Cards de resumo */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total', value: counts.total, cor: 'text-blue-400', bg: 'bg-blue-500/10', icon: <Users className="w-4 h-4 text-blue-400" /> },
          { label: 'Ativos', value: counts.ativos, cor: 'text-emerald-400', bg: 'bg-emerald-500/10', icon: <CheckCircle2 className="w-4 h-4 text-emerald-400" /> },
          { label: 'Inativos', value: counts.inativos, cor: 'text-red-400', bg: 'bg-red-500/10', icon: <XCircle className="w-4 h-4 text-red-400" /> },
          { label: 'Testes', value: counts.testes, cor: 'text-purple-400', bg: 'bg-purple-500/10', icon: <FlaskConical className="w-4 h-4 text-purple-400" /> },
        ].map(c => (
          <div key={c.label} className={`rounded-xl border border-border ${c.bg} p-4 flex items-center gap-3`}>
            <div className="w-8 h-8 rounded-lg bg-card flex items-center justify-center shrink-0">{c.icon}</div>
            <div>
              <p className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">{c.label}</p>
              <p className={`text-xl font-bold ${c.cor}`}>{c.value.toLocaleString()}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Filtros */}
      <div className="bg-card rounded-xl border border-border shadow-sm">
        {/* Abas */}
        <div className="flex items-center gap-1 p-3 border-b border-border/30 flex-wrap">
          {([
            { key: 'todos',    label: 'Todos',    count: counts.total },
            { key: 'ativos',   label: 'Ativos',   count: counts.ativos },
            { key: 'inativos', label: 'Inativos', count: counts.inativos },
            { key: 'testes',   label: 'Testes',   count: counts.testes },
          ] as const).map(t => (
            <button
              key={t.key}
              onClick={() => mudarAba(t.key)}
              className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-semibold border transition-all ${
                aba === t.key
                  ? 'bg-primary border-primary text-white'
                  : 'border-border text-muted-foreground hover:text-white hover:border-primary/40'
              }`}
            >
              {t.label}
              <span className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${aba === t.key ? 'bg-white/20' : 'bg-muted'}`}>
                {t.count.toLocaleString()}
              </span>
            </button>
          ))}

          {/* Busca */}
          <div className="flex-1 min-w-[200px] ml-auto">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                value={busca}
                onChange={e => mudarBusca(e.target.value)}
                placeholder="Buscar login, ID ou telefone..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-input bg-background text-sm text-white placeholder:text-muted-foreground"
              />
            </div>
          </div>
        </div>

        {/* Info paginação */}
        <div className="flex items-center justify-between px-4 py-2 text-xs text-muted-foreground border-b border-border/20">
          <span className="font-semibold text-white">{todos.length.toLocaleString()} CLIENTES ENCONTRADOS</span>
          <span>Pág {pagina_real}/{totalPags}</span>
        </div>

        {/* Tabela */}
        <div className="overflow-x-auto">
          {paginaAtual.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-sm">
              {loading ? 'Carregando dados...' : 'Nenhum cliente encontrado'}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-border/30 text-muted-foreground text-xs bg-muted/20">
                <tr>
                  <th className="text-left px-3 py-3 font-semibold">Nome</th>
                  <th className="text-left px-3 py-3 font-semibold">ID</th>
                  <th className="text-left px-3 py-3 font-semibold">Data Criação</th>
                  <th className="text-left px-3 py-3 font-semibold">Data Expiração</th>
                  <th className="text-left px-3 py-3 font-semibold">Data Atualização</th>
                  <th className="text-left px-3 py-3 font-semibold">Login</th>
                  <th className="text-left px-3 py-3 font-semibold">Telefone</th>
                  <th className="text-left px-3 py-3 font-semibold">Lista M3u</th>
                  <th className="text-center px-3 py-3 font-semibold">Testado</th>
                  <th className="text-center px-3 py-3 font-semibold">Ativo</th>
                  <th className="text-left px-3 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {paginaAtual.map((l, idx) => {
                  const b = badge(l.s, l.e);
                  const isAtivo = ['active','renewed'].includes(l.s) && l.e >= agora;
                  const isTrial = trialIds.has(l.id);
                  const dtFmt = (ts: number) => ts
                    ? new Date(ts * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
                    : '—';
                  return (
                    <tr key={`${l._tipo}-${l.id}-${idx}`} className="border-b border-border/20 hover:bg-white/5 transition-colors">
                      <td className="px-3 py-2.5 text-muted-foreground text-xs font-medium whitespace-nowrap">{l.uu || '—'}</td>
                      <td className="px-3 py-2.5 text-muted-foreground font-mono text-xs">{l.id}</td>
                      <td className="px-3 py-2.5 text-muted-foreground text-xs whitespace-nowrap">{dtFmt(l.c)}</td>
                      <td className="px-3 py-2.5 text-muted-foreground text-xs whitespace-nowrap">{dtFmt(l.e)}</td>
                      <td className="px-3 py-2.5 text-muted-foreground text-xs whitespace-nowrap">{dtFmt(l.w)}</td>
                      <td className="px-3 py-2.5 font-semibold text-sm max-w-[130px] truncate">{l.u || '—'}</td>
                      <td className="px-3 py-2.5">
                        {l.p
                          ? <span className="flex items-center gap-1 text-xs whitespace-nowrap"><Phone className="w-3 h-3 text-green-400 shrink-0" />{l.p}</span>
                          : <span className="text-muted-foreground/40 text-xs">—</span>
                        }
                      </td>
                      <td className="px-3 py-2.5 max-w-[160px]">
                        {l.src
                          ? <span className="text-xs text-muted-foreground truncate block max-w-[160px]" title={l.src}>{l.src}</span>
                          : <span className="text-muted-foreground/40 text-xs">—</span>
                        }
                      </td>
                      <td className="px-3 py-2.5 text-center"><SimNao v={isTrial} /></td>
                      <td className="px-3 py-2.5 text-center"><SimNao v={isAtivo} /></td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${b.cor}`}>
                          {b.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Paginação */}
        {totalPags > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border/20">
            <span className="text-xs text-muted-foreground">
              Mostrando {((pagina_real - 1) * POR_PAGINA) + 1}–{Math.min(pagina_real * POR_PAGINA, todos.length)} de {todos.length.toLocaleString()}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPagina(1)}
                disabled={pagina_real === 1}
                className="h-7 px-2 rounded text-xs border border-border disabled:opacity-30 hover:bg-muted transition-colors"
              >«</button>
              <button
                onClick={() => setPagina(p => Math.max(1, p - 1))}
                disabled={pagina_real === 1}
                className="h-7 px-2 rounded text-xs border border-border disabled:opacity-30 hover:bg-muted transition-colors"
              >‹</button>

              {/* Números de página */}
              {Array.from({ length: Math.min(5, totalPags) }, (_, i) => {
                let p: number;
                if (totalPags <= 5) p = i + 1;
                else if (pagina_real <= 3) p = i + 1;
                else if (pagina_real >= totalPags - 2) p = totalPags - 4 + i;
                else p = pagina_real - 2 + i;
                return (
                  <button
                    key={p}
                    onClick={() => setPagina(p)}
                    className={`h-7 w-7 rounded text-xs border transition-colors ${
                      p === pagina_real
                        ? 'bg-primary border-primary text-white font-bold'
                        : 'border-border hover:bg-muted'
                    }`}
                  >{p}</button>
                );
              })}

              <button
                onClick={() => setPagina(p => Math.min(totalPags, p + 1))}
                disabled={pagina_real === totalPags}
                className="h-7 px-2 rounded text-xs border border-border disabled:opacity-30 hover:bg-muted transition-colors"
              >›</button>
              <button
                onClick={() => setPagina(totalPags)}
                disabled={pagina_real === totalPags}
                className="h-7 px-2 rounded text-xs border border-border disabled:opacity-30 hover:bg-muted transition-colors"
              >»</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
