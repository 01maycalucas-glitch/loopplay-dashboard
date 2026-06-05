# Setup do Lume Financeiro Hub

> Fale isso para o seu Claude Code: **"Leia o SETUP.md e configure o projeto para mim"**

---

## O que é este projeto

Dashboard financeiro para gestores de IPTV (The Best) com:
- Métricas de clientes ativos, inativos e testes
- Log de vendas, renovações e conversões
- Análise de renovações futuras (próximos 30 dias)
- Performance de anúncios (Meta Ads)
- Exportação para Excel e BotConversa

---

## Pré-requisitos

- Node.js 18+ instalado (nodejs.org)
- Conta no The Best IPTV com acesso de master ou revendedor
- (Opcional) Conta Meta Ads com System User Token

---

## Passo a passo de instalação

### 1. Instalar dependências

```bash
npm install
```

### 2. Configurar credenciais

Copie o arquivo de exemplo e preencha com seus dados:

```bash
cp .env.example .env
```

Abra o `.env` e preencha:

```
THEBEST_USERNAME=seu-usuario-no-painel-best
THEBEST_PASSWORD=sua-senha-no-painel-best
THEBEST_API_KEY=sua-api-key (encontrada no painel Best)
```

**Supabase** (opcional — para persistência de dados):
- Crie uma conta em supabase.com
- Crie um projeto novo
- Copie a URL e a anon key em Settings → API

**Meta Ads** (opcional — para métricas de anúncio):
- Acesse business.facebook.com
- Configurações do Negócio → Usuários do Sistema
- Gere um token com permissão `ads_read`
- Copie o ID da conta de anúncio (act_XXXXXXXXX → use só os números)

### 3. Rodar o projeto

Abra **dois terminais**:

**Terminal 1 — Backend:**
```bash
node server/index.js
```

**Terminal 2 — Frontend:**
```bash
npm run dev
```

Acesse: http://localhost:5173

---

## Estrutura do projeto

```
src/
  pages/
    Dashboard.tsx          → Painel principal com KPIs
    clientes/index.tsx     → Lista completa de clientes com filtros
    SalesPage.tsx          → Log de vendas e renovações
    MetricasAnuncioPage.tsx → Performance Meta Ads
  utils/
    thebestMetrics.ts      → Cálculos de métricas
    renewalAnalysis.ts     → Análise de renovações futuras
  lib/
    metaAds.ts             → Cliente Meta Ads
    api.ts                 → Cliente The Best API
server/
  index.js                 → Proxy backend (The Best + Meta Ads)
```

---

## Funcionalidades principais

### Página Clientes
- Abas: Todos / Ativos / Inativos / Só Testes
- Filtro de data: toggle entre **Data Criação** e **Data Expiração**
- Busca por nome, login, telefone, email
- Exportar Excel (filtrado) ou BotConversa (todos com tel. válido)

### Dashboard
- KPIs do período: vendas, renovações, receita estimada
- Próximas renovações (hoje, amanhã, próximos 7/30 dias)
- Gráfico Vendas por Origem com filtro por bot e data

### Log de Vendas
- Vendas novas, renovações e testes do período
- Conversão teste→venda e taxa de renovação
- Filtro por revendedor, tipo e data

---

## Regra importante — Ativo vs Inativo

O sistema usa **data de expiração** como critério, não o status da API:
- **Ativo** = `exp_date >= hoje`
- **Inativo** = `exp_date < hoje`

O The Best às vezes marca como "expired" clientes que ainda não venceram. Este dashboard ignora esse status e usa a data real.

---

## Problemas comuns

| Problema | Solução |
|---|---|
| Página em branco / sem dados | Verifique se o server está rodando (`node server/index.js`) |
| "Erro de autenticação" | Confira usuário e senha no `.env` |
| Meta Ads mostrando dados de exemplo | Token expirado — gere um novo System User Token |
| Clientes não carregam | API Key incorreta no `.env` |
