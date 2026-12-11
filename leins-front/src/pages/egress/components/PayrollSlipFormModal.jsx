import React, { useState, useEffect, useMemo } from 'react';
import Modal from '../../../components/Modal';
import AccountSelect from '../../../components/accounting/AccountSelect';
import { createPayrollSlip } from '../../../services/payrollApi';
import { getAccounts, getCostCenters } from '../../../services/accountingApi';
import { toast } from '../../../components/Toaster';
import { PlusIcon } from '@heroicons/react/24/outline';

const clp = (v) =>
   new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(v || 0));

const SECTIONS = [
   { key: 'HABER_IMPONIBLE', title: 'Haberes Imponibles', badge: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-500/10 dark:text-emerald-300' },
   { key: 'HABER_NO_IMPONIBLE', title: 'Haberes No Imponibles', badge: 'text-teal-700 bg-teal-50 dark:bg-teal-500/10 dark:text-teal-300' },
   { key: 'DESCUENTO_LEGAL', title: 'Descuentos Legales (Previred)', badge: 'text-amber-700 bg-amber-50 dark:bg-amber-500/10 dark:text-amber-300' },
   { key: 'IMPUESTO_UNICO', title: 'Impuesto Único (F29)', badge: 'text-rose-700 bg-rose-50 dark:bg-rose-500/10 dark:text-rose-300' },
   { key: 'OTRO_DESCUENTO', title: 'Anticipos y Otros Descuentos', badge: 'text-slate-700 bg-slate-100 dark:bg-slate-700/40 dark:text-slate-300' },
   { key: 'APORTE_PATRONAL', title: 'Aportes Patronales (Costo Empresa + Previred)', badge: 'text-violet-700 bg-violet-50 dark:bg-violet-500/10 dark:text-violet-300' },
];

export default function PayrollSlipFormModal({
   isOpen,
   onClose,
   entityId,
   employees = [],
   concepts = [],
   defaultYear,
   defaultMonth,
   onOpenNewEmployee,
   onSaved,
}) {
   const [employeeId, setEmployeeId] = useState('');
   const [periodYear, setPeriodYear] = useState(defaultYear || new Date().getFullYear());
   const [periodMonth, setPeriodMonth] = useState(defaultMonth || new Date().getMonth() + 1);
   const [expenseAccountId, setExpenseAccountId] = useState('');
   const [costCenter, setCostCenter] = useState('');
   const [costCenters, setCostCenters] = useState([]);
   const [amounts, setAmounts] = useState({});
   const [saving, setSaving] = useState(false);

   useEffect(() => {
      if (!isOpen || !entityId) return;
      setPeriodYear(defaultYear || new Date().getFullYear());
      setPeriodMonth(defaultMonth || new Date().getMonth() + 1);
      setAmounts({});
      setCostCenter('');

      getAccounts(entityId)
         .then((res) => {
            const list = res.items || res.accounts || res || [];
            const def = list.find((a) => a.code === '61.04.20') || list.find((a) => a.type === 'GASTOS' && !a.is_title);
            if (def) setExpenseAccountId(String(def.id));
         })
         .catch(() => {});

      getCostCenters({ entityId })
         .then((res) => setCostCenters(res.items || res.costCenters || res || []))
         .catch(() => setCostCenters([]));
   }, [isOpen, entityId, defaultYear, defaultMonth]);

   const activeEmployees = useMemo(() => employees.filter((e) => e.is_active !== false), [employees]);

   const totals = useMemo(() => {
      let habImp = 0;
      let habNoImp = 0;
      let descLeg = 0;
      let impUnico = 0;
      let otrosDesc = 0;
      let aportePat = 0;

      for (const c of concepts) {
         const val = Number(amounts[c.code] || 0);
         if (val <= 0) continue;
         if (c.category === 'HABER_IMPONIBLE') habImp += val;
         else if (c.category === 'HABER_NO_IMPONIBLE') habNoImp += val;
         else if (c.category === 'DESCUENTO_LEGAL') descLeg += val;
         else if (c.category === 'IMPUESTO_UNICO') impUnico += val;
         else if (c.category === 'OTRO_DESCUENTO') otrosDesc += val;
         else if (c.category === 'APORTE_PATRONAL') aportePat += val;
      }

      const totalHaberes = habImp + habNoImp;
      const totalDescuentos = descLeg + impUnico + otrosDesc;
      const liquido = totalHaberes - totalDescuentos;
      const leyesSociales = descLeg + aportePat;
      const costoEmpresa = totalHaberes + aportePat;

      return { totalHaberes, descLeg, impUnico, otrosDesc, aportePat, liquido, leyesSociales, costoEmpresa };
   }, [concepts, amounts]);

   const handleSubmit = async (e) => {
      e.preventDefault();
      if (!employeeId) {
         toast.error('Selecciona un trabajador');
         return;
      }
      if (totals.costoEmpresa <= 0) {
         toast.error('Ingresa al menos un haber mayor a $0');
         return;
      }
      if (totals.liquido < 0) {
         toast.error('El líquido a pagar no puede ser negativo');
         return;
      }

      const items = concepts
         .map((c) => ({
            concept_code: c.code,
            label: c.name,
            category: c.category,
            bucket: c.bucket,
            amount: Number(amounts[c.code] || 0),
         }))
         .filter((it) => it.amount > 0);

      setSaving(true);
      try {
         const res = await createPayrollSlip(entityId, {
            employee_contact_id: Number(employeeId),
            period_year: Number(periodYear),
            period_month: Number(periodMonth),
            expense_account_id: expenseAccountId ? Number(expenseAccountId) : null,
            cost_center: costCenter || null,
            items,
         });
         toast.success('Liquidación registrada y contabilizada');
         onSaved?.(res.item);
         onClose?.();
      } catch (err) {
         toast.error(err.message || 'Error al guardar la liquidación');
      } finally {
         setSaving(false);
      }
   };

   return (
      <Modal open={isOpen} onClose={onClose} title="Ingresar Liquidación de Sueldo" size="xl">
         <form onSubmit={handleSubmit} className="space-y-5">
            {/* Cabecera */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-[var(--surface-hover)]/40 p-3 rounded-xl border border-[var(--border)]">
               <div className="md:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                     <label className="text-xs font-medium text-[var(--muted)]">Trabajador *</label>
                     <button
                        type="button"
                        onClick={onOpenNewEmployee}
                        className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline font-medium"
                     >
                        <PlusIcon className="w-3.5 h-3.5" /> Nuevo trabajador
                     </button>
                  </div>
                  <select
                     required
                     value={employeeId}
                     onChange={(e) => setEmployeeId(e.target.value)}
                     className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--heading)]"
                  >
                     <option value="">Seleccionar trabajador...</option>
                     {activeEmployees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                           {emp.name} ({emp.rut})
                        </option>
                     ))}
                  </select>
               </div>

               <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">Mes</label>
                  <select
                     value={periodMonth}
                     onChange={(e) => setPeriodMonth(Number(e.target.value))}
                     className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--heading)]"
                  >
                     {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                        <option key={m} value={m}>
                           {String(m).padStart(2, '0')}
                        </option>
                     ))}
                  </select>
               </div>

               <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">Año</label>
                  <input
                     type="number"
                     min={2020}
                     max={2035}
                     value={periodYear}
                     onChange={(e) => setPeriodYear(Number(e.target.value))}
                     className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--heading)]"
                  />
               </div>

               <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">Cuenta Contable de Resultado</label>
                  <AccountSelect
                     value={expenseAccountId}
                     onChange={(val) => setExpenseAccountId(val)}
                     placeholder="61.04.20 Gastos en Personal"
                  />
               </div>

               <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">Centro de Costo (Opcional)</label>
                  {costCenters.length > 0 ? (
                     <select
                        value={costCenter}
                        onChange={(e) => setCostCenter(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--heading)]"
                     >
                        <option value="">Sin centro de costo</option>
                        {costCenters.map((cc) => (
                           <option key={cc.id} value={cc.code || cc.name}>
                              {cc.code ? `${cc.code} - ${cc.name}` : cc.name}
                           </option>
                        ))}
                     </select>
                  ) : (
                     <input
                        type="text"
                        value={costCenter}
                        onChange={(e) => setCostCenter(e.target.value)}
                        placeholder="Ej: Administración, Operaciones"
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--heading)]"
                     />
                  )}
               </div>
            </div>

            {/* Conceptos por sección */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[45vh] overflow-y-auto pr-1">
               {SECTIONS.map((sec) => {
                  const secConcepts = concepts.filter((c) => c.category === sec.key);
                  if (secConcepts.length === 0) return null;
                  return (
                     <div key={sec.key} className="rounded-xl border border-[var(--border)] p-3 space-y-2.5 bg-[var(--surface)]">
                        <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-md ${sec.badge}`}>
                           {sec.title}
                        </span>
                        <div className="space-y-2">
                           {secConcepts.map((c) => (
                              <div key={c.code} className="flex items-center justify-between gap-2">
                                 <label className="text-xs text-[var(--heading)] flex-1 truncate" title={c.name}>
                                    {c.name}
                                 </label>
                                 <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={amounts[c.code] ?? ''}
                                    onChange={(e) =>
                                       setAmounts((prev) => ({
                                          ...prev,
                                          [c.code]: e.target.value,
                                       }))
                                    }
                                    placeholder="0"
                                    className="w-32 text-right rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-sm font-mono text-[var(--heading)] focus:outline-none focus:ring-2 focus:ring-blue-500"
                                 />
                              </div>
                           ))}
                        </div>
                     </div>
                  );
               })}
            </div>

            {/* Resumen Contable en vivo */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-xl border border-[var(--border)]">
               <div>
                  <div className="text-[11px] uppercase tracking-wide text-[var(--muted)]">Total Haberes</div>
                  <div className="text-sm font-semibold text-[var(--heading)]">{clp(totals.totalHaberes)}</div>
               </div>
               <div>
                  <div className="text-[11px] uppercase tracking-wide text-[var(--muted)]">Previred (Leyes Soc.)</div>
                  <div className="text-sm font-semibold text-violet-600 dark:text-violet-400">{clp(totals.leyesSociales)}</div>
               </div>
               <div>
                  <div className="text-[11px] uppercase tracking-wide text-[var(--muted)]">Costo Empresa Total</div>
                  <div className="text-base font-bold text-blue-600 dark:text-blue-400">{clp(totals.costoEmpresa)}</div>
               </div>
               <div>
                  <div className="text-[11px] uppercase tracking-wide text-[var(--muted)]">Líquido a Pagar (Banco)</div>
                  <div className={`text-base font-bold ${totals.liquido < 0 ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'}`}>
                     {clp(totals.liquido)}
                  </div>
               </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
               <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm rounded-lg border border-[var(--border)] text-[var(--heading)] hover:bg-[var(--surface-hover)]"
               >
                  Cancelar
               </button>
               <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
               >
                  {saving ? 'Contabilizando...' : 'Guardar Liquidación'}
               </button>
            </div>
         </form>
      </Modal>
   );
}
