import { CompactLine } from './thebestMetrics';

/**
 * Análise de renovações futuras
 * Retorna mapa de datas → contagem de clientes com renovação naquele dia
 */
export function getUpcomingRenewals(
  lines: CompactLine[],
  planDays: number,
  maxDaysAhead: number = 30
): { [dateStr: string]: number } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const renewalMap: Record<string, number> = {};

  for (const line of lines) {
    // Não filtra por status: um cliente que expirou hoje cedo (status='expired')
    // ainda aparece no painel como vencimento "hoje" e deve ser contado.
    // O filtro de data (>= hoje) já exclui vencimentos passados de outros dias.
    if (!line.e || line.e <= 0) continue;

    // exp_date é timestamp em segundos
    const expDate = new Date(line.e * 1000);

    // Renovação = quando o plano expira (exp_date), não exp_date + planDays
    const nextRenewalDate = new Date(expDate.getTime());
    nextRenewalDate.setHours(0, 0, 0, 0);

    // Filtrar: deve ser hoje ou futuro e dentro da janela (próximos X dias)
    const maxDate = new Date(today.getTime() + maxDaysAhead * 24 * 60 * 60 * 1000);
    if (nextRenewalDate >= today && nextRenewalDate <= maxDate) {
      const dateStr = nextRenewalDate.toISOString().split('T')[0];
      renewalMap[dateStr] = (renewalMap[dateStr] || 0) + 1;
    }
  }

  return renewalMap;
}

/**
 * Formata renovações para exibição amigável
 * "Hoje: 0", "Amanhã: 5", "Próximos 7 dias: 23", etc.
 */
export function formatUpcomingRenewals(renewalMap: { [dateStr: string]: number }): {
  today: number;
  tomorrow: number;
  next7days: number;
  next30days: number;
  breakdown: Array<{ label: string; count: number }>;
} {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = today.toISOString().split('T')[0];

  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];

  const next7 = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);
  const next30 = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);

  const todayCount = renewalMap[todayStr] || 0;
  const tomorrowCount = renewalMap[tomorrowStr] || 0;

  let next7Count = 0;
  let next30Count = 0;
  const breakdown: Array<{ label: string; count: number }> = [];

  for (const [dateStr, count] of Object.entries(renewalMap).sort()) {
    const d = new Date(dateStr + 'T00:00:00');
    if (d <= next7) next7Count += count;
    if (d <= next30) next30Count += count;

    // Adicionar ao breakdown se houver renovações
    if (count > 0) {
      const dayLabel = dateStr === todayStr ? 'Hoje' : dateStr === tomorrowStr ? 'Amanhã' : dateStr;
      breakdown.push({ label: dayLabel, count });
    }
  }

  return {
    today: todayCount,
    tomorrow: tomorrowCount,
    next7days: next7Count,
    next30days: next30Count,
    breakdown
  };
}

/**
 * Prepara dados para gráfico de renovações (próximos 30 dias)
 */
export function getUpcomingRenewalsChartData(
  lines: CompactLine[],
  planDays: number,
  maxDaysAhead: number = 30
): Array<{ date: string; renewals: number }> {
  const renewalMap = getUpcomingRenewals(lines, planDays, maxDaysAhead);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const chartData: Array<{ date: string; renewals: number }> = [];

  for (let i = 0; i < maxDaysAhead; i++) {
    const d = new Date(today.getTime() + i * 24 * 60 * 60 * 1000);
    const dateStr = d.toISOString().split('T')[0];
    chartData.push({
      date: dateStr,
      renewals: renewalMap[dateStr] || 0
    });
  }

  return chartData;
}
