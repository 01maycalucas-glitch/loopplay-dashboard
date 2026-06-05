# 📊 Otimizar Dashboard: Renovações, Agentes e Visualizações

## Context
Dashboard atual tem renovações com 4 cards (Hoje/Amanhã/Próx 7/Próx 30).
**User request:**
1. Otimizar visualização de renovações (melhor forma possível)
2. Adicionar dashboard para agentes ver: vendas, renovações, métricas, performance por canal (separado do outro gestor)
3. Renomear "fin dash" → "dashlume" no título/header da interface

## Arquivos a Modificar

### 1️⃣ `src/pages/Dashboard.tsx` — Seção de Renovações (linha ~417-430)

**Abordagem otimizada:**
- Manter cards (visão rápida)
- Adicionar tabela detalhada POR DATA mostrando quantos clientes renovam cada dia
- Uso: `formatUpcomingRenewals().breakdown` que já existe ✅

**Renderizar:**
```tsx
const upcomingRenewals = formatUpcomingRenewals(getUpcomingRenewals(salesLines, planDays));

{/* Cards de Resumo */}
<div className="grid grid-cols-2 md:grid-cols-4 gap-4">
  <DCard title="Hoje" value={upcomingRenewals.today.toLocaleString()} accent="#ef4444" />
  <DCard title="Amanhã" value={upcomingRenewals.tomorrow.toLocaleString()} accent="#f97316" />
  <DCard title="Próx. 7 dias" value={upcomingRenewals.next7days.toLocaleString()} accent="#eab308" />
  <DCard title="Próx. 30 dias" value={upcomingRenewals.next30days.toLocaleString()} accent="#a855f7" />
</div>

{/* Tabela Detalhada */}
<div className="rounded-xl border border-border bg-card p-4 shadow-sm">
  <h3 className="text-sm font-semibold mb-3">📅 Detalhamento por Data</h3>
  <div className="overflow-x-auto">
    <table className="w-full text-sm">
      <thead className="border-b border-border/30 text-muted-foreground text-xs">
        <tr>
          <th className="text-left px-3 py-2">Data</th>
          <th className="text-right px-3 py-2">Clientes</th>
        </tr>
      </thead>
      <tbody>
        {upcomingRenewals.breakdown.map((item) => (
          <tr key={item.label} className="border-b border-border/20 hover:bg-white/5 transition-colors">
            <td className="px-3 py-2">{item.label}</td>
            <td className="text-right px-3 py-2 font-bold text-emerald-400">{item.count}</td>
          </tr>
        ))}
      </tbody>
    </table>
    {upcomingRenewals.breakdown.length === 0 && (
      <p className="text-center text-muted-foreground py-4">Nenhuma renovação prevista nos próximos 30 dias</p>
    )}
  </div>
</div>
```

### 2️⃣ Criar página/seção "Agentes" — `src/pages/AgentsPage.tsx` (NOVO)

**O que agentes precisam ver:**
- Vendas: quantas vendas hoje, essa semana, esse mês
- Renovações: quantas renovações esperadas, histórico
- Métricas: taxa de conversão, ticket médio, receita
- Performance por Canal: qual bot/origem deles está melhor (SEPARADO DO OUTRO GESTOR)

**Estrutura:**
```tsx
// AgentsPage.tsx
// Seção 1: KPI Cards (Vendas Hoje, Renovações Próximos 7 dias, etc)
// Seção 2: Gráfico de Performance por Canal (só canais do agente)
// Seção 3: Tabela de Últimas Vendas (com origem, cliente, data)
// Seção 4: Ranking de Canais (Bot 1, Bot 2, Site, etc - do agente)
```

**Dados necessários:**
- Filtrar `salesLines` por owner/agente específico
- Usar campo `src` (origem/bot) para separar performance
- Calcular métricas: conversão (trials→sales), ticket médio (planDays)

### 3️⃣ Renomear "fin dash" → "dashlume"

**Encontrar onde aparece na interface:**
- Grep por "fin dash", "fin-dash", "finDash" em `src/`
- Locais prováveis: header, title, menu, componentes
- Renomear em todos os locais

## Ordem de Execução Recomendada

### Fase 1 — Hoje (Renovações Otimizadas)
1. Modificar Dashboard.tsx seção renovações (cards + tabela)
2. Testar: `npm run dev`
3. Verificar mobile responsive

### Fase 2 — Próximos dias (Dashboard Agentes)
4. Criar `AgentsPage.tsx` com:
   - KPI cards de performance do agente
   - Gráfico performance por canal (do agente)
   - Tabela últimas vendas filtradas por origem
5. Adicionar rota para AgentsPage no menu
6. Testar: dados devem mostrar APENAS dados do agente selecionado

### Fase 3 — Finalizar
7. Renomear "fin dash" → "dashlume" em toda interface
8. Testar layout, mobile, agentes conseguem acessar suas métricas

## Verificação & Testes

### Renovações
- [ ] Dashboard carrega sem erros
- [ ] 4 cards mostram valores corretos (Hoje, Amanhã, Próx 7, Próx 30)
- [ ] Tabela detalhada mostra todas as datas com renovações
- [ ] Labels: "Hoje", "Amanhã", depois datas (ex: 2026-04-05)
- [ ] Mobile: tabela scrollável se necessário
- [ ] Somas batem: card "Próx 30" = soma de todos items na tabela

### Agentes
- [ ] AgentsPage carrega com dados do agente
- [ ] KPI cards mostram métricas do agente (não global)
- [ ] Gráfico performance por canal mostra APENAS canais do agente
- [ ] Tabela vendas filtrada por agente/origem
- [ ] Mobile: layout responsivo

### Nomeclatura
- [ ] "fin dash" renomeado para "dashlume" em todos os locais
- [ ] Interface exibe corretamente

## Notas
- Usar dados existentes: `salesLines`, `formatUpcomingRenewals()`, `src` field ✅
- Padrão visual: manter consistência com "Vendas por Origem" table
- Agentes: importante separar dados por gestor/owner para não confundir vendas
