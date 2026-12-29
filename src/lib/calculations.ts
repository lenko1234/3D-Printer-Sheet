// ============================================================
// LÓGICA DE NEGOCIO — Replica exacta de las fórmulas del Excel
// ============================================================

import type {
  MaterialInput,
  CostBreakdown,
  ProfitShare,
  Sale,
  SellerName,
  SettingsMap,
} from '@/types/database'

/**
 * Configuración centralizada de distribución de ingresos para ventas nuevas.
 * Modificar estos porcentajes cuando se termine de pagar la impresora
 * (por ejemplo, cambiar `machine_fund_pct` a 0).
 */
export const REVENUE_DISTRIBUTION = {
  /** Porcentaje del total de la venta destinado al Fondo Impresora (23%) */
  machine_fund_pct: 0.23,
  /** Porcentaje de la ganancia repartible para Rober (70% del 77% = 53.9% del total) */
  rober_share_of_distributable: 0.70,
  /** Porcentaje de la ganancia repartible para Cris (30% del 77% = 23.1% del total) */
  cris_share_of_distributable: 0.30,
  /** Porcentaje para cada socio cuando vende un vendedor externo (50% / 50%) */
  external_split_pct: 0.50,
} as const

export interface SaleDistribution {
  machine_fund: number
  distributable_profit: number
  rober: number
  cris: number
  cris_transfer: number
  /** Porcentaje efectivo sobre el total de la venta para Rober (ej: 0.539) */
  rober_effective_pct: number
  /** Porcentaje efectivo sobre el total de la venta para Cris (ej: 0.231) */
  cris_effective_pct: number
}

/**
 * Calcula el costo desglosado de una pieza.
 *
 * Fórmulas (Excel replicado exacto):
 *  Costo Filamento  = Σ(gramos_i * precio_gramo_i)
 *  Costo Electricidad = Horas * electricity_per_hour
 *  Costo Máquina    = Horas * machine_per_hour
 *  Costo Total      = Filamento + Electricidad + Máquina + Mano de Obra
 *  Precio Venta     = Costo Total * (1 + Margen)
 */
export function calculatePieceCost(
  materials: MaterialInput[],
  print_hours: number,
  settings: SettingsMap,
  margin?: number,
  laborPerPiece?: number,
): CostBreakdown {
  const effectiveMargin = margin ?? settings.default_margin

  // 1. Costo Filamento: precio_por_kg / 1000 → precio_por_gramo
  const cost_filament = materials.reduce((sum, m) => {
    const price_per_gram = m.price_per_kg / 1000
    return sum + m.weight_grams * price_per_gram
  }, 0)

  // 2. Costo Electricidad
  const cost_electricity = print_hours * settings.electricity_per_hour

  // 3. Embalaje
  const cost_labor = laborPerPiece ?? settings.labor_per_piece

  // 4. Costo Producción = Filamento + Electricidad + Embalaje
  const cost_production = cost_filament + cost_electricity + cost_labor

  // 5. Fondo Impresora = exactamente el mismo valor que el Costo Producción
  const cost_machine = cost_production

  // 6. Precio de Venta Sugerido = Costo Producción * (1 + Margen)
  const suggested_price = cost_production * (1 + effectiveMargin)

  return {
    cost_filament: round2(cost_filament),
    cost_electricity: round2(cost_electricity),
    cost_machine: round2(cost_machine),
    cost_labor: round2(cost_labor),
    total_cost: round2(cost_production), // Guardamos solo costo de producción como total_cost del producto
    suggested_price: round2(suggested_price),
  }
}

/**
 * Calcula la distribución completa de ingresos para una venta nueva según el acuerdo vigente:
 *  - Se elimina el fondo de filamento (no se descuenta costo de producción).
 *  - 23% del importe total va al Fondo Impresora.
 *  - Del restante (menos comisión si hay vendedor externo), 70% es para Rober y 30% para Cris
 *    (50%/50% si es vendedor externo).
 *
 * Garantiza que la suma de todos los importes coincida exactamente con `total_sale_price`.
 */
export function calculateSaleDistribution(
  total_sale_price: number,
  seller: SellerName,
  seller_commission = 0,
): SaleDistribution {
  const machine_fund = round2(total_sale_price * REVENUE_DISTRIBUTION.machine_fund_pct)
  const distributable_profit = round2(total_sale_price - machine_fund - seller_commission)
  const share = calculateProfitShare(distributable_profit, seller)

  const remainingRatio = 1 - REVENUE_DISTRIBUTION.machine_fund_pct
  const isPartner = seller === 'Rober' || seller === 'Cris'

  return {
    machine_fund,
    distributable_profit,
    rober: share.rober,
    cris: share.cris,
    cris_transfer: round2(share.cris + machine_fund),
    rober_effective_pct: isPartner
      ? remainingRatio * REVENUE_DISTRIBUTION.rober_share_of_distributable
      : remainingRatio * REVENUE_DISTRIBUTION.external_split_pct,
    cris_effective_pct: isPartner
      ? remainingRatio * REVENUE_DISTRIBUTION.cris_share_of_distributable
      : remainingRatio * REVENUE_DISTRIBUTION.external_split_pct,
  }
}

/**
 * Distribuye la ganancia repartible entre Rober y Cris.
 *
 * Reglas vigentes:
 *  Rober o Cris vende → Rober 70%, Cris 30%
 *  Vendedor Externo / Otro → Rober 50%, Cris 50%
 *
 * Se calcula Cris por diferencia para evitar desvíos de redondeo.
 */
export function calculateProfitShare(
  distributable_profit: number,
  seller: SellerName,
): ProfitShare {
  const roberPct =
    seller === 'Rober' || seller === 'Cris'
      ? REVENUE_DISTRIBUTION.rober_share_of_distributable
      : REVENUE_DISTRIBUTION.external_split_pct

  const rober = round2(distributable_profit * roberPct)
  const cris = round2(distributable_profit - rober)

  return { rober, cris }
}

/**
 * Determina si una venta corresponde al esquema histórico (con costo de producción descontado)
 * o al nuevo esquema sin fondo de filamento.
 */
export function isLegacySale(sale: Pick<Sale, 'total_cost'>): boolean {
  return sale.total_cost > 0
}

/**
 * Obtiene la ganancia repartible real de una venta (histórica o nueva),
 * coincidiendo exactamente con `rober_share + cris_share`.
 */
export function getDistributableProfit(sale: Pick<Sale, 'rober_share' | 'cris_share'>): number {
  return round2(sale.rober_share + sale.cris_share)
}

/**
 * Obtiene el total a transferir a Cris para una venta
 * (ganancia de Cris + fondo impresora + costo de producción histórico si aplica).
 */
export function getCrisTransferTotal(
  sale: Pick<Sale, 'cris_share' | 'total_cost' | 'machine_fund_contribution'>,
): number {
  return round2(sale.cris_share + sale.total_cost + sale.machine_fund_contribution)
}

/**
 * Formatea un número como moneda ARS.
 * Ej: 21000 → "$21.000"
 */
export function formatARS(value: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value)
}

/**
 * Formatea un porcentaje con 1 decimal.
 * Ej: 0.4 → "40.0%"
 */
export function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

/** Redondea a 2 decimales para evitar errores de punto flotante */
function round2(n: number): number {
  return Math.round(n * 100) / 100
}
