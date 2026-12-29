'use client'

import { useState, useTransition } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { registerSale } from '@/lib/actions'
import {
  REVENUE_DISTRIBUTION,
  calculateSaleDistribution,
  formatARS,
} from '@/lib/calculations'
import type { SellerName } from '@/types/database'
import { Loader2, CheckCircle2, UserCheck } from 'lucide-react'

interface Props {
  userProfile: { role: SellerName; display_name: string } | null
}

export default function SaleForm({ userProfile }: Props) {
  const params = useSearchParams()
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Pre-populate desde catálogo
  const rawTotalCost = parseFloat(params.get('total_cost') ?? '0') || 0
  const costFilament = parseFloat(params.get('cost_filament') ?? '0') || 0
  const costElectricity = parseFloat(params.get('cost_electricity') ?? '0') || 0
  const costLabor = parseFloat(params.get('cost_labor') ?? '0') || 0
  const costMachine = parseFloat(params.get('cost_machine') ?? '0') || 0

  // Costo Producción puro (sin incluir fondo impresora)
  const initialCostProduction = (costFilament || costElectricity || costLabor)
    ? (costFilament + costElectricity + costLabor)
    : rawTotalCost

  const initialRole = userProfile?.role ?? 'Rober'
  const initialSellerType = (initialRole === 'Cris' || initialRole === 'Rober') ? initialRole : 'Rober'

  const [form, setForm] = useState({
    sale_date: new Date().toISOString().split('T')[0],
    customer_name: '',
    seller_type: initialSellerType as 'Rober' | 'Cris' | 'External',
    external_seller_name: '',
    commission_pct: 10,
    product_id: params.get('product_id') ?? '',
    product_name: params.get('product_name') ?? '',
    sale_price: parseFloat(params.get('sale_price') ?? '0') || 0,
    total_cost: initialCostProduction,
    cost_filament: costFilament,
    cost_electricity: costElectricity,
    cost_machine: costMachine || initialCostProduction,
    cost_labor: costLabor,
    quantity: 1,
    notes: '',
  })

  const qty = Math.max(1, form.quantity || 1)
  const unit_sale_price = form.sale_price
  const total_sale_price = Math.round(unit_sale_price * qty * 100) / 100

  // Comisión de vendedor externo
  const isExternal = form.seller_type === 'External'
  const commission_pct = isExternal ? Math.max(0, form.commission_pct || 0) : 0
  const unit_seller_commission = isExternal ? unit_sale_price * (commission_pct / 100) : 0
  const total_seller_commission = Math.round(unit_seller_commission * qty * 100) / 100

  // Nombre final del vendedor para guardar
  const finalSellerName: SellerName = isExternal
    ? form.external_seller_name.trim()
      ? `${form.external_seller_name.trim()} (Ext)`
      : 'Vendedor Externo'
    : form.seller_type

  // Nueva distribución centralizada (23% Fondo Impresora, 77% repartible 70/30)
  const distribution = calculateSaleDistribution(
    total_sale_price,
    finalSellerName,
    total_seller_commission,
  )
  const machineFundPctLabel = Math.round(REVENUE_DISTRIBUTION.machine_fund_pct * 100)
  const distributablePctLabel = Math.round((1 - REVENUE_DISTRIBUTION.machine_fund_pct) * 100)
  const roberPctLabel = Math.round(REVENUE_DISTRIBUTION.rober_share_of_distributable * 100)
  const crisPctLabel = Math.round(REVENUE_DISTRIBUTION.cris_share_of_distributable * 100)

  function handleChange(
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) {
    const { name, value, type } = e.target
    const val = type === 'number' ? (value === '' ? 0 : parseFloat(value) || 0) : value

    setForm((prev) => {
      if (name === 'total_cost') {
        return {
          ...prev,
          total_cost: val as number,
          cost_machine: val as number, // Fondo Impresora se mantiene idéntico a Costo Producción
        }
      }
      return {
        ...prev,
        [name]: val,
      }
    })
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    startTransition(async () => {
      try {
        await registerSale({
          sale_date: form.sale_date,
          customer_name: form.customer_name,
          seller_name: finalSellerName,
          seller_commission: unit_seller_commission,
          product_id: form.product_id,
          product_name: form.product_name,
          sale_price: form.sale_price,
          total_cost: 0,
          cost_filament: 0,
          cost_electricity: 0,
          cost_machine: distribution.machine_fund / qty,
          cost_labor: 0,
          notes: form.notes,
          quantity: form.quantity,
        })
        setSuccess(true)
        setTimeout(() => router.push('/sales'), 1800)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error inesperado')
      }
    })
  }

  if (success) {
    return (
      <div className="glass-card p-10 flex flex-col items-center justify-center gap-4 animate-fade-in">
        <div className="w-16 h-16 rounded-full bg-emerald-900/50 flex items-center justify-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-400" />
        </div>
        <h2 className="text-xl font-bold text-white">
          {qty > 1 ? `¡${qty} Ventas registradas!` : '¡Venta registrada!'}
        </h2>
        <p className="text-sm text-gray-400">Redirigiendo al historial...</p>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="glass-card p-5 md:p-6 flex flex-col gap-5 animate-fade-in">
      <h2 className="text-base font-bold text-white">Datos de la Venta</h2>

      {/* Fila: Fecha + Tipo Vendedor */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="text-xs text-gray-400 mb-1.5 block">Fecha *</label>
          <input type="date" name="sale_date" value={form.sale_date} onChange={handleChange} required />
        </div>
        <div>
          <label className="text-xs text-gray-400 mb-1.5 block">Vendedor / Canal *</label>
          <select name="seller_type" value={form.seller_type} onChange={handleChange}>
            <option value="Rober">Rober ({roberPctLabel}% / {crisPctLabel}%)</option>
            <option value="Cris">Cris ({roberPctLabel}% / {crisPctLabel}%)</option>
            <option value="External">Vendedor Externo / Revendedor (50% / 50%)</option>
          </select>
        </div>
      </div>

      {/* Campos si es Vendedor Externo */}
      {isExternal && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 rounded-xl border border-amber-500/30 bg-amber-950/20 animate-fade-in">
          <div>
            <label className="text-xs text-amber-300 font-semibold mb-1 flex items-center gap-1">
              <UserCheck className="w-3.5 h-3.5" />
              Nombre Vendedor Externo
            </label>
            <input
              type="text"
              name="external_seller_name"
              value={form.external_seller_name}
              onChange={handleChange}
              placeholder="ej. Juan Pérez"
              className="bg-gray-900 border-amber-500/40 text-white placeholder-gray-500 focus:border-amber-400"
            />
          </div>
          <div>
            <label className="text-xs text-amber-300 font-semibold mb-1 block">
              Comisión Vendedor (%) *
            </label>
            <div className="relative">
              <input
                type="number"
                name="commission_pct"
                value={form.commission_pct || ''}
                onChange={handleChange}
                min={0}
                max={100}
                step="0.5"
                placeholder="10"
                className="bg-gray-900 border-amber-500/40 text-white pr-8 focus:border-amber-400"
                required={isExternal}
              />
              <span className="absolute right-3 top-2.5 text-xs font-bold text-amber-400">%</span>
            </div>
          </div>
        </div>
      )}

      {/* Cliente + Producto */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="text-xs text-gray-400 mb-1.5 block">Cliente</label>
          <input type="text" name="customer_name" value={form.customer_name}
            onChange={handleChange} placeholder="Nombre del cliente" />
        </div>
        <div>
          <label className="text-xs text-gray-400 mb-1.5 block">Producto / Pieza *</label>
          <input type="text" name="product_name" value={form.product_name}
            onChange={handleChange} placeholder="Nombre del producto" required />
        </div>
      </div>

      {/* Cantidad + Precio Unitario */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="text-xs text-gray-400 mb-1.5 block">Cantidad *</label>
          <input
            type="number"
            name="quantity"
            value={form.quantity || ''}
            onChange={handleChange}
            min={1}
            step={1}
            placeholder="1"
            required
          />
        </div>
        <div>
          <label className="text-xs text-gray-400 mb-1.5 block">Precio Unitario (ARS) *</label>
          <input
            type="number"
            name="sale_price"
            value={form.sale_price || ''}
            onChange={handleChange}
            min={0}
            step="any"
            placeholder="0"
            required
          />
        </div>
      </div>

      {/* Preview Ganancia — desglose claro */}
      <div
        className="rounded-xl p-4 flex flex-col gap-2"
        style={{ background: 'rgba(30,30,60,0.5)', border: '1px solid rgba(99,102,241,0.2)' }}
      >
        <div className="flex justify-between items-center mb-1">
          <p className="text-xs font-semibold text-indigo-300 uppercase tracking-wider">Desglose de la Venta</p>
          {qty > 1 && (
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
              {qty} unidades
            </span>
          )}
        </div>

        {/* Precio Venta */}
        <div className="flex justify-between items-center">
          <span className="text-sm text-gray-300">
            Precio de Venta {qty > 1 ? `(${qty} × ${formatARS(unit_sale_price)})` : ''}
          </span>
          <span className="text-sm font-bold text-white">{formatARS(total_sale_price)}</span>
        </div>

        {/* Comisión Vendedor Externo si aplica */}
        {isExternal && total_seller_commission > 0 && (
          <div className="flex justify-between items-center">
            <span className="text-sm text-amber-300 font-medium">
              ─ Comisión Vendedor ({commission_pct}%) {qty > 1 ? `(${qty} × ${formatARS(unit_seller_commission)})` : ''}
            </span>
            <span className="text-sm font-semibold text-amber-400">−{formatARS(total_seller_commission)}</span>
          </div>
        )}

        {/* Fondo Impresora (23%) */}
        <div className="flex justify-between items-center">
          <span className="text-sm text-gray-400">
            ─ Fondo Impresora ({machineFundPctLabel}%)
          </span>
          <span className="text-sm font-medium text-blue-400">−{formatARS(distribution.machine_fund)}</span>
        </div>

        {/* Divisor */}
        <div className="border-t my-1" style={{ borderColor: 'rgba(99,102,241,0.3)' }} />

        {/* Ganancia a Repartir */}
        <div className="flex justify-between items-center">
          <span className="text-sm font-semibold text-white">
            Ganancia Repartible {!isExternal ? `(${distributablePctLabel}%)` : ''}
          </span>
          <span className={`text-base font-bold ${distribution.distributable_profit >= 0 ? 'text-indigo-300' : 'text-red-400'}`}>
            {formatARS(distribution.distributable_profit)}
          </span>
        </div>

        {/* Splits */}
        {distribution.distributable_profit > 0 && (
          <>
            <div className="grid grid-cols-2 gap-2 mt-1 pt-2 border-t" style={{ borderColor: 'rgba(55,65,81,0.4)' }}>
              <div
                className="flex flex-col items-center p-2 rounded-lg"
                style={{ background: 'rgba(124,58,237,0.15)' }}
              >
                <span className="text-xs text-gray-400 mb-0.5">
                  Rober {isExternal ? '(50%)' : `(${roberPctLabel}% · ${(distribution.rober_effective_pct * 100).toFixed(1).replace('.', ',')}%)`}
                </span>
                <span className="text-sm font-bold text-purple-300">{formatARS(distribution.rober)}</span>
              </div>
              <div
                className="flex flex-col items-center p-2 rounded-lg"
                style={{ background: 'rgba(16,185,129,0.15)' }}
              >
                <span className="text-xs text-gray-400 mb-0.5">
                  Cris {isExternal ? '(50%)' : `(${crisPctLabel}% · ${(distribution.cris_effective_pct * 100).toFixed(1).replace('.', ',')}%)`}
                </span>
                <span className="text-sm font-bold text-emerald-300">{formatARS(distribution.cris)}</span>
              </div>
            </div>
            <div className="flex justify-between items-center pt-2 mt-1 border-t border-emerald-500/20">
              <div className="flex flex-col">
                <span className="text-xs font-bold text-emerald-300">Total a transferir a Cris</span>
                <span className="text-[10px] text-gray-400">
                  Cris: {formatARS(distribution.cris)} · Fondo Impresora: {formatARS(distribution.machine_fund)}
                </span>
              </div>
              <span className="text-sm font-extrabold text-emerald-300">
                {formatARS(distribution.cris_transfer)}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Notas */}
      <div>
        <label className="text-xs text-gray-400 mb-1.5 block">Notas</label>
        <textarea name="notes" value={form.notes} onChange={handleChange}
          rows={2} placeholder="Observaciones opcionales..." className="resize-none" />
      </div>

      {error && (
        <div className="bg-red-950/60 border border-red-800/50 rounded-lg px-4 py-3 text-red-300 text-sm">
          {error}
        </div>
      )}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => router.push('/sales')}
          className="btn btn-secondary flex-1"
        >
          Cancelar
        </button>
        <button
          type="submit"
          id="submit-sale-btn"
          disabled={isPending}
          className="btn btn-primary flex-1"
        >
          {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          {isPending
            ? 'Registrando...'
            : qty > 1
            ? `Registrar Venta (${qty} unidades)`
            : 'Registrar Venta'}
        </button>
      </div>
    </form>
  )
}
