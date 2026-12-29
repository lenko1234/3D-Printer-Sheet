'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { REVENUE_DISTRIBUTION, calculatePieceCost, formatARS } from '@/lib/calculations'
import { saveProduct, deleteProduct, updateProduct, getMaterials, getProducts } from '@/lib/actions'
import type { Material, MaterialInput, SettingsMap, Product } from '@/types/database'
import {
  Plus, Trash2, Save, ShoppingCart, Calculator,
  Package, Zap, Wrench, ChevronRight, X, Check,
} from 'lucide-react'
import Link from 'next/link'

interface MaterialRow {
  id: string
  material_id: string
  weight_grams: number
}

interface DraftState {
  rows: MaterialRow[]
  printHours: number
  margin: number
  laborPerPiece: number
  customSuggestedPrice: number | null
  productName: string
}

interface Props {
  initialMaterials: Material[]
  initialProducts: Product[]
  settings: SettingsMap
  userProfile: { role: string; display_name: string } | null
}

export default function CalculatorClient({
  initialMaterials, initialProducts, settings, userProfile,
}: Props) {
  const [materials] = useState<Material[]>(initialMaterials)
  const [products, setProducts] = useState<Product[]>(initialProducts)
  const [rows, setRows] = useState<MaterialRow[]>([
    { id: crypto.randomUUID(), material_id: materials[0]?.id ?? '', weight_grams: 0 },
  ])
  const [printHours, setPrintHours] = useState(1)
  const [margin, setMargin] = useState(settings.default_margin)
  const [laborPerPiece, setLaborPerPiece] = useState(0)
  const [customSuggestedPrice, setCustomSuggestedPrice] = useState<number | null>(null)
  const [editingSuggestedPrice, setEditingSuggestedPrice] = useState(false)
  const [tempSuggestedPrice, setTempSuggestedPrice] = useState('')
  const [productName, setProductName] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedMsg, setSavedMsg] = useState(false)

  // Estado para edición de producto existente del catálogo
  const [editingProductId, setEditingProductId] = useState<string | null>(null)
  const [draftState, setDraftState] = useState<DraftState | null>(null)
  const calculatorCardRef = useRef<HTMLDivElement>(null)
  const activeCardRef = useRef<HTMLDivElement>(null)

  const supabase = createClient()

  const materialInputs: MaterialInput[] = rows
    .filter((r) => r.material_id && r.weight_grams > 0)
    .map((r) => {
      const mat = materials.find((m) => m.id === r.material_id)
      return {
        material_id: r.material_id,
        weight_grams: r.weight_grams,
        price_per_kg: mat?.price_per_kg ?? 0,
        name: mat?.name,
        color: mat?.color ?? undefined,
      }
    })

  const breakdown = calculatePieceCost(materialInputs, printHours, settings, margin, laborPerPiece)
  const finalSuggestedPrice = customSuggestedPrice !== null ? customSuggestedPrice : breakdown.suggested_price
  const totalWeight = rows.reduce((s, r) => s + (r.weight_grams || 0), 0)

  // Ref que mantiene el estado actual siempre fresco para event listeners y callbacks async
  const currentStateRef = useRef({
    editingProductId,
    productName,
    rows,
    printHours,
    margin,
    laborPerPiece,
    customSuggestedPrice,
    finalSuggestedPrice,
    draftState,
  })

  useEffect(() => {
    currentStateRef.current = {
      editingProductId,
      productName,
      rows,
      printHours,
      margin,
      laborPerPiece,
      customSuggestedPrice,
      finalSuggestedPrice,
      draftState,
    }
  })

  function addRow() {
    setRows((prev) => [
      ...prev,
      { id: crypto.randomUUID(), material_id: materials[0]?.id ?? '', weight_grams: 0 },
    ])
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((r) => r.id !== id))
  }

  function updateRow(id: string, field: keyof MaterialRow, value: string | number) {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)),
    )
  }

  const saveCurrentEditingProduct = useCallback(async (id: string) => {
    const curr = currentStateRef.current
    const nameToSave = curr.productName.trim()
    if (!nameToSave) return

    const matInputs: MaterialInput[] = curr.rows
      .filter((r) => r.material_id && r.weight_grams > 0)
      .map((r) => {
        const mat = materials.find((m) => m.id === r.material_id)
        return {
          material_id: r.material_id,
          weight_grams: r.weight_grams,
          price_per_kg: mat?.price_per_kg ?? 0,
        }
      })

    const b = calculatePieceCost(matInputs, curr.printHours, settings, curr.margin, curr.laborPerPiece)
    const priceToSave = curr.customSuggestedPrice !== null ? curr.customSuggestedPrice : b.suggested_price
    const costProd = b.cost_filament + b.cost_electricity + b.cost_labor
    const effMargin = costProd > 0 ? (priceToSave - costProd) / costProd : curr.margin

    try {
      await updateProduct({
        id,
        name: nameToSave,
        materials: curr.rows
          .filter((r) => r.material_id && r.weight_grams > 0)
          .map((r) => ({ material_id: r.material_id, weight_grams: r.weight_grams })),
        print_hours: curr.printHours,
        cost_filament: b.cost_filament,
        cost_electricity: b.cost_electricity,
        cost_machine: b.cost_machine,
        cost_labor: b.cost_labor,
        calculated_cost: costProd,
        suggested_price: priceToSave,
        margin: effMargin,
      })
      const fresh = await getProducts()
      setProducts(fresh as Product[])
    } catch (err) {
      console.error('Error actualizando producto:', err)
    }
  }, [materials, settings])

  const exitEditingMode = useCallback(async () => {
    const curr = currentStateRef.current
    if (!curr.editingProductId) return

    const idToSave = curr.editingProductId
    setEditingProductId(null)

    await saveCurrentEditingProduct(idToSave)

    const d = curr.draftState
    if (d) {
      setRows(d.rows)
      setPrintHours(d.printHours)
      setMargin(d.margin)
      setLaborPerPiece(d.laborPerPiece)
      setCustomSuggestedPrice(d.customSuggestedPrice)
      setProductName(d.productName)
      setDraftState(null)
    }
  }, [saveCurrentEditingProduct])

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const curr = currentStateRef.current
      if (!curr.editingProductId) return

      const target = e.target as HTMLElement
      const isInsideCalculator = calculatorCardRef.current?.contains(target)
      const isInsideActiveCard = activeCardRef.current?.contains(target)

      if (!isInsideCalculator && !isInsideActiveCard) {
        exitEditingMode()
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [exitEditingMode])

  async function handleSelectProduct(p: Product) {
    const curr = currentStateRef.current
    if (curr.editingProductId === p.id) {
      await exitEditingMode()
      return
    }

    if (curr.editingProductId) {
      await saveCurrentEditingProduct(curr.editingProductId)
    } else {
      setDraftState({
        rows: curr.rows,
        printHours: curr.printHours,
        margin: curr.margin,
        laborPerPiece: curr.laborPerPiece,
        customSuggestedPrice: curr.customSuggestedPrice,
        productName: curr.productName,
      })
    }

    setEditingProductId(p.id)
    setProductName(p.name)
    setPrintHours(p.print_hours)
    setMargin(p.margin)
    setLaborPerPiece(p.cost_labor)
    setCustomSuggestedPrice(p.suggested_price)

    if (p.product_materials && p.product_materials.length > 0) {
      setRows(
        p.product_materials.map((pm) => ({
          id: crypto.randomUUID(),
          material_id: pm.material_id,
          weight_grams: pm.weight_grams,
        })),
      )
    } else {
      setRows([
        {
          id: crypto.randomUUID(),
          material_id: materials[0]?.id ?? '',
          weight_grams: p.weight_grams || 0,
        },
      ])
    }
  }

  async function handleSave() {
    if (!productName.trim()) return
    setSaving(true)
    try {
      if (editingProductId) {
        await exitEditingMode()
        setSavedMsg(true)
        setTimeout(() => setSavedMsg(false), 3000)
        return
      }
      const costProduction = breakdown.cost_filament + breakdown.cost_electricity + breakdown.cost_labor
      const effectiveMargin = costProduction > 0 ? (finalSuggestedPrice - costProduction) / costProduction : margin
      await saveProduct({
        name: productName.trim(),
        materials: rows
          .filter((r) => r.material_id && r.weight_grams > 0)
          .map((r) => ({ material_id: r.material_id, weight_grams: r.weight_grams })),
        print_hours: printHours,
        cost_filament: breakdown.cost_filament,
        cost_electricity: breakdown.cost_electricity,
        cost_machine: breakdown.cost_machine,
        cost_labor: breakdown.cost_labor,
        calculated_cost: costProduction,
        suggested_price: finalSuggestedPrice,
        margin: effectiveMargin,
      })
      setSavedMsg(true)
      setProductName('')
      const fresh = await getProducts()
      setProducts(fresh as Product[])
      setTimeout(() => setSavedMsg(false), 3000)
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteProduct(id: string) {
    if (!confirm('¿Eliminar este producto del catálogo?')) return
    try {
      await deleteProduct(id)
      setProducts((prev) => prev.filter((p) => p.id !== id))
    } catch (err) {
      console.error('Error eliminando producto:', err)
    }
  }

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* ── Calculadora ── */}
        <div ref={calculatorCardRef} className="glass-card p-5 flex flex-col gap-5">
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-indigo-400" />
            <h2 className="text-base font-bold text-white">Calculadora de Costos</h2>
          </div>

          {/* Materiales */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-gray-300">Filamentos</label>
              <button onClick={addRow} className="btn btn-secondary btn-sm gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Agregar
              </button>
            </div>
            {rows.map((row) => (
              <div key={row.id} className="flex gap-2 items-center">
                <select
                  value={row.material_id}
                  onChange={(e) => updateRow(row.id, 'material_id', e.target.value)}
                  className="flex-1 text-sm"
                  style={{ minWidth: 0 }}
                >
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} — {formatARS(m.price_per_kg)}/kg
                    </option>
                  ))}
                </select>
                <div className="relative flex-shrink-0 w-28">
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={row.weight_grams || ''}
                    onChange={(e) => updateRow(row.id, 'weight_grams', parseFloat(e.target.value) || 0)}
                    placeholder="0 g"
                    className="text-sm pr-6"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-500 pointer-events-none">g</span>
                </div>
                {rows.length > 1 && (
                  <button
                    onClick={() => removeRow(row.id)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-500 hover:text-red-400 hover:bg-red-950/40 transition-all flex-shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Horas y Margen */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-gray-400 mb-1.5 block">Horas de impresión</label>
              <div className="relative">
                <input
                  type="number" min={0} step={0.5}
                  value={printHours || ''}
                  onChange={(e) => setPrintHours(parseFloat(e.target.value) || 0)}
                  className="pr-8 text-sm"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 pointer-events-none">hs</span>
              </div>
            </div>
            <div>
              <label className="text-xs text-gray-400 mb-1.5 block">Margen de ganancia</label>
              <div className="relative">
                <input
                  type="number" min={0} max={500} step={5}
                  value={margin === 0 ? '' : (Math.round(margin * 100) || '')}
                  onChange={(e) => {
                    const val = e.target.value
                    setMargin(val === '' ? 0 : (parseFloat(val) || 0) / 100)
                    setCustomSuggestedPrice(null)
                  }}
                  placeholder="40"
                  className="pr-8 text-sm"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 pointer-events-none">%</span>
              </div>
            </div>
          </div>

          <div
            className="rounded-xl p-4 flex flex-col gap-2.5"
            style={{ background: 'rgba(30,30,60,0.5)', border: '1px solid rgba(99,102,241,0.2)' }}
          >
            <p className="text-xs font-semibold text-indigo-300 mb-1 uppercase tracking-wider">Desglose de Costos</p>
            <CostRow
              icon={<Package className="w-3.5 h-3.5 text-amber-400" />}
              label={`Filamento (${totalWeight}g)`}
              value={breakdown.cost_filament}
            />
            <CostRow
              icon={<Zap className="w-3.5 h-3.5 text-yellow-400" />}
              label={`Electricidad ($${settings.electricity_per_hour}/h × ${printHours}h)`}
              value={breakdown.cost_electricity}
            />
            <EditableCostRow
              icon={<ChevronRight className="w-3.5 h-3.5 text-gray-400" />}
              label="Embalaje por pieza"
              value={breakdown.cost_labor}
              onSave={(val) => setLaborPerPiece(val)}
            />
            <div className="border-t border-indigo-900/50 mt-1 pt-2.5 flex items-center justify-between">
              <span className="text-sm font-semibold text-white">Costo Producción</span>
              <span className="text-sm font-bold text-white">{formatARS(breakdown.cost_filament + breakdown.cost_electricity + breakdown.cost_labor)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-blue-300 flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5" />
                Fondo Impresora ({Math.round(REVENUE_DISTRIBUTION.machine_fund_pct * 100)}% del precio)
              </span>
              <span className="text-xs font-semibold text-blue-400">
                {formatARS(finalSuggestedPrice * REVENUE_DISTRIBUTION.machine_fund_pct)}
              </span>
            </div>
            <div className="border-t border-indigo-900/50 mt-1 pt-2.5 flex items-center justify-between">
              <span className="text-sm font-semibold text-indigo-300">Precio Venta Sugerido</span>
              {editingSuggestedPrice ? (
                <div className="flex items-center gap-1 text-lg font-bold text-indigo-300">
                  <span>$</span>
                  <input
                    type="number"
                    autoFocus
                    min={0}
                    step={50}
                    value={tempSuggestedPrice}
                    onChange={(e) => setTempSuggestedPrice(e.target.value)}
                    onBlur={() => {
                      const num = parseFloat(tempSuggestedPrice)
                      if (!isNaN(num)) {
                        setCustomSuggestedPrice(num)
                        const costProd = breakdown.cost_filament + breakdown.cost_electricity + breakdown.cost_labor
                        if (costProd > 0) {
                          setMargin((num - costProd) / costProd)
                        }
                      }
                      setEditingSuggestedPrice(false)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const num = parseFloat(tempSuggestedPrice)
                        if (!isNaN(num)) {
                          setCustomSuggestedPrice(num)
                          const costProd = breakdown.cost_filament + breakdown.cost_electricity + breakdown.cost_labor
                          if (costProd > 0) {
                            setMargin((num - costProd) / costProd)
                          }
                        }
                        setEditingSuggestedPrice(false)
                      }
                    }}
                    className="w-24 text-right p-0 bg-transparent border-b border-indigo-400 focus:outline-none text-lg font-bold text-indigo-300"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTempSuggestedPrice(String(Math.round(finalSuggestedPrice)))
                    setEditingSuggestedPrice(true)
                  }}
                  className="text-lg font-bold text-indigo-300 flex-shrink-0 hover:text-indigo-200 transition-colors border-none bg-transparent cursor-pointer p-0 text-right"
                  title="Hacé click para modificar el precio de venta sugerido"
                >
                  {formatARS(finalSuggestedPrice)}
                </button>
              )}
            </div>
          </div>

          {/* Guardar en catálogo */}
          <div className="flex flex-col gap-2">
            {editingProductId && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-indigo-950/60 border border-indigo-500/30 text-xs text-indigo-300">
                <span>✏️ Editando: <strong>{productName}</strong></span>
                <button
                  type="button"
                  onClick={exitEditingMode}
                  className="text-xs text-indigo-400 hover:text-indigo-200 underline cursor-pointer"
                >
                  Guardar y Volver
                </button>
              </div>
            )}
            <input
              type="text"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="Nombre del producto..."
              className="text-sm"
            />
            <button
              id="save-product-btn"
              onClick={handleSave}
              disabled={saving || !productName.trim() || materialInputs.length === 0}
              className="btn btn-primary"
            >
              {editingProductId ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
              {saving
                ? 'Guardando...'
                : editingProductId
                ? 'Guardar Cambios'
                : 'Guardar en Catálogo'}
            </button>
            {savedMsg && (
              <p className="text-xs text-emerald-400 text-center">
                ✓ {editingProductId ? 'Producto actualizado' : 'Producto guardado en el catálogo'}
              </p>
            )}
          </div>
        </div>

        {/* ── Catálogo ── */}
        <div className="glass-card p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Package className="w-5 h-5 text-emerald-400" />
              <h2 className="text-base font-bold text-white">Catálogo de Productos</h2>
            </div>
            <span className="badge" style={{ background: 'rgba(16,185,129,0.15)', color: '#6ee7b7', border: '1px solid rgba(16,185,129,0.25)' }}>
              {products.length} piezas
            </span>
          </div>

          {products.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-3 text-center">
              <Package className="w-10 h-10 text-gray-700" />
              <p className="text-sm text-gray-500">Aún no hay productos guardados.</p>
              <p className="text-xs text-gray-600">Calculá una pieza y guardala para verla aquí.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2 overflow-y-auto max-h-[520px] pr-1">
              {products.map((p) => {
                const isEditingThis = editingProductId === p.id
                return (
                  <div
                    key={p.id}
                    ref={isEditingThis ? activeCardRef : null}
                    onClick={() => handleSelectProduct(p)}
                    className={`relative flex items-center justify-between gap-3 p-3 pr-8 rounded-xl transition-all cursor-pointer group ${
                      isEditingThis
                        ? 'ring-2 ring-indigo-500 bg-indigo-950/50 shadow-lg shadow-indigo-950/50'
                        : 'hover:bg-gray-800/40'
                    }`}
                    style={{
                      border: isEditingThis ? '1px solid rgba(129,140,248,0.7)' : '1px solid rgba(55,65,81,0.4)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleDeleteProduct(p.id)
                      }}
                      className="absolute top-2.5 right-2.5 w-5 h-5 flex items-center justify-center rounded-md text-gray-500 hover:text-red-400 hover:bg-red-950/50 transition-all opacity-60 group-hover:opacity-100 z-10"
                      title="Eliminar producto del catálogo"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-white truncate">{p.name}</p>
                        {isEditingThis && (
                          <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                            Editando
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500">
                        {p.weight_grams}g · {p.print_hours}h · Margen {Math.round(p.margin * 100)}%
                      </p>
                      <p className="text-xs text-gray-500">
                        Costo Producción: {formatARS(p.cost_filament + p.cost_electricity + p.cost_labor)}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-base font-bold text-indigo-300">{formatARS(p.suggested_price)}</p>
                      <Link
                        href={`/sales/new?product_id=${p.id}&product_name=${encodeURIComponent(p.name)}&sale_price=${p.suggested_price}&total_cost=${p.cost_filament + p.cost_electricity + p.cost_labor}&cost_filament=${p.cost_filament}&cost_electricity=${p.cost_electricity}&cost_machine=${p.cost_machine}&cost_labor=${p.cost_labor}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300 transition-colors"
                      >
                        <ShoppingCart className="w-3 h-3" /> Vender
                      </Link>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function CostRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        {icon}
        <span className="text-xs text-gray-400 truncate">{label}</span>
      </div>
      <span className="text-xs font-semibold text-gray-200 flex-shrink-0">{formatARS(value)}</span>
    </div>
  )
}

function EditableCostRow({
  icon,
  label,
  value,
  onSave,
}: {
  icon: React.ReactNode
  label: string
  value: number
  onSave: (val: number) => void
}) {
  const [editing, setEditing] = useState(false)
  const [tempVal, setTempVal] = useState(String(value))

  if (editing) {
    return (
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {icon}
          <span className="text-xs text-gray-400 truncate">{label}</span>
        </div>
        <div className="flex items-center gap-1 text-xs font-semibold text-gray-200">
          <span>$</span>
          <input
            type="number"
            autoFocus
            min={0}
            step={10}
            value={tempVal}
            onChange={(e) => setTempVal(e.target.value)}
            onBlur={() => {
              onSave(parseFloat(tempVal) || 0)
              setEditing(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                onSave(parseFloat(tempVal) || 0)
                setEditing(false)
              }
            }}
            className="w-16 text-right p-0 bg-transparent border-b border-indigo-400 focus:outline-none text-xs font-semibold text-gray-200"
          />
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        {icon}
        <span className="text-xs text-gray-400 truncate">{label}</span>
      </div>
      <button
        type="button"
        onClick={() => {
          setTempVal(String(value))
          setEditing(true)
        }}
        className="text-xs font-semibold text-gray-200 flex-shrink-0 hover:text-indigo-300 transition-colors border-none bg-transparent cursor-pointer p-0 text-right"
        title="Hacé click para modificar el costo de embalaje"
      >
        {formatARS(value)}
      </button>
    </div>
  )
}
