import { useState, useEffect, useMemo } from 'react';
import { RefreshCw, Download, MessageCircle, Phone, UserX, PhoneCall, PhoneMissed, FlaskConical, History, Copy, Check, Edit3, Bot } from 'lucide-react';
import * as XLSX from 'xlsx';
import { apiCall } from '@/lib/api';
import { CompactLine } from '@/utils/thebestMetrics';

type Aba = 'testes' | 'exclientes';

const PERIODO_OPTIONS = [
  { label: 'Últimos 7 dias',  value: 7 },
  { label: 'Últimos 15 dias', value: 15 },
  { label: 'Últimos 30 dias', value: 30 },
  { label: 'Últimos 60 dias', value: 60 },
  { label: 'Últimos 90 dias', value: 90 },
  { label: 'Todos',           value: 99999 },
];

const MSG_DEFAULT_EX   = 'Olá {nome}! Sentimos sua falta no Loop Play. Que tal voltar? 🎬';
const MSG_DEFAULT_TEST = 'Olá {nome}! Vimos que você testou o Loop Play. Que tal assinar e aproveitar sem limites? 🎬';
const LOTE_MAX = 200; // máx. contatos por arquivo BotConversa

function fmt(tel: string) { return tel?.replace(/\D/g, '') || ''; }

// Formata número para BotConversa: apenas dígitos, começa com 55, DDD válido.
// Aceita 12 dígitos (55+DDD+8, formato antigo DDDs>28) e 13 dígitos (55+DDD+9+8).
// BotConversa normaliza o 9º dígito internamente — enviamos como está no banco.
function fmtBot(tel: string): string {
  const n = fmt(tel);
  if (!n) return '';

  // Garante prefixo 55
  let com55 = n.startsWith('55') ? n : '55' + n;

  // Comprimento total: 12 (55+DDD+8) ou 13 (55+DDD+9+8)
  if (com55.length < 12 || com55.length > 13) return '';

  // DDD entre 11 e 99
  const ddd = parseInt(com55.slice(2, 4), 10);
  if (ddd < 11 || ddd > 99) return '';

  return com55;
}
function diasAtras(ts: number) { return Math.floor((Math.floor(Date.now() / 1000) - ts) / 86400); }
function waLink(tel: string, nome: string, template: string) {
  const n = fmt(tel);
  if (!n) return '';
  const msg = template.replace(/{nome}/gi, nome || 'cliente');
  return `https://wa.me/55${n}?text=${encodeURIComponent(msg)}`;
}

