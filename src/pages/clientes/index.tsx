import { useState, useEffect, useMemo } from 'react';
import { RefreshCw, Download, Search, Bot, ChevronRight } from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiCall } from '@/lib/api';
import { CompactLine } from '@/utils/thebestMetrics';

/* ─── Tipos ─────────────────────────────────────────────────────── */
const POR_PAGINA = 50;
type TaggedLine = CompactLine & { _tipo: 'sale' | 'trial' };

/* ─── Helpers ────────────────────────────────────────────────────── */
function fmtTel(tel: string) { return tel?.replace(/\D/g, '') || ''; }
function fmtBot(tel: string): string {
  const n = fmtTel(tel);
  if (!n) return '';
  const c = n.startsWith('55') ? n : '55' + n;
  if (c.length < 12 || c.length > 13) return '';
  const ddd = parseInt(c.slice(2, 4), 10);
  if (ddd < 11 || ddd > 99) return '';
  return c;
}
function dtStr(ts: number) {
  if (!ts) return '—';
  return new Date(ts * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}
function statusBadge(s: string, e: number) {
  const now = Math.floor(Date.now() / 1000);
  if (s === 'trial')
    return { label: 'trial',   cls: 'bg-purple-500/15  text-purple-400  border-purple-500/30'  };
  // critério: exp_date é a fonte de verdade (ignora status da API)
  if (e >= now)
    return { label: 'active',  cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' };
  return   { label: 'expired', cls: 'bg-red-500/15     text-red-400     border-red-500/30'     };
}

/* ─── Sub-componentes ────────────────────────────────────────────── */
function SimNao({ v }: { v: boolean }) {
  return v
    ? <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">SIM</span>
    : <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-zinc-700/60   text-zinc-500   border border-zinc-600/40">NÃO</span>;
}

/* ═══════════════════════════════════════════════════════════════════
   PÁGINA CLIENTES
═══════════════════════════════════════════════════════════════════ */
export default function ClientesPage() {
  const [salesLines,  setSalesLines]  = useState<CompactLine[]>([]);
  const [trialLines,  setTrialLines]  = useState<CompactLine[]>([]);
  const [loading,     setLoading]     = useState(false);
  const [pagina,      setPagina]      = useState(1);
  const [aba,         setAba]         = useState<'todos' | 'ativos' | 'inativos' | 'testes'>('todos');
  const [busca,       setBusca]       = useState('');
  const [dataInicio,  setDataInicio]  = useState('');
  const [dataFim,     setDataFim]     = useState('');
  const [campoDat,    setCampoDat]    = useState<'c' | 'e'>('c'); // 'c'=criação, 'e'=expiração

  /* ── Carga ── */
  const carregar = async () => {
    setLoading(true);
    try {
      const meta = await apiCall({ action: 'info' });
      const sp = meta.total_sales_pages  || 1;
      const tp = meta.total_trials_pages || 1;

      const sp_ = [];
      for (let i = 1; i <= Math.min(sp, 50); i += 5)
        sp_.push(apiCall({ action: 'fetch_sales',  page_from: i, page_to: Math.min(i + 4, sp) }));
      const sr = await Promise.allSettled(sp_);
      setSalesLines(sr.filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled').flatMap(r => r.value?.lines || []));

      const tp_ = [];
      for (let i = 1; i <= Math.min(tp, 50); i += 5)
        tp_.push(apiCall({ action: 'fetch_trials', page_from: i, page_to: Math.min(i + 4, tp) }));
      const tr = await Promise.allSettled(tp_);
      setTrialLines(tr.filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled').flatMap(r => r.value?.lines || []));
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };
  useEffect(() => { carregar(); }, []);

  const trialIds = useMemo(() => new Set(trialLines.map(t => t.id)), [trialLines]);

  // agora declarado aqui — antes de qualquer função ou memo que o use
  const agora = Math.floor(Date.now() / 1000);

  /* ── Contadores ── */
  const counts = useMemo(() => {
    const now   = Math.floor(Date.now() / 1000); // local para o memo
    const sales  = salesLines.map(l => ({ ...l, _tipo: 'sale'  as const }));
    const trials = trialLines.map(l => ({ ...l, _tipo: 'trial' as const }));
    const all = [...sales, ...trials];
    return {
      total:    all.length,
      // critério: exp_date é a fonte de verdade — se não venceu é ativo
      ativos:   all.filter(l => l._tipo === 'sale'  && l.e >= now).length,
      inativos: all.filter(l => l._tipo === 'sale'  && l.e <  now).length,
      testes:   trialLines.length,
    };
  }, [salesLines, trialLines]);

  /* ── Lista filtrada ── */
  const todos = useMemo((): TaggedLine[] => {
    const now   = Math.floor(Date.now() / 1000); // local para o memo
    const sales  = salesLines.map(l => ({ ...l, _tipo: 'sale'  as const }));
    const trials = trialLines.map(l => ({ ...l, _tipo: 'trial' as const }));
    return [...sales, ...trials]
      .sort((a, b) => b.c - a.c)
      .filter(l => {
        // exp_date é a fonte de verdade: se não venceu, é ativo — independente do status da API
        if (aba === 'ativos')   return l._tipo === 'sale'  && l.e >= now;
        if (aba === 'inativos') return l._tipo === 'sale'  && l.e <  now;
        if (aba === 'testes')   return l._tipo === 'trial';
        return true;
      })
      .filter(l => {
        if (!dataInicio && !dataFim) return true;
        const ts = campoDat === 'e' ? l.e : l.c;
        if (!ts || ts <= 0) return false;
        const data = new Date(ts * 1000);
        if (dataInicio) {
          const inicio = new Date(dataInicio + 'T00:00:00');
          if (data < inicio) return false;
        }
        if (dataFim) {
          const fim = new Date(dataFim + 'T23:59:59');
          if (data > fim) return false;
        }
        return true;
      })
      .filter(l => {
        if (!busca) return true;
        const q = busca.toLowerCase();
        return (
          l.u?.toLowerCase().includes(q)   ||
          l.uu?.toLowerCase().includes(q)  ||
          String(l.id).includes(q)         ||
          l.p?.includes(q)                 ||
          l.em?.toLowerCase().includes(q)  ||
          l.src?.toLowerCase().includes(q)
        );
      });
  }, [salesLines, trialLines, aba, busca, dataInicio, dataFim, campoDat]);

  /* ── Paginação ── */
  const totalPags  = Math.max(1, Math.ceil(todos.length / POR_PAGINA));
  const paginaReal = Math.min(pagina, totalPags);
  const paginaAtual = todos.slice((paginaReal - 1) * POR_PAGINA, paginaReal * POR_PAGINA);
  const mudarAba        = (v: typeof aba) => { setAba(v); setPagina(1); };
  const mudarBusca      = (v: string)     => { setBusca(v); setPagina(1); };
  const mudarDataInicio = (v: string)     => { setDataInicio(v); setPagina(1); };
  const mudarDataFim    = (v: string)     => { setDataFim(v);    setPagina(1); };
  const limparDatas     = ()              => { setDataInicio(''); setDataFim(''); setPagina(1); };
  const mudarCampoDat   = (v: 'c' | 'e') => { setCampoDat(v);   setPagina(1); };

  /* ── Export Excel ── */
  const exportarExcel = () => {
    const dados = todos.map(l => ({
      'Nome':             l.uu || '',
      'ID':               l.id,
      'Data Criação':     dtStr(l.c),
      'Data Expiração':   dtStr(l.e),
      'Data Atualização': dtStr(l.w),
      'Login':            l.u  || '',
      'Senha':            l.pw || '',
      'Telefone':         l.p  || '',
      'Email':            l.em || '',
      'Lista M3u':        l.src || '',
      'Testei?':          trialIds.has(l.id) ? 'SIM' : 'NÃO',
      'Ativo?':           l._tipo === 'sale' && l.e >= agora ? 'SIM' : 'NÃO',
      'Status':           statusBadge(l.s, l.e).label,
    }));
    const ws = XLSX.utils.json_to_sheet(dados);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Clientes');
    ws['!cols'] = [18,8,18,18,18,22,14,16,18,40,8,8,10].map(wch => ({ wch }));
    XLSX.writeFile(wb, `clientes_${new Date().toISOString().slice(0,10)}.xlsx`);
  };

  /* ── Export BotConversa — sempre exporta todos (ignora filtro de aba) ── */
  const todosParaBot = useMemo(() => {
    const sales  = salesLines.map(l => ({ ...l, _tipo: 'sale'  as const }));
    const trials = trialLines.map(l => ({ ...l, _tipo: 'trial' as const }));
    return [...sales, ...trials];
  }, [salesLines, trialLines]);
  const botValidos = useMemo(() => todosParaBot.filter(l => !!l.p && fmtBot(l.p) !== '').length, [todosParaBot]);
  const exportarBot = () => {
    const validos = todosParaBot.filter(l => !!l.p && fmtBot(l.p) !== '').map(l => ({ tel: fmtBot(l.p), nome: (l.u || '').trim() }));
    if (!validos.length) return;
    const LOTE = 200;
    const datStr = new Date().toISOString().slice(0,10);
    const total  = Math.ceil(validos.length / LOTE);
    for (let i = 0; i < total; i++) {
      const fatia = validos.slice(i * LOTE, (i + 1) * LOTE);
      const aoa: string[][] = [['telefone','nome','etiquetas'], ...fatia.map(r => [r.tel, r.nome, 'Cliente'])];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
      for (let row = 1; row <= range.e.r; row++) {
        const addr = XLSX.utils.encode_cell({ r: row, c: 0 });
        if (ws[addr]) { ws[addr].t = 's'; ws[addr].v = String(ws[addr].v); }
      }
      ws['!cols'] = [16,26,12].map(wch => ({ wch }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Contatos');
      const sufixo = total > 1 ? `_parte${i+1}de${total}` : '';
      XLSX.writeFile(wb, `botconversa_clientes${sufixo}_${datStr}.xlsx`);
    }
  };

  /* ═══ RENDER ═══ */
  return (
    <div className="flex flex-col gap-5">

      {/* ── Header ── */}
      <div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Clientes</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          Consulte e exporte a lista completa de clientes por revenda
        </p>
      </div>

      {/* ── Painel de filtros (estilo FinDash) ── */}
      <div className="bg-card rounded-xl border border-border shadow-sm">

        {/* Linha 1: label + abas + botões */}
        <div className="px-4 pt-3 pb-2 border-b border-border/30">
          <p className="text-[10px] font-bold uppercase text-muted-foreground tracking-widest mb-2">Filtros</p>
          <div className="flex flex-wrap items-center gap-2">

            {/* Abas */}
            {([
              { key: 'todos',    label: 'Todos',          count: counts.total    },
              { key: 'ativos',   label: 'Ativos',         count: counts.ativos   },
              { key: 'inativos', label: 'Inativos',       count: counts.inativos },
              { key: 'testes',   label: 'Só Testes',      count: counts.testes   },
            ] as const).map(t => (
              <button
                key={t.key}
                onClick={() => mudarAba(t.key)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  aba === t.key
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'border-border text-muted-foreground hover:text-white hover:border-emerald-500/40'
                }`}
              >
                {t.label}
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${aba === t.key ? 'bg-white/20' : 'bg-muted'}`}>
                  {t.count.toLocaleString()}
                </span>
              </button>
            ))}

            {/* Espaço + botões de ação */}
            <div className="ml-auto flex items-center gap-2">
              <button
                onClick={carregar}
                disabled={loading}
                className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                {loading ? 'Buscando...' : 'Buscar Clientes'}
              </button>

              <button
                onClick={exportarExcel}
                disabled={todos.length === 0 || loading}
                className="h-8 px-3 rounded-lg bg-card hover:bg-muted disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 border border-border shadow"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar Excel ({todos.length.toLocaleString()})
              </button>

              <button
                onClick={exportarBot}
                disabled={botValidos === 0 || loading}
                className="h-8 px-3 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 shadow"
                title={`${botValidos} números válidos — exporta todos (ignora filtro de aba)`}
              >
                <Bot className="w-3.5 h-3.5" />
                BotConversa ({botValidos})
              </button>
            </div>
          </div>
        </div>

        {/* Linha 2: busca + filtro de data */}
        <div className="px-4 py-2 border-b border-border/20">
          <div className="flex flex-wrap items-center gap-3">

            {/* Busca */}
            <div className="relative flex-1 min-w-[180px] max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <input
                type="text"
                value={busca}
                onChange={e => mudarBusca(e.target.value)}
                placeholder="Buscar login, ID, telefone ou email..."
                className="w-full h-8 pl-8 pr-3 rounded-lg border border-input bg-background text-xs text-white placeholder:text-muted-foreground"
              />
            </div>

            {/* Filtro de data — toggle Criação / Expiração + De / Até */}
            <div className="flex items-center gap-2">
              {/* Toggle campo */}
              <div className="flex rounded-lg border border-border overflow-hidden text-[11px] font-semibold">
                <button
                  onClick={() => mudarCampoDat('c')}
                  className={`h-8 px-2.5 transition-colors ${campoDat === 'c' ? 'bg-emerald-600 text-white' : 'bg-background text-muted-foreground hover:text-white'}`}
                >
                  Criação
                </button>
                <button
                  onClick={() => mudarCampoDat('e')}
                  className={`h-8 px-2.5 border-l border-border transition-colors ${campoDat === 'e' ? 'bg-emerald-600 text-white' : 'bg-background text-muted-foreground hover:text-white'}`}
                >
                  Expiração
                </button>
              </div>

              <input
                type="date"
                value={dataInicio}
                onChange={e => mudarDataInicio(e.target.value)}
                className="h-8 px-2 rounded-lg border border-input bg-background text-xs text-white"
              />
              <span className="text-[11px] text-muted-foreground">até</span>
              <input
                type="date"
                value={dataFim}
                onChange={e => mudarDataFim(e.target.value)}
                className="h-8 px-2 rounded-lg border border-input bg-background text-xs text-white"
              />
              {(dataInicio || dataFim) && (
                <button
                  onClick={limparDatas}
                  className="h-8 px-2.5 rounded-lg border border-border text-[11px] text-muted-foreground hover:text-white hover:border-zinc-500 transition-colors"
                >
                  Limpar
                </button>
              )}
            </div>

          </div>
        </div>

        {/* Linha 3: count + paginação */}
        <div className="flex items-center justify-between px-4 py-2 border-b border-border/20 bg-muted/10">
          <span className="text-xs font-bold text-white tracking-wide">
            {todos.length.toLocaleString()} CLIENTES ENCONTRADOS
          </span>
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <span>Pág {paginaReal}/{totalPags}</span>
            <button
              onClick={() => setPagina(p => Math.min(totalPags, p + 1))}
              disabled={paginaReal === totalPags}
              className="disabled:opacity-30"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ── Tabela ── */}
        <div className="overflow-x-auto">
          {paginaAtual.length === 0 ? (
            <div className="text-center py-14 text-muted-foreground text-sm">
              {loading ? 'Carregando dados...' : 'Nenhum cliente encontrado'}
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="border-b border-border/30 text-muted-foreground bg-muted/20">
                <tr>
                  {['NOME','ID','DATA CRIAÇÃO','DATA EXPIRAÇÃO','DATA ATUALIZAÇÃO','LOGIN','SENHA','TELEFONE','EMAIL','LISTA M3U','TESTEI?','ATIVO?','STATUS'].map(h => (
                    <th key={h} className="text-left px-3 py-2.5 font-semibold whitespace-nowrap tracking-wide">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {paginaAtual.map((l, idx) => {
                  const sb     = statusBadge(l.s, l.e);
                  const isAtivo = l._tipo === 'sale' && l.e >= agora;
                  const isTrial = trialIds.has(l.id);
                  return (
                    <tr key={`${l._tipo}-${l.id}-${idx}`} className="border-b border-border/20 hover:bg-white/[0.03] transition-colors">
                      {/* NOME */}
                      <td className="px-3 py-2 font-medium text-white whitespace-nowrap">{l.uu || '—'}</td>
                      {/* ID */}
                      <td className="px-3 py-2 text-muted-foreground font-mono">{l.id}</td>
                      {/* DATA CRIAÇÃO */}
                      <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{dtStr(l.c)}</td>
                      {/* DATA EXPIRAÇÃO */}
                      <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{dtStr(l.e)}</td>
                      {/* DATA ATUALIZAÇÃO */}
                      <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{dtStr(l.w)}</td>
                      {/* LOGIN */}
                      <td className="px-3 py-2 font-semibold text-white max-w-[120px] truncate">{l.u || '—'}</td>
                      {/* SENHA */}
                      <td className="px-3 py-2 text-muted-foreground font-mono">{l.pw || '—'}</td>
                      {/* TELEFONE */}
                      <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">
                        {l.p ? `+${fmtTel(l.p)}` : '—'}
                      </td>
                      {/* EMAIL */}
                      <td className="px-3 py-2 text-muted-foreground">{l.em || '—'}</td>
                      {/* LISTA M3U */}
                      <td className="px-3 py-2 max-w-[140px]">
                        {l.src
                          ? <span className="text-muted-foreground truncate block max-w-[140px]" title={l.src}>{l.src}</span>
                          : <span className="text-muted-foreground/40">—</span>
                        }
                      </td>
                      {/* TESTEI? */}
                      <td className="px-3 py-2"><SimNao v={isTrial} /></td>
                      {/* ATIVO? */}
                      <td className="px-3 py-2"><SimNao v={isAtivo} /></td>
                      {/* STATUS */}
                      <td className="px-3 py-2">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${sb.cls}`}>
                          {sb.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* ── Paginação inferior ── */}
        {totalPags > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border/20">
            <span className="text-xs text-muted-foreground">
              {((paginaReal - 1) * POR_PAGINA) + 1}–{Math.min(paginaReal * POR_PAGINA, todos.length)} de {todos.length.toLocaleString()}
            </span>
            <div className="flex items-center gap-1">
              <button onClick={() => setPagina(1)}                                disabled={paginaReal === 1}         className="h-6 px-2 rounded border border-border text-[10px] disabled:opacity-30 hover:bg-muted">«</button>
              <button onClick={() => setPagina(p => Math.max(1, p - 1))}          disabled={paginaReal === 1}         className="h-6 px-2 rounded border border-border text-[10px] disabled:opacity-30 hover:bg-muted">‹</button>
              {Array.from({ length: Math.min(5, totalPags) }, (_, i) => {
                let p: number;
                if (totalPags <= 5)              p = i + 1;
                else if (paginaReal <= 3)        p = i + 1;
                else if (paginaReal >= totalPags - 2) p = totalPags - 4 + i;
                else                             p = paginaReal - 2 + i;
                return (
                  <button key={p} onClick={() => setPagina(p)}
                    className={`h-6 w-6 rounded border text-[10px] transition-colors ${p === paginaReal ? 'bg-emerald-600 border-emerald-600 text-white font-bold' : 'border-border hover:bg-muted'}`}
                  >{p}</button>
                );
              })}
              <button onClick={() => setPagina(p => Math.min(totalPags, p + 1))}  disabled={paginaReal === totalPags} className="h-6 px-2 rounded border border-border text-[10px] disabled:opacity-30 hover:bg-muted">›</button>
              <button onClick={() => setPagina(totalPags)}                         disabled={paginaReal === totalPags} className="h-6 px-2 rounded border border-border text-[10px] disabled:opacity-30 hover:bg-muted">»</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
