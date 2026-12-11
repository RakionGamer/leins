import React, { useState, useEffect, useMemo } from 'react';
import Modal from '../../../components/Modal';
import AccountSelect from '../../../components/accounting/AccountSelect';
import { createPayrollSlip } from '../../../services/payrollApi';
import { getAccounts, getCostCenters } from '../../../services/accountingApi';
import { toast } from '../../../components/Toaster';
import { PlusIcon, DocumentTextIcon, TagIcon } from '@heroicons/react/24/outline';

const clp = (v) =>
   new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(v || 0));

const toMonthStr = (year, month) => {
   const y = year || new Date().getFullYear();
   const m = month || new Date().getMonth() + 1;
   return `${y}-${String(m).padStart(2, '0')}`;
};

export default function PayrollSlipFormModal({
   isOpen,
   onClose,
   entityId,
   employees = [],
   defaultYear,
   defaultMonth,
   onOpenNewEmployee,
   onSaved,
}) {
   const [employeeId, setEmployeeId] = useState('');
   const [periodStr, setPeriodStr] = useState(() => toMonthStr(defaultYear, defaultMonth));
   const [expenseAccountId, setExpenseAccountId] = useState('');
   const [costCenter, setCostCenter] = useState('');
   const [costCenters, setCostCenters] = useState([]);

   // Campos directos estilo Chipax
   const [fields, setFields] = useState({
      cesantia_trabajador: '',
      cesantia_empleador: '',
      impuesto_unico: '',
      salud: '',
      liquido_a_recibir: '',
      mutual: '',
      afp: '',
      sis: '',
   });

   const [saving, setSaving] = useState(false);

   useEffect(() => {
      if (!isOpen || !entityId) return;
      setPeriodStr(toMonthStr(defaultYear, defaultMonth));
      setCostCenter('');
      setFields({
         cesantia_trabajador: '',
         cesantia_empleador: '',
         impuesto_unico: '',
         salud: '',
         liquido_a_recibir: '',
         mutual: '',
         afp: '',
         sis: '',
      });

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
      const n = (v) => Math.max(0, Number(v) || 0);
      const liquido = n(fields.liquido_a_recibir);
      const afp = n(fields.afp);
      const salud = n(fields.salud);
      const cesTrab = n(fields.cesantia_trabajador);
      const impUnico = n(fields.impuesto_unico);
      const cesEmp = n(fields.cesantia_empleador);
      const sis = n(fields.sis);
      const mutual = n(fields.mutual);

      const leyesSociales = afp + salud + cesTrab + cesEmp + sis + mutual;
      const costoEmpresa = liquido + leyesSociales + impUnico;
      return { liquido, leyesSociales, impUnico, costoEmpresa };
   }, [fields]);

   const setField = (key, value) => setFields((prev) => ({ ...prev, [key]: value }));

   const handleSubmit = async (e) => {
      e.preventDefault();
      if (!employeeId) {
         toast.error('Selecciona un empleado');
         return;
      }
      if (!periodStr) {
         toast.error('Selecciona un período');
         return;
      }
      if (totals.costoEmpresa <= 0) {
         toast.error('Ingresa el Líquido a Recibir mayor a $0');
         return;
      }

      const [yStr, mStr] = periodStr.split('-');
      setSaving(true);
      try {
         const res = await createPayrollSlip(entityId, {
            employee_contact_id: Number(employeeId),
            period_year: Number(yStr),
            period_month: Number(mStr),
            expense_account_id: expenseAccountId ? Number(expenseAccountId) : null,
            cost_center: costCenter || null,
            liquido_a_recibir: Number(fields.liquido_a_recibir) || 0,
            afp: Number(fields.afp) || 0,
            salud: Number(fields.salud) || 0,
            cesantia_trabajador: Number(fields.cesantia_trabajador) || 0,
            impuesto_unico: Number(fields.impuesto_unico) || 0,
            cesantia_empleador: Number(fields.cesantia_empleador) || 0,
            sis: Number(fields.sis) || 0,
            mutual: Number(fields.mutual) || 0,
         });
         toast.success('Remuneración guardada y contabilizada');
         onSaved?.(res.item);
         onClose?.();
      } catch (err) {
         toast.error(err.message || 'Error al guardar la remuneración');
      } finally {
         setSaving(false);
      }
   };

   const inputCls =
      'w-full h-10 px-3 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] focus:outline-none focus:border-[#1F6BFF] tabular-nums';

   return (
      <Modal isOpen={isOpen} onClose={onClose} title="Agregar Remuneración" maxWidth="max-w-4xl">
         <form onSubmit={handleSubmit} className="space-y-6 text-[#0A1A3F]">
            {/* SECCIÓN 1: DATOS BÁSICOS */}
            <div className="space-y-4">
               <div className="flex items-center gap-2 pb-2 border-b border-[#EFF3FF]">
                  <DocumentTextIcon className="w-4 h-4 text-[#1F6BFF]" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#0A1A3F]">Datos Básicos</h4>
               </div>

               {/* Período y Empleado */}
               <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                     <label className="block text-[11px] font-bold text-[#55607A] mb-1">Período *</label>
                     <input
                        type="month"
                        required
                        value={periodStr}
                        onChange={(e) => setPeriodStr(e.target.value)}
                        className={inputCls}
                     />
                  </div>
                  <div>
                     <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-[#55607A]">Empleado *</label>
                        <button
                           type="button"
                           onClick={onOpenNewEmployee}
                           className="inline-flex items-center gap-1 text-[11px] text-[#1F6BFF] hover:underline font-bold cursor-pointer"
                        >
                           <PlusIcon className="w-3 h-3" /> Nuevo trabajador
                        </button>
                     </div>
                     <select
                        required
                        value={employeeId}
                        onChange={(e) => setEmployeeId(e.target.value)}
                        className={inputCls}
                     >
                        <option value="">Selecciona un empleado</option>
                        {activeEmployees.map((emp) => (
                           <option key={emp.id} value={emp.id}>
                              {emp.name} ({emp.rut})
                           </option>
                        ))}
                     </select>
                  </div>
               </div>

               {/* Campos numéricos estilo Chipax */}
               <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                     <label className="block text-[11px] font-bold text-[#55607A] mb-1">Cesantía</label>
                     <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={fields.cesantia_trabajador}
                        onChange={(e) => setField('cesantia_trabajador', e.target.value)}
                        className={inputCls}
                     />
                  </div>
                  <div>
                     <label className="flex items-center gap-1.5 text-[11px] font-bold text-[#55607A] mb-1">
                        <span>Cesantía Empleador</span>
                        <span className="px-1.5 py-0.2 rounded bg-[#EEF3FF] text-[#1F6BFF] text-[9px] font-black">AP</span>
                     </label>
                     <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={fields.cesantia_empleador}
                        onChange={(e) => setField('cesantia_empleador', e.target.value)}
                        className={inputCls}
                     />
                  </div>
                  <div>
                     <label className="block text-[11px] font-bold text-[#55607A] mb-1">Impuesto Único</label>
                     <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={fields.impuesto_unico}
                        onChange={(e) => setField('impuesto_unico', e.target.value)}
                        className={inputCls}
                     />
                  </div>
                  <div>
                     <label className="block text-[11px] font-bold text-[#55607A] mb-1">Isapre / Fonasa</label>
                     <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={fields.salud}
                        onChange={(e) => setField('salud', e.target.value)}
                        className={inputCls}
                     />
                  </div>

                  <div>
                     <label className="block text-[11px] font-bold text-[#0A1A3F] mb-1">Líquido a Recibir *</label>
                     <input
                        type="number"
                        min="0"
                        required
                        placeholder="0"
                        value={fields.liquido_a_recibir}
                        onChange={(e) => setField('liquido_a_recibir', e.target.value)}
                        className="w-full h-10 px-3 text-xs font-bold rounded-xl border-2 border-[#1F6BFF]/40 bg-white text-[#0A1A3F] focus:outline-none focus:border-[#1F6BFF] tabular-nums"
                     />
                  </div>
                  <div>
                     <label className="flex items-center gap-1.5 text-[11px] font-bold text-[#55607A] mb-1">
                        <span>Mutual</span>
                        <span className="px-1.5 py-0.2 rounded bg-[#EEF3FF] text-[#1F6BFF] text-[9px] font-black">AP</span>
                     </label>
                     <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={fields.mutual}
                        onChange={(e) => setField('mutual', e.target.value)}
                        className={inputCls}
                     />
                  </div>
                  <div>
                     <label className="block text-[11px] font-bold text-[#55607A] mb-1">Previsión (AFP)</label>
                     <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={fields.afp}
                        onChange={(e) => setField('afp', e.target.value)}
                        className={inputCls}
                     />
                  </div>
                  <div>
                     <label className="flex items-center gap-1.5 text-[11px] font-bold text-[#55607A] mb-1">
                        <span>Seguro Invalidez</span>
                        <span className="px-1.5 py-0.2 rounded bg-[#EEF3FF] text-[#1F6BFF] text-[9px] font-black">AP</span>
                     </label>
                     <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={fields.sis}
                        onChange={(e) => setField('sis', e.target.value)}
                        className={inputCls}
                     />
                  </div>
               </div>
            </div>

            {/* SECCIÓN 2: CLASIFICACIÓN */}
            <div className="space-y-4">
               <div className="flex items-center gap-2 pb-2 border-b border-[#EFF3FF]">
                  <TagIcon className="w-4 h-4 text-[#1F6BFF]" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#0A1A3F]">Clasificación</h4>
               </div>

               <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                     <label className="block text-[11px] font-bold text-[#55607A] mb-1">
                        Centro de Costo / Línea de Negocio
                     </label>
                     {costCenters.length > 0 ? (
                        <select
                           value={costCenter}
                           onChange={(e) => setCostCenter(e.target.value)}
                           className={inputCls}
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
                           placeholder="Ej: Asesoría Legal, Administración"
                           className={inputCls}
                        />
                     )}
                  </div>

                  <div>
                     <label className="block text-[11px] font-bold text-[#55607A] mb-1">Cuenta Contable *</label>
                     <AccountSelect
                        value={expenseAccountId}
                        onChange={(val) => setExpenseAccountId(val)}
                        placeholder="61.04.20 Gastos en Personal"
                     />
                  </div>
               </div>
            </div>

            {/* RESUMEN EN VIVO */}
            <div className="grid grid-cols-3 gap-3 bg-[#F8FAFF] p-4 rounded-2xl border border-[#E2EAFD]">
               <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Costo Empresa</div>
                  <div className="text-lg font-black font-nunito text-[#1F6BFF] tabular-nums">{clp(totals.costoEmpresa)}</div>
               </div>
               <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Previred (Leyes Soc.)</div>
                  <div className="text-lg font-black font-nunito text-violet-600 tabular-nums">{clp(totals.leyesSociales)}</div>
               </div>
               <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Líquido a Pagar</div>
                  <div className="text-lg font-black font-nunito text-emerald-600 tabular-nums">{clp(totals.liquido)}</div>
               </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-[#EFF3FF]">
               <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-bold text-[#55607A] hover:bg-[#EEF3FF] rounded-full transition-colors cursor-pointer"
               >
                  Cancelar
               </button>
               <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 bg-[#1F6BFF] text-white text-xs font-black rounded-full hover:bg-[#1657D7] shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
               >
                  {saving ? 'Guardando...' : 'Guardar'}
               </button>
            </div>
         </form>
      </Modal>
   );
}
