import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useEntityRequired } from '../../hooks/useEntityRequired';
import {
   listPayrollEmployees,
   updatePayrollEmployee,
   deletePayrollEmployee,
   listPayrollSlips,
   deletePayrollSlip,
} from '../../services/payrollApi';
import { toast } from '../../components/Toaster';
import DocumentReconcileModal from '../../components/bank/DocumentReconcileModal';
import ReconcileSuggestionsPanel from '../../components/ReconcileSuggestionsPanel';
import PayrollEmployeeModal from './components/PayrollEmployeeModal';
import PayrollEmployeeBulkModal from './components/PayrollEmployeeBulkModal';
import PayrollSlipFormModal from './components/PayrollSlipFormModal';
import PayrollSlipDetailModal from './components/PayrollSlipDetailModal';
import EmployeeLedgerModal from './components/EmployeeLedgerModal';
import {
   FiltroIcon,
   MasIcon,
   SincronizarIcon,
} from '../../components/icons/SidebarIcons';
import {
   UserPlusIcon,
   ArrowUpTrayIcon,
   EyeIcon,
   TrashIcon,
   PencilSquareIcon,
} from '@heroicons/react/24/outline';

const clp = (v) =>
   new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(v || 0));

const currentMonthStr = () => {
   const d = new Date();
   return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function RemunerationsPage() {
   const { entityId } = useEntityRequired();

   // Tabs principales estilo Chipax: Remuneraciones | Previred | Por trabajador | Trabajadores
   const [mainTab, setMainTab] = useState('remunerations');
   const [subFilter, setSubFilter] = useState('all'); // 'all' | 'pending' | 'paid'
   const [monthFilter, setMonthFilter] = useState(currentMonthStr);
   const [periodMode, setPeriodMode] = useState('all'); // 'all' por defecto para no ocultar meses anteriores
   const [search, setSearch] = useState('');

   const [loading, setLoading] = useState(false);
   const [slips, setSlips] = useState([]);
   const [kpis, setKpis] = useState({
      count: 0,
      total_costo_empresa: 0,
      total_liquido: 0,
      total_leyes_sociales: 0,
      total_pagado: 0,
      total_pendiente: 0,
   });
   const [employees, setEmployees] = useState([]);
   const [bulkEmployeeModalOpen, setBulkEmployeeModalOpen] = useState(false);

   // Modals
   const [slipFormOpen, setSlipFormOpen] = useState(false);
   const [employeeModalOpen, setEmployeeModalOpen] = useState(false);
   const [editingEmployee, setEditingEmployee] = useState(null);
   const [detailSlipId, setDetailSlipId] = useState(null);
   const [togglingEmployeeId, setTogglingEmployeeId] = useState(null);
   const [ledgerEmployeeId, setLedgerEmployeeId] = useState(null);
   const [reconcileDoc, setReconcileDoc] = useState(null);

   const [filterYear, filterMonth] = useMemo(() => {
      if (periodMode === 'all' || !monthFilter) return [undefined, undefined];
      const [y, m] = monthFilter.split('-');
      return [Number(y), Number(m)];
   }, [monthFilter, periodMode]);

   const loadData = useCallback(async () => {
      if (!entityId) return;
      setLoading(true);
      try {
         const [slipsRes, empRes] = await Promise.all([
            listPayrollSlips(entityId, {
               period_year: filterYear,
               period_month: filterMonth,
               q: search.trim() || undefined,
            }),
            listPayrollEmployees(entityId),
         ]);
         setSlips(slipsRes.items || []);
         setKpis(
            slipsRes.kpis || {
               count: 0,
               total_costo_empresa: 0,
               total_liquido: 0,
               total_leyes_sociales: 0,
               total_pagado: 0,
               total_pendiente: 0,
            }
         );
         setEmployees(empRes.items || []);
      } catch (err) {
         toast.error(err.message || 'Error al cargar remuneraciones');
      } finally {
         setLoading(false);
      }
   }, [entityId, filterYear, filterMonth, search]);

   useEffect(() => {
      loadData();
   }, [loadData]);

   const handleClearFilters = () => {
      setSearch('');
      setSubFilter('all');
      setPeriodMode('all');
      setMonthFilter(currentMonthStr());
   };

   const remunerationsOnly = useMemo(() => slips.filter((s) => !s.is_previred), [slips]);
   const previredOnly = useMemo(() => slips.filter((s) => s.is_previred), [slips]);

   const activeListBase = mainTab === 'previred' ? previredOnly : remunerationsOnly;
   const pendingCount = useMemo(
      () => activeListBase.filter((s) => s.payment_status !== 'PAID').length,
      [activeListBase]
   );

   const displayedDocs = useMemo(() => {
      if (subFilter === 'pending') return activeListBase.filter((s) => s.payment_status !== 'PAID');
      if (subFilter === 'paid') return activeListBase.filter((s) => s.payment_status === 'PAID');
      return activeListBase;
   }, [activeListBase, subFilter]);

   // Agrupación sub-auxiliar por trabajador
   const byEmployeeRows = useMemo(() => {
      const map = new Map();
      for (const emp of employees) {
         map.set(emp.rut, {
            employee: emp,
            count: 0,
            costo_empresa: 0,
            liquido: 0,
            pagado: 0,
            pendiente: 0,
         });
      }
      for (const s of remunerationsOnly) {
         const existing = map.get(s.counterparty_rut) || {
            employee: { id: null, rut: s.counterparty_rut, name: s.counterparty_name, is_active: true },
            count: 0,
            costo_empresa: 0,
            liquido: 0,
            pagado: 0,
            pendiente: 0,
         };
         existing.count += 1;
         existing.costo_empresa += s.costo_empresa;
         existing.liquido += s.liquido_a_pagar;
         existing.pagado += s.paid_amount;
         existing.pendiente += s.remaining_amount;
         map.set(s.counterparty_rut, existing);
      }
      return Array.from(map.values()).filter((r) => {
         if (!search.trim()) return true;
         const q = search.trim().toLowerCase();
         return r.employee.name?.toLowerCase().includes(q) || r.employee.rut?.toLowerCase().includes(q);
      });
   }, [employees, remunerationsOnly, search]);

   const handleDeleteSlip = async (slip) => {
      if (
         !window.confirm(
            `¿Eliminar liquidación de ${slip.counterparty_name} (${slip.period_month}/${slip.period_year})? Se anulará su asiento contable y se recalculará Previred.`
         )
      ) {
         return;
      }
      try {
         await deletePayrollSlip(entityId, slip.id);
         toast.success('Liquidación eliminada');
         loadData();
      } catch (err) {
         toast.error(err.message || 'No se pudo eliminar');
      }
   };

   const handleDeleteEmployee = async (emp) => {
      if (!window.confirm(`¿Eliminar al colaborador ${emp.name} (${emp.rut})?`)) return;
      try {
         await deletePayrollEmployee(entityId, emp.id);
         toast.success('Colaborador eliminado');
         loadData();
      } catch (err) {
         toast.error(err.message || 'No se pudo eliminar el colaborador');
      }
   };

   const handleToggleEmployeeStatus = async (emp) => {
      if (!entityId || !emp?.id || togglingEmployeeId === emp.id) return;
      const nextActive = !emp.is_active;
      setTogglingEmployeeId(emp.id);
      try {
         await updatePayrollEmployee(entityId, emp.id, { is_active: nextActive });
         setEmployees((prev) =>
            prev.map((item) => (item.id === emp.id ? { ...item, is_active: nextActive } : item))
         );
         toast.success(nextActive ? `${emp.name} activado` : `${emp.name} marcado como inactivo`);
      } catch (err) {
         toast.error(err.message || 'No se pudo actualizar el estado del colaborador');
      } finally {
         setTogglingEmployeeId(null);
      }
   };

   const openReconcile = (doc) => {
      setReconcileDoc({
         id: doc.id,
         doc_type_code: doc.doc_type_code,
         folio: doc.folio,
         counterparty_rut: doc.counterparty_rut,
         counterparty_name: doc.counterparty_name,
         total_amount: doc.liquido_a_pagar,
         remaining_amount: doc.remaining_amount,
         is_reconciled: Number(doc.remaining_amount ?? 0) <= 0,
         issue_date: doc.issue_date,
      });
   };

   return (
      <div className="space-y-6 text-[#0A1A3F] font-sans">
         {/* ========================================================
             1. BREADCRUMBS & TITULAR
             ======================================================== */}
         <div className="flex flex-col gap-4">
            <div className="flex items-center gap-1.5 text-xs text-[#8E9BB5] font-medium">
               <span>Egresos</span>
               <span>&gt;</span>
               <span className="text-[#0A1A3F]">Remuneraciones</span>
            </div>

            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
               <div>
                  <h1 className="text-3xl font-black font-nunito text-[#0A1A3F] tracking-tight">
                     Remuneraciones
                  </h1>
                  <p className="text-xs text-[#55607A] font-normal mt-1">
                     Liquidaciones de sueldo, Previred automático, sub-auxiliar por colaborador y conciliación de pagos.
                  </p>
               </div>

               {/* Pestañas superiores estilo Chipax + Leins */}
               <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex p-1 bg-[#EEF3FF] rounded-full items-center gap-1">
                     <button
                        type="button"
                        onClick={() => { setMainTab('remunerations'); setSubFilter('all'); }}
                        className={`px-4 py-1.5 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           mainTab === 'remunerations' ? 'bg-white text-[#0A1A3F] shadow-xs' : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        Remuneraciones
                     </button>
                     <button
                        type="button"
                        onClick={() => { setMainTab('previred'); setSubFilter('all'); }}
                        className={`px-4 py-1.5 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           mainTab === 'previred' ? 'bg-white text-[#0A1A3F] shadow-xs' : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        Previred ({previredOnly.length})
                     </button>
                     <button
                        type="button"
                        onClick={() => setMainTab('by_employee')}
                        className={`px-4 py-1.5 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           mainTab === 'by_employee' ? 'bg-white text-[#0A1A3F] shadow-xs' : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        Por colaborador
                     </button>
                     <button
                        type="button"
                        onClick={() => setMainTab('employees')}
                        className={`px-4 py-1.5 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           mainTab === 'employees' ? 'bg-white text-[#0A1A3F] shadow-xs' : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        Colaboradores ({employees.length})
                     </button>
                  </div>

                  <button
                     type="button"
                     onClick={() => setBulkEmployeeModalOpen(true)}
                     className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-4 py-2 transition-colors flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer"
                  >
                     <ArrowUpTrayIcon className="w-3.5 h-3.5 text-[#1F6BFF]" />
                     <span>Carga masiva</span>
                  </button>

                  <button
                     type="button"
                     onClick={() => {
                        setEditingEmployee(null);
                        setEmployeeModalOpen(true);
                     }}
                     className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-4 py-2 transition-colors flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer"
                  >
                     <UserPlusIcon className="w-3.5 h-3.5 text-[#0A1A3F]" />
                     <span>Nuevo colaborador</span>
                  </button>

                  <button
                     type="button"
                     onClick={() => setSlipFormOpen(true)}
                     className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-5 py-2 transition-colors flex items-center gap-1.5 shadow-sm whitespace-nowrap cursor-pointer"
                  >
                     <MasIcon className="w-3.5 h-3.5 stroke-white" />
                     <span>Agregar remuneración</span>
                  </button>
               </div>
            </div>
         </div>

         {/* ========================================================
             2. TARJETA DE FILTROS DE BÚSQUEDA
             ======================================================== */}
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
               <div className="flex items-center gap-2 text-sm font-bold font-nunito text-[#0A1A3F]">
                  <FiltroIcon className="w-4 h-4 text-[#0A1A3F]" />
                  <span>Filtros de búsqueda</span>
               </div>
               <div className="flex items-center gap-4">
                  <button
                     type="button"
                     onClick={handleClearFilters}
                     disabled={loading}
                     className="text-xs font-semibold text-[#55607A] hover:text-[#1F6BFF] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                     <SincronizarIcon className="w-3.5 h-3.5" />
                     <span>Limpiar filtros</span>
                  </button>

                  {mainTab !== 'employees' && (
                     <div className="inline-flex p-0.5 bg-[#EEF3FF] rounded-full items-center gap-0.5">
                        <button
                           type="button"
                           onClick={() => setPeriodMode('all')}
                           className={`px-3 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
                              periodMode === 'all'
                                 ? 'bg-white text-[#0A1A3F] shadow-xs'
                                 : 'text-[#55607A] hover:text-[#0A1A3F]'
                           }`}
                        >
                           Todos los meses
                        </button>
                        <button
                           type="button"
                           onClick={() => setPeriodMode('month')}
                           className={`px-3 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
                              periodMode === 'month'
                                 ? 'bg-white text-[#0A1A3F] shadow-xs'
                                 : 'text-[#55607A] hover:text-[#0A1A3F]'
                           }`}
                        >
                           Por mes
                        </button>
                     </div>
                  )}
               </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-12 gap-3 items-end">
               <div className="space-y-1 lg:col-span-1">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">ID Ent.</label>
                  <input
                     disabled
                     type="text"
                     value={entityId || ''}
                     className="w-full h-10 px-3 text-xs font-bold rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F]"
                  />
               </div>

               <div className="space-y-1 lg:col-span-6">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">
                     Empleado (RUT o Nombre)
                  </label>
                  <input
                     type="text"
                     value={search}
                     onChange={(e) => setSearch(e.target.value)}
                     placeholder="Ej: 12.345.678-9 o Tony Stark"
                     className="w-full h-10 px-3 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] focus:outline-none focus:border-[#1F6BFF]"
                  />
               </div>

               {mainTab !== 'employees' && periodMode === 'month' && (
                  <div className="space-y-1 lg:col-span-3">
                     <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Período</label>
                     <input
                        type="month"
                        value={monthFilter}
                        onChange={(e) => setMonthFilter(e.target.value)}
                        className="w-full h-10 px-3 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] focus:outline-none focus:border-[#1F6BFF]"
                     />
                  </div>
               )}
            </div>
         </div>

         {/* ========================================================
             3. RESUMEN DE PÁGINA (4 TARJETAS KPI)
             ======================================================== */}
         <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs">
               <div className="text-xs font-bold text-[#55607A]">Costo Empresa ({kpis.count} liq.)</div>
               <div className="text-2xl font-black font-nunito text-[#1F6BFF] mt-1 tabular-nums">
                  {clp(kpis.total_costo_empresa)}
               </div>
            </div>
            <div className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs">
               <div className="text-xs font-bold text-[#55607A]">Monto Líquido Total</div>
               <div className="text-2xl font-black font-nunito text-[#0A1A3F] mt-1 tabular-nums">
                  {clp(kpis.total_liquido)}
               </div>
            </div>
            <div className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs">
               <div className="text-xs font-bold text-[#55607A]">Pagado en Banco</div>
               <div className="text-2xl font-black font-nunito text-emerald-600 mt-1 tabular-nums">
                  {clp(kpis.total_pagado)}
               </div>
            </div>
            <div className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs">
               <div className="text-xs font-bold text-[#55607A]">Por Pagar</div>
               <div className="text-2xl font-black font-nunito text-amber-600 mt-1 tabular-nums">
                  {clp(kpis.total_pendiente)}
               </div>
            </div>
         </div>

         {/* ========================================================
             4. TABLA PRINCIPAL ESTILO CHIPAX + LEINS
             ======================================================== */}
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-6 shadow-xs space-y-4">
            {/* Sub-filtros Todas | Por pagar (N) | Pagadas */}
            {(mainTab === 'remunerations' || mainTab === 'previred') && (
               <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#EFF3FF] pb-3">
                  <div className="inline-flex p-0.5 bg-[#EEF3FF] rounded-full items-center gap-0.5">
                     <button
                        type="button"
                        onClick={() => setSubFilter('all')}
                        className={`px-3.5 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           subFilter === 'all' ? 'bg-white text-[#0A1A3F] shadow-xs' : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        Todas ({activeListBase.length})
                     </button>
                     <button
                        type="button"
                        onClick={() => setSubFilter('suggestions')}
                        className={`px-3.5 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           subFilter === 'suggestions' ? 'bg-white text-[#0A1A3F] shadow-xs' : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        Sugerencias conciliación
                     </button>
                     <button
                        type="button"
                        onClick={() => setSubFilter('pending')}
                        className={`px-3.5 py-1 text-xs font-bold rounded-full transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                           subFilter === 'pending' ? 'bg-white text-[#0A1A3F] shadow-xs' : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        <span>Por pagar</span>
                        {pendingCount > 0 && (
                           <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black">
                              {pendingCount}
                           </span>
                        )}
                     </button>
                     <button
                        type="button"
                        onClick={() => setSubFilter('paid')}
                        className={`px-3.5 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           subFilter === 'paid' ? 'bg-white text-[#0A1A3F] shadow-xs' : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        Pagadas
                     </button>
                  </div>

                  <p className="text-xs text-[#55607A]">
                     {displayedDocs.length} {mainTab === 'previred' ? 'planillas Previred' : 'remuneraciones'}
                  </p>
               </div>
            )}

            {subFilter === 'suggestions' && (mainTab === 'remunerations' || mainTab === 'previred') ? (
               <ReconcileSuggestionsPanel
                  entityId={entityId}
                  type="expense"
                  daysWindow={365}
                  docTypeCodes={mainTab === 'previred' ? [2002] : [2001]}
                  onApplied={() => loadData()}
               />
            ) : loading ? (
               <div className="py-12 text-center text-[#1F6BFF] font-semibold text-xs animate-pulse">
                  Cargando información...
               </div>
            ) : mainTab === 'remunerations' || mainTab === 'previred' ? (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-left">
                     <thead>
                        <tr className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                           <th className="py-3 px-3">Folio</th>
                           <th className="py-3 px-3">Clasificación</th>
                           <th className="py-3 px-3">{mainTab === 'previred' ? 'Entidad' : 'Empleado'}</th>
                           {mainTab === 'remunerations' && <th className="py-3 px-3 text-right">Costo Empresa</th>}
                           <th className="py-3 px-3 text-right">
                              {mainTab === 'previred' ? 'Total Leyes Soc.' : 'Monto Líquido'}
                           </th>
                           <th className="py-3 px-3 text-right">Estado / Pago</th>
                           <th className="py-3 px-3 text-right">Acciones</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-[#EFF3FF]">
                        {displayedDocs.length === 0 ? (
                           <tr>
                              <td colSpan={mainTab === 'previred' ? 6 : 7} className="py-12 text-center text-xs text-[#8E9BB5] italic">
                                 No hay registros para mostrar.
                              </td>
                           </tr>
                        ) : (
                           displayedDocs.map((s) => {
                              const periodTag = `${s.period_year}-${String(s.period_month).padStart(2, '0')}`;
                              return (
                                 <tr key={s.id} className="hover:bg-[#F8FAFF] transition-colors">
                                    {/* Folio pill */}
                                    <td className="py-3.5 px-3 whitespace-nowrap">
                                       <span
                                          className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-black tracking-wide ${
                                             s.is_previred
                                                ? 'bg-[#0A1A3F] text-white'
                                                : 'bg-[#1F6BFF] text-white'
                                          }`}
                                       >
                                          {s.is_previred ? `PRV · ${periodTag}` : `REM · ${periodTag}`}
                                       </span>
                                    </td>

                                    {/* Clasificación: período + centro costo / cuenta */}
                                    <td className="py-3.5 px-3">
                                       <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#EFF3FF] text-[#1F6BFF] text-[10px] font-bold">
                                             {periodTag}
                                          </span>
                                          <span className="text-xs text-[#0A1A3F] font-medium">
                                             {s.cost_center ? `${s.cost_center} / ` : ''}
                                             <span className="font-bold">
                                                {s.expense_account_name || (s.is_previred ? 'Cotizaciones Previsionales' : 'Gastos en Personal')}
                                             </span>
                                          </span>
                                       </div>
                                    </td>

                                    {/* Empleado */}
                                    <td className="py-3.5 px-3">
                                       <div className="text-xs font-bold text-[#0A1A3F]">{s.counterparty_name}</div>
                                       <div className="text-[11px] text-[#8E9BB5] font-mono">{s.counterparty_rut}</div>
                                    </td>

                                    {/* Costo Empresa */}
                                    {mainTab === 'remunerations' && (
                                       <td className="py-3.5 px-3 text-right text-xs font-medium text-[#0A1A3F] tabular-nums">
                                          {clp(s.costo_empresa)}
                                       </td>
                                    )}

                                    {/* Monto Líquido */}
                                    <td className="py-3.5 px-3 text-right text-xs font-black text-[#0A1A3F] tabular-nums">
                                       {clp(s.liquido_a_pagar)}
                                    </td>

                                    {/* Estado / Asignar Pago */}
                                    <td className="py-3.5 px-3 text-right whitespace-nowrap">
                                       <div className="inline-flex flex-col items-end gap-1">
                                          {s.remaining_amount > 0 ? (
                                             <>
                                                <span className="text-[11px] font-semibold text-[#55607A] tabular-nums">
                                                   {clp(s.remaining_amount)} por pagar
                                                </span>
                                                <button
                                                   type="button"
                                                   onClick={() => openReconcile(s)}
                                                   className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-bold bg-[#0A1A3F] text-white hover:bg-[#13285C] transition-colors cursor-pointer shadow-xs"
                                                >
                                                   <span className="w-2 h-2 rounded-full bg-[#1F6BFF]" />
                                                   <span>Asignar Pago</span>
                                                </button>
                                             </>
                                          ) : (
                                             <button
                                                type="button"
                                                onClick={() => openReconcile(s)}
                                                className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-bold bg-[#EEF3FF] text-[#1F6BFF] hover:bg-[#DCE5FF] transition-colors cursor-pointer shadow-xs"
                                             >
                                                <span className="w-2 h-2 rounded-full bg-[#1F6BFF]" />
                                                <span>Pagado ({clp(s.paid_amount)})</span>
                                             </button>
                                          )}
                                       </div>
                                    </td>

                                    {/* Acciones */}
                                    <td className="py-3.5 px-3 text-right whitespace-nowrap">
                                       <div className="inline-flex items-center gap-1">
                                          <button
                                             type="button"
                                             onClick={() => setDetailSlipId(s.id)}
                                             title="Ver detalle y asiento contable"
                                             className="p-1.5 rounded-full text-[#55607A] hover:text-[#1F6BFF] hover:bg-[#EEF3FF] cursor-pointer"
                                          >
                                             <EyeIcon className="w-4 h-4" />
                                          </button>
                                          {!s.is_previred && (
                                             <button
                                                type="button"
                                                onClick={() => handleDeleteSlip(s)}
                                                title="Eliminar liquidación"
                                                className="p-1.5 rounded-full text-rose-500 hover:bg-rose-50 cursor-pointer"
                                             >
                                                <TrashIcon className="w-4 h-4" />
                                             </button>
                                          )}
                                       </div>
                                    </td>
                                 </tr>
                              );
                           })
                        )}
                     </tbody>
                  </table>
               </div>
            ) : mainTab === 'by_employee' ? (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-left">
                     <thead>
                        <tr className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                           <th className="py-3 px-3">Colaborador</th>
                           <th className="py-3 px-3">RUT</th>
                           <th className="py-3 px-3 text-center">Liquidaciones</th>
                           <th className="py-3 px-3 text-right">Costo Empresa</th>
                           <th className="py-3 px-3 text-right">Líquido Devengado</th>
                           <th className="py-3 px-3 text-right">Pagado</th>
                           <th className="py-3 px-3 text-right">Saldo Pendiente</th>
                           <th className="py-3 px-3 text-right">Ficha</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-[#EFF3FF]">
                        {byEmployeeRows.length === 0 ? (
                           <tr>
                              <td colSpan={8} className="py-12 text-center text-xs text-[#8E9BB5] italic">
                                 No hay colaboradores registrados.
                              </td>
                           </tr>
                        ) : (
                           byEmployeeRows.map((row) => (
                              <tr key={row.employee.rut} className="hover:bg-[#F8FAFF] transition-colors">
                                 <td className="py-3.5 px-3 text-xs font-bold text-[#0A1A3F]">{row.employee.name}</td>
                                 <td className="py-3.5 px-3 text-xs font-mono text-[#55607A]">{row.employee.rut}</td>
                                 <td className="py-3.5 px-3 text-xs text-center font-medium">{row.count}</td>
                                 <td className="py-3.5 px-3 text-xs text-right tabular-nums">{clp(row.costo_empresa)}</td>
                                 <td className="py-3.5 px-3 text-xs text-right font-bold tabular-nums">{clp(row.liquido)}</td>
                                 <td className="py-3.5 px-3 text-xs text-right font-semibold text-emerald-600 tabular-nums">{clp(row.pagado)}</td>
                                 <td className="py-3.5 px-3 text-xs text-right font-bold text-amber-600 tabular-nums">{clp(row.pendiente)}</td>
                                 <td className="py-3.5 px-3 text-right">
                                    {row.employee.id && (
                                       <button
                                          type="button"
                                          onClick={() => setLedgerEmployeeId(row.employee.id)}
                                          className="px-3 py-1 text-[11px] font-bold rounded-full bg-[#EEF3FF] text-[#1F6BFF] hover:bg-[#DCE7FF] cursor-pointer"
                                       >
                                          Ver Ficha
                                       </button>
                                    )}
                                 </td>
                              </tr>
                           ))
                        )}
                     </tbody>
                  </table>
               </div>
            ) : (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-left">
                     <thead>
                        <tr className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                           <th className="py-3 px-3">Nombre</th>
                           <th className="py-3 px-3">RUT</th>
                           <th className="py-3 px-3">Email</th>
                           <th className="py-3 px-3">Cargo / Notas</th>
                           <th className="py-3 px-3 text-center">Estado</th>
                           <th className="py-3 px-3 text-right">Acciones</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-[#EFF3FF]">
                        {employees.length === 0 ? (
                           <tr>
                              <td colSpan={6} className="py-12 text-center text-xs text-[#8E9BB5] italic">
                                 No hay colaboradores registrados. Usa &quot;Nuevo colaborador&quot; o &quot;Carga masiva&quot; para agregar el equipo.
                              </td>
                           </tr>
                        ) : (
                           employees
                              .filter((e) => {
                                 if (!search.trim()) return true;
                                 const q = search.trim().toLowerCase();
                                 return e.name?.toLowerCase().includes(q) || e.rut?.toLowerCase().includes(q);
                              })
                              .map((emp) => (
                                 <tr key={emp.id} className="hover:bg-[#F8FAFF] transition-colors">
                                    <td className="py-3.5 px-3 text-xs font-bold text-[#0A1A3F]">{emp.name}</td>
                                    <td className="py-3.5 px-3 text-xs font-mono text-[#55607A]">{emp.rut}</td>
                                    <td className="py-3.5 px-3 text-xs text-[#55607A]">{emp.email || '—'}</td>
                                    <td className="py-3.5 px-3 text-xs text-[#55607A]">{emp.notes || '—'}</td>
                                    <td className="py-3.5 px-3 text-center">
                                       <div className="inline-flex items-center gap-2">
                                          <button
                                             type="button"
                                             role="switch"
                                             aria-checked={Boolean(emp.is_active)}
                                             aria-label={`Estado de ${emp.name}`}
                                             disabled={togglingEmployeeId === emp.id}
                                             onClick={() => handleToggleEmployeeStatus(emp)}
                                             className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors focus:outline-none focus:ring-2 focus:ring-[#1F6BFF]/40 disabled:opacity-50 cursor-pointer ${
                                                emp.is_active ? 'bg-[#1F6BFF]' : 'bg-[#CBD5E1]'
                                             }`}
                                             title={emp.is_active ? 'Desactivar colaborador' : 'Activar colaborador'}
                                          >
                                             <span
                                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                                                   emp.is_active ? 'translate-x-4' : 'translate-x-0'
                                                }`}
                                             />
                                          </button>
                                          <span
                                             className={`text-[11px] font-bold ${
                                                emp.is_active ? 'text-[#1F6BFF]' : 'text-[#8E9BB5]'
                                             }`}
                                          >
                                             {emp.is_active ? 'Activo' : 'Inactivo'}
                                          </span>
                                       </div>
                                    </td>
                                    <td className="py-3.5 px-3 text-right whitespace-nowrap">
                                       <div className="inline-flex items-center gap-1.5">
                                          <button
                                             type="button"
                                             onClick={() => setLedgerEmployeeId(emp.id)}
                                             className="px-3 py-1 text-[11px] font-bold rounded-full bg-[#EEF3FF] text-[#1F6BFF] hover:bg-[#DCE7FF] cursor-pointer"
                                          >
                                             Ficha
                                          </button>
                                          <button
                                             type="button"
                                             onClick={() => {
                                                setEditingEmployee(emp);
                                                setEmployeeModalOpen(true);
                                             }}
                                             className="p-1.5 rounded-full text-[#55607A] hover:text-[#1F6BFF] hover:bg-[#EEF3FF] cursor-pointer"
                                             title="Editar"
                                          >
                                             <PencilSquareIcon className="w-4 h-4" />
                                          </button>
                                          <button
                                             type="button"
                                             onClick={() => handleDeleteEmployee(emp)}
                                             className="p-1.5 rounded-full text-rose-500 hover:bg-rose-50 cursor-pointer"
                                             title="Eliminar"
                                          >
                                             <TrashIcon className="w-4 h-4" />
                                          </button>
                                       </div>
                                    </td>
                                 </tr>
                              ))
                        )}
                     </tbody>
                  </table>
               </div>
            )}
         </div>

         {/* Modales */}
         <PayrollEmployeeModal
            isOpen={employeeModalOpen}
            onClose={() => setEmployeeModalOpen(false)}
            entityId={entityId}
            employee={editingEmployee}
            onSaved={() => loadData()}
         />

         <PayrollEmployeeBulkModal
            isOpen={bulkEmployeeModalOpen}
            onClose={() => setBulkEmployeeModalOpen(false)}
            entityId={entityId}
            onSuccess={() => loadData()}
         />

         <PayrollSlipFormModal
            isOpen={slipFormOpen}
            onClose={() => setSlipFormOpen(false)}
            entityId={entityId}
            employees={employees}
            defaultYear={filterYear}
            defaultMonth={filterMonth}
            onOpenNewEmployee={() => {
               setEditingEmployee(null);
               setEmployeeModalOpen(true);
            }}
            onSaved={() => loadData()}
         />

         <PayrollSlipDetailModal
            isOpen={Boolean(detailSlipId)}
            onClose={() => setDetailSlipId(null)}
            entityId={entityId}
            slipId={detailSlipId}
         />

         <EmployeeLedgerModal
            isOpen={Boolean(ledgerEmployeeId)}
            onClose={() => setLedgerEmployeeId(null)}
            entityId={entityId}
            employeeId={ledgerEmployeeId}
            onReconcileSlip={(s) => {
               setLedgerEmployeeId(null);
               openReconcile(s);
            }}
         />

         {reconcileDoc && (
            <DocumentReconcileModal
               isOpen={Boolean(reconcileDoc)}
               onClose={() => setReconcileDoc(null)}
               document={reconcileDoc}
               entityId={entityId}
               onSuccess={() => {
                  setReconcileDoc(null);
                  loadData();
               }}
            />
         )}
      </div>
   );
}
