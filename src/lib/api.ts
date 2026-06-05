const API_URL    = '/api/thebest';
const TIMEOUT_MS = 30_000; // 30 segundos
const MAX_RETRIES = 2;      // 1 tentativa inicial + 2 retries

function fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function delay(ms: number) { return new Promise(r => setTimeout(r, ms)); }

export async function apiCall(body: unknown): Promise<any> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    // Backoff exponencial: 0ms, 800ms, 1600ms
    if (attempt > 0) await delay(attempt * 800);

    let res: Response;
    try {
      res = await fetchWithTimeout(API_URL, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(body),
      });
    } catch (err: any) {
      // Timeout ou falha de rede — retry
      lastError = err?.name === 'AbortError'
        ? new Error('Tempo limite da requisição excedido (30s)')
        : new Error(`Falha de rede: ${err?.message || 'erro desconhecido'}`);
      continue; // tenta de novo
    }

    // 5xx → retry; 4xx → falha imediata (não adianta tentar de novo)
    if (!res.ok) {
      const text = await res.text().catch(() => 'sem detalhes');
      lastError = new Error(`API error ${res.status}: ${text}`);
      if (res.status >= 400 && res.status < 500) break; // 4xx = erro permanente
      continue; // 5xx = retry
    }

    const data = await res.json();

    // Erro explícito da API (campo `error` sem dados úteis)
    if (
      data &&
      typeof data === 'object' &&
      'error' in data &&
      !('lines' in data) &&
      !('master' in data) &&
      !('results' in data)
    ) {
      throw new Error(`Erro da API: ${data.error}`);
    }

    return data;
  }

  // Esgotou todas as tentativas
  throw lastError ?? new Error('Requisição falhou após múltiplas tentativas');
}
