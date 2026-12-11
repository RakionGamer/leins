import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useEntityRequired } from '../../hooks/useEntityRequired';
import {
   getPayrollConcepts,
   listPayrollEmployees,
   deletePayrollEmployee,
   listPayrollSlips,
   deletePayrollSlip,
} from '../../services/payrollApi';
import { toast } from '../../components/Toaster';
import DocumentReconcileModal from '../../components/bank/DocumentReconcileModal';
import PayrollEmployeeModal from './components/PayrollEmployeeModal';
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

   const [mainTab, setMainTab] = useState('slips'); // 'slips' | 'by_employee' | 'employees'
   const [monthFilter, setMonthFilter] = useState(currentMonthStr);
   const [periodMode, setPeriodMode] = useState('month'); // 'month' | 'all'
   const [statusFilter, setStatusFilter] = useState('');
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
   const [concepts, setConcepts] = useState([]);

   // Modals
   const [slipFormOpen, setSlipFormOpen] = useState(false);
   const [employeeModalOpen, setEmployeeModalOpen] = useState(false);
   const [editingEmployee, setEditingEmployee] = useState(null);
   const [detailSlipId, setDetailSlipId] = useState(null);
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
         const [slipsRes, empRes, conceptsRes] = await Promise.all([
            listPayrollSlips(entityId, {
               period_year: filterYear,
               period_month: filterMonth,
               status: statusFilter || undefined,
               q: search.trim() || undefined,
            }),
            listPayrollEmployees(entityId),
            concepts.length ? Promise.resolve({ items: concepts }) : getPayrollConcepts(entityId),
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
         if (!concepts.length) setConcepts(conceptsRes.items || []);
      } catch (err) {
         toast.error(err.message || 'Error al cargar remuneraciones');
      } finally {
         setLoading(false);
      }
   }, [entityId, filterYear, filterMonth, statusFilter, search, concepts.length]);

   useEffect(() => {
      loadData();
   }, [loadData]);

   const handleClearFilters = () => {
      setSearch('');
      setStatusFilter('');
      setPeriodMode('month');
      setMonthFilter(currentMonthStr());
   };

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
      for (const s of slips) {
         if (s.is_previred) continue;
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
   }, [employees, slips, search]);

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
      if (!window.confirm(`¿Eliminar al trabajador ${emp.name} (${emp.rut})?`)) return;
      try {
         await deletePayrollEmployee(entityId, emp.id);
         toast.success('Trabajador eliminado');
         loadData();
      } catch (err) {
         toast.error(err.message || 'No se pudo eliminar el trabajador');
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
                     Remuneraciones (liquidaciones)
                  </h1>
                  <p className="text-xs text-[#55607A] font-normal mt-1">
                     Liquidaciones de sueldo, sub-auxiliar por trabajador, Previred automático y conciliación de pagos.
                  </p>
               </div>

               {/* Pestañas superiores y Botones */}
               <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex p-1 bg-[#EEF3FF] rounded-full items-center gap-1">
                     <button
                        type="button"
                        onClick={() => setMainTab('slips')}
                        className={`px-4 py-1.5 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           mainTab === 'slips'
                              ? 'bg-white text-[#0A1A3F] shadow-xs'
                              : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        Liquidaciones y Previred
                     </button>
                     <button
                        type="button"
                        onClick={() => {
                           setMainTab('by_employee');
                           setPeriodMode('all');
                        }}
                        className={`px-4 py-1.5 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           mainTab === 'by_employee'
                              ? 'bg-white text-[#0A1A3F] shadow-xs'
                              : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        Por trabajador
                     </button>
                     <button
                        type="button"
                        onClick={() => setMainTab('employees')}
                        className={`px-4 py-1.5 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           mainTab === 'employees'
                              ? 'bg-white text-[#0A1A3F] shadow-xs'
                              : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        Trabajadores ({employees.length})
                     </button>
                  </div>

                  <button
                     type="button"
                     onClick={() => {
                        setEditingEmployee(null);
                        setEmployeeModalOpen(true);
                     }}
                     className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-4 py-2 transition-colors flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer"
                  >
                     <UserPlusIcon className="w-3.5 h-3.5 text-[#0A1A3F]" />
                     <span>Nuevo trabajador</span>
                  </button>

                  <button
                     type="button"
                     onClick={() => setSlipFormOpen(true)}
                     className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-5 py-2 transition-colors flex items-center gap-1.5 shadow-sm whitespace-nowrap cursor-pointer"
                  >
                     <MasIcon className="w-3.5 h-3.5 stroke-white" />
                     <span>Nueva liquidación</span>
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
                           onClick={() => setPeriodMode('month')}
                           className={`px-3 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
                              periodMode === 'month'
                                 ? 'bg-white text-[#0A1A3F] shadow-xs'
                                 : 'text-[#55607A] hover:text-[#0A1A3F]'
                           }`}
                        >
                           Por mes
                        </button>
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

               <div className="space-y-1 lg:col-span-5">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">
                     Trabajador (RUT o Nombre)
                  </label>
                  <input
                     type="text"
                     value={search}
                     onChange={(e) => setSearch(e.target.value)}
                     placeholder="Ej: 12.345.678-9 o Juan Pérez"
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

               {mainTab === 'slips' && (
                  <div className="space-y-1 lg:col-span-3">
                     <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Estado de Pago</label>
                     <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="w-full h-10 px-3 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] focus:outline-none focus:border-[#1F6BFF] cursor-pointer"
                     >
                        <option value="">Todos los estados</option>
                        <option value="PENDING">Pendiente</option>
                        <option value="PARTIAL">Parcial</option>
                        <option value="PAID">Pagado</option>
                     </select>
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
               <div className="text-xs font-bold text-[#55607A]">Líquido a Pagar</div>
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
               <div className="text-xs font-bold text-[#55607A]">Saldo Pendiente</div>
               <div className="text-2xl font-black font-nunito text-amber-600 mt-1 tabular-nums">
                  {clp(kpis.total_pendiente)}
               </div>
            </div>
         </div>

         {/* ========================================================
             4. TABLA PRINCIPAL
             ======================================================== */}
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
               <div>
                  <h2 className="text-base font-bold font-nunito text-[#0A1A3F]">
                     {mainTab === 'slips'
                        ? 'Liquidaciones y Previred'
                        : mainTab === 'by_employee'
                        ? 'Resumen Sub-Auxiliar por Trabajador'
                        : 'Maestro de Trabajadores'}
                  </h2>
                  <p className="text-xs text-[#55607A] mt-0.5">
                     {mainTab === 'slips'
                        ? `${slips.length} registros encontrados (${periodMode === 'all' ? 'todos los meses' : monthFilter})`
                        : mainTab === 'by_employee'
                        ? `${byEmployeeRows.length} trabajadores (${periodMode === 'all' ? 'histórico acumulado' : `período ${monthFilter}`})`
                        : `${employees.length} trabajadores registrados`}
                  </p>
               </div>
            </div>

            {loading ? (
               <div className="py-12 text-center text-[#1F6BFF] font-semibold text-xs animate-pulse">
                  Cargando información...
               </div>
            ) : mainTab === 'slips' ? (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-left">
                     <thead>
                        <tr className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                           <th className="py-3 px-3">Período</th>
                           <th className="py-3 px-3 text-center">Tipo</th>
                           <th className="py-3 px-3">Trabajador / Entidad</th>
                           <th className="py-3 px-3 text-right">Costo Empresa</th>
                           <th className="py-3 px-3 text-right">Leyes Soc.</th>
                           <th className="py-3 px-3 text-right">Por Pagar</th>
                           <th className="py-3 px-3 text-right">Pagado</th>
                           <th className="py-3 px-3 text-right">Saldo</th>
                           <th className="py-3 px-3 text-center">Pago</th>
                           <th className="py-3 px-3 text-right">Acciones</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-[#EFF3FF]">
                        {slips.length === 0 ? (
                           <tr>
                              <td colSpan={10} className="py-12 text-center text-xs text-[#8E9BB5] italic">
                                 No hay liquidaciones registradas para este período. Usa &quot;Nueva liquidación&quot; para comenzar.
                              </td>
                           </tr>
                        ) : (
                           slips.map((s) => (
                              <tr key={s.id} className="hover:bg-[#F8FAFF] transition-colors">
                                 <td className="py-3.5 px-3 text-xs font-medium text-[#0A1A3F] tabular-nums whitespace-nowrap">
                                    {String(s.period_month).padStart(2, '0')}/{s.period_year}
                                 </td>
                                 <td className="py-3.5 px-3 text-center whitespace-nowrap">
                                    <span
                                       className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                          s.is_previred
                                             ? 'bg-violet-100 text-violet-700'
                                             : 'bg-teal-100 text-teal-700'
                                       }`}
                                    >
                                       {s.is_previred ? 'PRV 2002' : 'LIQ 2001'}
                                    </span>
                                 </td>
                                 <td className="py-3.5 px-3">
                                    <div className="text-xs font-bold text-[#0A1A3F]">{s.counterparty_name}</div>
                                    <div className="text-[11px] text-[#8E9BB5] font-mono">{s.counterparty_rut}</div>
                                 </td>
                                 <td className="py-3.5 px-3 text-right text-xs font-medium text-[#0A1A3F] tabular-nums">
                                    {s.is_previred ? '—' : clp(s.costo_empresa)}
                                 </td>
                                 <td className="py-3.5 px-3 text-right text-xs text-[#55607A] tabular-nums">
                                    {s.is_previred ? clp(s.liquido_a_pagar) : clp(s.leyes_sociales)}
                                 </td>
                                 <td className="py-3.5 px-3 text-right text-xs font-bold text-[#0A1A3F] tabular-nums">
                                    {clp(s.liquido_a_pagar)}
                                 </td>
                                 <td className="py-3.5 px-3 text-right text-xs font-semibold text-emerald-600 tabular-nums">
                                    {clp(s.paid_amount)}
                                 </td>
                                 <td className="py-3.5 px-3 text-right text-xs font-semibold text-amber-600 tabular-nums">
                                    {clp(s.remaining_amount)}
                                 </td>
                                 <td className="py-3.5 px-3 text-center whitespace-nowrap">
                                    <span
                                       className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                          s.payment_status === 'PAID'
                                             ? 'bg-emerald-100 text-emerald-700'
                                             : s.payment_status === 'PARTIAL'
                                             ? 'bg-amber-100 text-amber-700'
                                             : 'bg-[#EEF3FF] text-[#55607A]'
                                       }`}
                                    >
                                       {s.payment_status === 'PAID' ? 'Pagado' : s.payment_status === 'PARTIAL' ? 'Parcial' : 'Pendiente'}
                                    </span>
                                 </td>
                                 <td className="py-3.5 px-3 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5">
                                       <button
                                          type="button"
                                          onClick={() => openReconcile(s)}
                                          className="px-3 py-1 text-[11px] font-bold rounded-full bg-[#EEF3FF] text-[#1F6BFF] hover:bg-[#DCE7FF] transition-colors cursor-pointer"
                                       >
                                          {s.remaining_amount > 0 ? 'Asignar Pago' : 'Pagos'}
                                       </button>
                                       <button
                                          type="button"
                                          onClick={() => setDetailSlipId(s.id)}
                                          title="Ver detalle y asiento"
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
                           ))
                        )}
                     </tbody>
                  </table>
               </div>
            ) : mainTab === 'by_employee' ? (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-left">
                     <thead>
                        <tr className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                           <th className="py-3 px-3">Trabajador</th>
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
                                 No hay trabajadores registrados.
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
                                 No hay trabajadores registrados. Usa &quot;Nuevo trabajador&quot; para agregar el equipo.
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
                                       <span
                                          className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                             emp.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-[#EEF3FF] text-[#55607A]'
                                          }`}
                                       >
                                          {emp.is_active ? 'Activo' : 'Inactivo'}
                                       </span>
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

         <PayrollSlipFormModal
            isOpen={slipFormOpen}
            onClose={() => setSlipFormOpen(false)}
            entityId={entityId}
            employees={employees}
            concepts={concepts}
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