function StatCard({ icon, label, value, color }: { icon: React.ReactNode; label: string; value: number; color: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm flex items-center gap-4">
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${color}`}>
        {icon}
      </div>
      <div>
        <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">{label}</p>
        <p className="text-2xl font-bold">{value.toLocaleString()}</p>
      </div>
    </div>
  );
}

export default function RemarketingPage() {
  const [aba, setAba] = useState<Aba>('exclientes');
  const [salesLines, setSalesLines]   = useState<CompactLine[]>([]);
  const [trialLines, setTrialLines]   = useState<CompactLine[]>([]);
  const [loading, setLoading]         = useState(false);

  // Filtros compartilhados
  const [periodo, setPeriodo]             = useState(30);
  const [busca, setBusca]                 = useState('');
  const [apenasComTel, setApenasComTel]   = useState(false);

  // Templates de mensagem (editáveis)
  const [msgExCliente, setMsgExCliente]   = useState(MSG_DEFAULT_EX);
  const [msgTeste, setMsgTeste]           = useState(MSG_DEFAULT_TEST);
  const [editandoMsg, setEditandoMsg]     = useState(false);

  // Feedback de cópia / export BotConversa
  const [copiado, setCopiado] = useState(false);
  const [copiadoBot, setCopiadoBot] = useState(false);

  /* ── Carregamento ── */
  const loadData = async () => {
    setLoading(true);
    try {
      const meta = await apiCall({ action: 'info' });

      // Vendas
      const sp = meta.total_sales_pages || 1;
      const salesProm = [];
      for (let i = 1; i <= Math.min(sp, 50); i += 5)
        salesProm.push(apiCall({ action: 'fetch_sales', page_from: i, page_to: Math.min(i + 4, sp) }));
      const salesRes = await Promise.allSettled(salesProm);
      setSalesLines(salesRes
        .filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled')
        .flatMap(r => r.value?.lines || []));

      // Testes
      const tp = meta.total_trials_pages || 1;
      const trialProm = [];
      for (let i = 1; i <= Math.min(tp, 50); i += 5)
        trialProm.push(apiCall({ action: 'fetch_trials', page_from: i, page_to: Math.min(i + 4, tp) }));
      const trialRes = await Promise.allSettled(trialProm);
      setTrialLines(trialRes
        .filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled')
        .flatMap(r => r.value?.lines || []));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const agora = Math.floor(Date.now() / 1000);

  /* ── Lista: Ex-clientes (pagaram mas não renovaram) ── */
  const exClientes = useMemo(() => {
    const limite = periodo < 99999 ? agora - periodo * 86400 : 0;
    return salesLines
      .filter(l => {
        const expirou = !['active', 'renewed'].includes(l.s) || l.e < agora;
        if (!expirou) return false;
        if (periodo < 99999 && l.e < limite) return false;
        if (busca) {
          const q = busca.toLowerCase();
          if (!l.u?.toLowerCase().includes(q) && !l.p?.includes(q)) return false;
        }
        if (apenasComTel && !l.p) return false;
        return true;
      })
      .sort((a, b) => b.e - a.e);
  }, [salesLines, periodo, busca, apenasComTel, agora]);

  /* ── Lista: Testes (nunca converteram) ── */
  const testes = useMemo(() => {
    const limite = periodo < 99999 ? agora - periodo * 86400 : 0;
    return trialLines
      .filter(l => {
        if (periodo < 99999 && l.c < limite) return false;
        if (busca) {
          const q = busca.toLowerCase();
          if (!l.u?.toLowerCase().includes(q) && !l.p?.includes(q)) return false;
        }
        if (apenasComTel && !l.p) return false;
        return true;
      })
      .sort((a, b) => b.c - a.c);
  }, [trialLines, periodo, busca, apenasComTel, agora]);

  const lista = aba === 'exclientes' ? exClientes : testes;
  const msgTemplate = aba === 'exclientes' ? msgExCliente : msgTeste;

  // Fecha editor de mensagem ao trocar de aba
  const trocarAba = (novaAba: Aba) => { setAba(novaAba); setEditandoMsg(false); };

  // Números válidos para BotConversa (celulares brasileiros com DDD correto)
  const validosParaBot = useMemo(
    () => lista.filter(l => !!l.p && fmtBot(l.p) !== '').length,
    [lista]
  );
  const lotesParaBot = Math.ceil(validosParaBot / LOTE_MAX);

  /* ── Stats ── */
  const stats = useMemo(() => ({
    total:  lista.length,
    comTel: lista.filter(l => !!l.p).length,
    semTel: lista.filter(l => !l.p).length,
  }), [lista]);

  /* ── Copiar todos os números (com prefixo 55 para BotConversa) ── */
  const copiarNumeros = () => {
    const nums = lista
      .filter(l => !!l.p)
      .map(l => fmtBot(l.p))
      .filter(n => n !== '') // usa mesma validação rigorosa do fmtBot
      .join('\n');
    navigator.clipboard.writeText(nums).then(() => {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    });
  };

  /* ── Exportar XLSX para BotConversa (lotes de LOTE_MAX) ── */
  // Formato oficial: 3 colunas — telefone | nome | etiquetas
  // telefone: somente dígitos, começa com 55, sem + ou espaços
  // nome: BotConversa separa automaticamente primeiro nome e sobrenome
  const gerarXlsxBot = (fatia: { tel: string; nome: string }[], etiqueta: string, semEtiqueta = false) => {
    const aoa: (string | number)[][] = semEtiqueta
      ? [['telefone', 'nome'], ...fatia.map(r => [r.tel, r.nome])]
      : [['telefone', 'nome', 'etiquetas'], ...fatia.map(r => [r.tel, r.nome, etiqueta])];

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    // Força coluna A (telefone) como texto em TODAS as linhas de dados
    // Evita Excel/SheetJS converter 5511... em 5.51E+12
    const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
    for (let row = 1; row <= range.e.r; row++) {
      const addr = XLSX.utils.encode_cell({ r: row, c: 0 });
      if (ws[addr]) { ws[addr].t = 's'; ws[addr].v = String(ws[addr].v); }
    }

    ws['!cols'] = [{ wch: 16 }, { wch: 26 }, { wch: 14 }];
    return ws;
  };

  const exportarBotConversa = (apenasUm = false) => {
    const etiqueta = aba === 'exclientes' ? 'ExCliente' : 'LoopTeste';
    const validos = lista
      .filter(l => !!l.p && fmtBot(l.p) !== '')
      .map(l => ({ tel: fmtBot(l.p), nome: (l.u || '').trim() }));

    if (validos.length === 0) return;

    // Modo teste: exporta só os 5 primeiros (sem etiqueta) para validar no BotConversa
    const lista_exp = apenasUm ? validos.slice(0, 5) : validos;
    const totalLotes = apenasUm ? 1 : Math.ceil(lista_exp.length / LOTE_MAX);
    const datStr = new Date().toISOString().slice(0, 10);

    for (let lote = 0; lote < totalLotes; lote++) {
      const fatia = lista_exp.slice(lote * LOTE_MAX, (lote + 1) * LOTE_MAX);
      const ws = gerarXlsxBot(fatia, etiqueta, apenasUm); // teste sem etiqueta
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Contatos');
      const sufixo = apenasUm
        ? '_TESTE5'
        : totalLotes > 1 ? `_parte${lote + 1}de${totalLotes}` : '';
      XLSX.writeFile(wb, `botconversa_${aba}${sufixo}_${datStr}.xlsx`);
    }

    setCopiadoBot(true);
    setTimeout(() => setCopiadoBot(false), 2500);
  };

  /* ── Export Excel ── */
  const exportar = () => {
    const dados = lista.map(l => {
      const base = {
        'Nome (Username)': l.u || '',
        'Telefone': l.p || '',
        'WhatsApp': l.p ? `https://wa.me/55${fmt(l.p)}` : '',
        'Mensagem WhatsApp': l.p ? msgTemplate.replace(/{nome}/gi, l.u || 'cliente') : '',
      };
      if (aba === 'exclientes') {
        return {
          ...base,
          'Expirou em': l.e ? new Date(l.e * 1000).toLocaleDateString('pt-BR') : '',
          'Dias expirado': l.e ? diasAtras(l.e) : '',
          'Segmento': 'Ex-cliente',
        };
      } else {
        return {
          ...base,
          'Testou em': new Date(l.c * 1000).toLocaleDateString('pt-BR'),
          'Dias desde o teste': diasAtras(l.c),
          'Segmento': 'Teste não convertido',
        };
      }
    });

    const ws = XLSX.utils.json_to_sheet(dados);
    const wb = XLSX.utils.book_new();
    const nomeAba = aba === 'exclientes' ? 'Ex-Clientes' : 'Testes';
    XLSX.utils.book_append_sheet(wb, ws, nomeAba);
    ws['!cols'] = [{ wch: 22 }, { wch: 16 }, { wch: 38 }, { wch: 55 }, { wch: 14 }, { wch: 14 }, { wch: 22 }];
    XLSX.writeFile(wb, `remarketing_${aba}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  /* ── Render ── */
  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div>
        <h1 className="text-lg sm:text-2xl md:text-3xl font-bold tracking-tight">Remarketing</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Selecione o segmento, filtre e exporte para o seu bot
        </p>
      </div>

      {/* Abas */}
      <div className="flex gap-2">
        <button
          onClick={() => trocarAba('exclientes')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold border transition-all ${
            aba === 'exclientes'
              ? 'bg-red-600 border-red-500 text-white shadow-md shadow-red-900/30'
              : 'bg-card border-border text-muted-foreground hover:text-white hover:border-red-500/50'
          }`}
        >
          <History className="w-4 h-4" />
          Ex-clientes
          <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${aba === 'exclientes' ? 'bg-red-800' : 'bg-muted'}`}>
            {exClientes.length}
          </span>
        </button>

        <button
          onClick={() => trocarAba('testes')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold border transition-all ${
            aba === 'testes'
              ? 'bg-purple-600 border-purple-500 text-white shadow-md shadow-purple-900/30'
              : 'bg-card border-border text-muted-foreground hover:text-white hover:border-purple-500/50'
          }`}
        >
          <FlaskConical className="w-4 h-4" />
          Só Testaram
          <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${aba === 'testes' ? 'bg-purple-800' : 'bg-muted'}`}>
            {testes.length}
          </span>
        </button>
      </div>

      {/* Cards de resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          icon={<UserX className="w-5 h-5" style={{ color: aba === 'exclientes' ? '#f87171' : '#c084fc' }} />}
          label={aba === 'exclientes' ? 'Ex-clientes' : 'Não convertidos'}
          value={stats.total}
          color={aba === 'exclientes' ? 'bg-red-500/10' : 'bg-purple-500/10'}
        />
        <StatCard
          icon={<PhoneCall className="w-5 h-5 text-green-400" />}
          label="Com WhatsApp"
          value={stats.comTel}
          color="bg-green-500/10"
        />
        <StatCard
          icon={<PhoneMissed className="w-5 h-5 text-yellow-400" />}
          label="Sem Telefone"
          value={stats.semTel}
          color="bg-yellow-500/10"
        />
      </div>

      {/* Mensagem template + badge BotConversa */}
      <div className="bg-card rounded-xl border border-border shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm font-semibold">Mensagem WhatsApp</span>
            <span className="text-xs text-muted-foreground">Use <code className="bg-muted px-1 rounded">{'{nome}'}</code> para personalizar</span>
            {validosParaBot > 0 && (
              <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-orange-500/15 text-orange-400 border border-orange-500/30 font-semibold">
                <Bot className="w-3 h-3" />
                {validosParaBot} prontos · {lotesParaBot} {lotesParaBot === 1 ? 'arquivo' : 'arquivos'} de até {LOTE_MAX}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {editandoMsg && (
              <button
                onClick={() => aba === 'exclientes' ? setMsgExCliente(MSG_DEFAULT_EX) : setMsgTeste(MSG_DEFAULT_TEST)}
                className="text-xs text-muted-foreground hover:text-white border border-border px-2 py-1 rounded-md transition-all"
                title="Restaurar mensagem padrão"
              >
                Restaurar padrão
              </button>
            )}
            <button
              onClick={() => setEditandoMsg(v => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border transition-all ${
                editandoMsg ? 'bg-blue-600 border-blue-500 text-white' : 'border-border text-muted-foreground hover:text-white'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              {editandoMsg ? 'Feito' : 'Editar'}
            </button>
          </div>
        </div>
        {editandoMsg ? (
          <textarea
            value={aba === 'exclientes' ? msgExCliente : msgTeste}
            onChange={e => aba === 'exclientes' ? setMsgExCliente(e.target.value) : setMsgTeste(e.target.value)}
            rows={3}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-white resize-none"
          />
        ) : (
          <p className="text-sm text-muted-foreground bg-muted/40 rounded-md px-3 py-2 leading-relaxed">
            {aba === 'exclientes' ? msgExCliente : msgTeste}
          </p>
        )}
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-end gap-2 bg-card p-3 rounded-xl border border-border shadow-sm">
        <div className="flex flex-col gap-0.5 shrink-0">
          <label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">
            {aba === 'exclientes' ? 'Expirou nos últimos' : 'Testou nos últimos'}
          </label>
          <select
            value={periodo}
            onChange={e => setPeriodo(Number(e.target.value))}
            className="h-9 rounded-md border border-input bg-background px-2 py-1 text-sm"
          >
            {PERIODO_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>

        <div className="flex flex-col gap-0.5 flex-1 min-w-[160px]">
          <label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">Buscar</label>
          <input
            type="text"
            value={busca}
            onChange={e => setBusca(e.target.value)}
            placeholder="Username ou telefone..."
            className="h-9 rounded-md border border-input bg-background px-2 py-1 text-sm text-white"
          />
        </div>

        <label className="flex items-center gap-2 cursor-pointer h-9 px-3 rounded-md border border-input bg-background text-sm shrink-0">
          <input
            type="checkbox"
            checked={apenasComTel}
            onChange={e => setApenasComTel(e.target.checked)}
            className="accent-green-500 w-4 h-4"
          />
          Só com WhatsApp
        </label>

        <button
          onClick={copiarNumeros}
          disabled={stats.comTel === 0 || loading}
          className={`h-9 px-3 rounded-md disabled:opacity-50 text-white flex items-center gap-2 text-sm font-semibold shrink-0 transition-all ${
            copiado ? 'bg-green-600 shadow-green-900/30' : 'bg-zinc-700 hover:bg-zinc-600 shadow-zinc-900/30'
          } shadow-md`}
          title="Copiar todos os números com WhatsApp"
        >
          {copiado ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          <span className="hidden sm:inline">{copiado ? 'Copiado!' : 'Copiar números'}</span>
        </button>

        <button
          onClick={loadData}
          disabled={loading}
          className="h-9 px-3 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white flex items-center gap-2 text-sm font-semibold shrink-0 shadow-md shadow-blue-900/30"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">{loading ? 'Carregando...' : 'Atualizar'}</span>
        </button>

        {/* Botão teste: gera só 5 contatos para validar no BotConversa antes do import completo */}
        <button
          onClick={() => exportarBotConversa(true)}
          disabled={validosParaBot === 0 || loading}
          className="h-9 px-3 rounded-md disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 bg-zinc-600 hover:bg-zinc-500 shadow-md shadow-zinc-900/30 border border-orange-500/40"
          title="Gera arquivo de teste com 5 contatos para validar no BotConversa"
        >
          <Bot className="w-3.5 h-3.5 text-orange-400" />
          <span>Teste 5</span>
        </button>

        <button
          onClick={() => exportarBotConversa(false)}
          disabled={validosParaBot === 0 || loading}
          className={`h-9 px-4 rounded-md disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 shrink-0 transition-all shadow-md ${
            copiadoBot
              ? 'bg-emerald-600 shadow-emerald-900/30'
              : 'bg-orange-600 hover:bg-orange-500 shadow-orange-900/30'
          }`}
          title="Exportar XLSX no formato BotConversa (telefone | nome | etiquetas)"
        >
          {copiadoBot ? <Check className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
          <span className="hidden sm:inline">{copiadoBot ? 'Exportado!' : 'BotConversa Excel'}</span>
          <span className="sm:hidden">Bot</span>
        </button>

        <button
          onClick={exportar}
          disabled={lista.length === 0 || loading}
          className="h-9 px-4 rounded-md bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 shrink-0 shadow-md shadow-green-900/30"
        >
          <Download className="w-4 h-4" />
          <span className="hidden sm:inline">Exportar Excel</span>
          <span className="sm:hidden">Excel</span>
        </button>
      </div>

      {/* Tabela */}
      <div className="rounded-xl border border-border bg-card shadow-sm overflow-x-auto">
        <div className="p-4 border-b border-border/30 flex items-center justify-between">
          <h2 className="text-sm font-semibold">
            {aba === 'exclientes' ? 'Ex-clientes' : 'Testes não convertidos'} ({lista.length})
          </h2>
          {loading && <span className="text-xs text-muted-foreground animate-pulse">Carregando...</span>}
        </div>

        {lista.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground text-sm">
            {loading ? 'Carregando dados...' : 'Nenhum resultado no período selecionado'}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-border/30 text-muted-foreground text-xs">
              <tr>
                <th className="text-left px-4 py-3 font-semibold">Username</th>
                <th className="text-left px-4 py-3 font-semibold">Telefone</th>
                <th className="text-left px-4 py-3 font-semibold">
                  {aba === 'exclientes' ? 'Expirou em' : 'Testou em'}
                </th>
                <th className="text-left px-4 py-3 font-semibold">Há quanto tempo</th>
                <th className="text-left px-4 py-3 font-semibold">Contato</th>
              </tr>
            </thead>
            <tbody>
              {lista.map(l => {
                const ts = aba === 'exclientes' ? l.e : l.c;
                const dias = diasAtras(ts);
                const temTel = !!l.p;
                const link = temTel ? waLink(l.p, l.u, msgTemplate) : '';

                const cor = dias <= 7 ? 'text-orange-400' : dias <= 15 ? 'text-yellow-400' : dias <= 30 ? 'text-amber-500' : 'text-red-400';

                return (
                  <tr key={l.id} className="border-b border-border/20 hover:bg-white/5 transition-colors">
                    <td className="px-4 py-3 font-medium">{l.u || '—'}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {temTel
                        ? <span className="flex items-center gap-1"><Phone className="w-3 h-3 text-green-400" />{l.p}</span>
                        : <span className="text-muted-foreground/40 italic text-xs">sem telefone</span>
                      }
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {new Date(ts * 1000).toLocaleDateString('pt-BR')}
                    </td>
                    <td className={`px-4 py-3 font-semibold ${cor}`}>{dias}d atrás</td>
                    <td className="px-4 py-3">
                      {temTel
                        ? <a href={link} target="_blank" rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-green-600 hover:bg-green-500 text-white text-xs font-medium transition-colors">
                            <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                          </a>
                        : <span className="text-xs text-muted-foreground/40">—</span>
                      }
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
