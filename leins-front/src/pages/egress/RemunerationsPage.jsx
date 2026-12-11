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
   PlusIcon,
   UserPlusIcon,
   BanknotesIcon,
   EyeIcon,
   TrashIcon,
   PencilSquareIcon,
   MagnifyingGlassIcon,
   UsersIcon,
   DocumentTextIcon,
} from '@heroicons/react/24/outline';

const clp = (v) =>
   new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(v || 0));

const currentMonthStr = () => {
   const d = new Date();
   return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function RemunerationsPage() {
   const { entityId } = useEntityRequired();

   const [tab, setTab] = useState('slips'); // 'slips' | 'by_employee' | 'employees'
   const [monthFilter, setMonthFilter] = useState(currentMonthStr);
   const [allPeriods, setAllPeriods] = useState(false);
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
      if (allPeriods || !monthFilter) return [undefined, undefined];
      const [y, m] = monthFilter.split('-');
      return [Number(y), Number(m)];
   }, [monthFilter, allPeriods]);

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
         return (
            r.employee.name?.toLowerCase().includes(q) ||
            r.employee.rut?.toLowerCase().includes(q)
         );
      });
   }, [employees, slips, search]);

   const handleDeleteSlip = async (slip) => {
      if (!window.confirm(`¿Eliminar liquidación de ${slip.counterparty_name} (${slip.period_month}/${slip.period_year})? Se anulará su asiento contable y se recalculará Previred.`)) {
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
      <div className="space-y-6">
         {/* Header */}
         <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
               <h1 className="text-2xl font-bold text-[var(--heading)]">Remuneraciones</h1>
               <p className="text-sm text-[var(--muted)]">
                  Gestión de liquidaciones de sueldo, sub-auxiliar por trabajador, Previred automático y conciliación bancaria.
               </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
               <button
                  type="button"
                  onClick={() => {
                     setEditingEmployee(null);
                     setEmployeeModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--heading)] hover:bg-[var(--surface-hover)]"
               >
                  <UserPlusIcon className="w-4 h-4" />
                  Nuevo Trabajador
               </button>
               <button
                  type="button"
                  onClick={() => setSlipFormOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-xl bg-blue-600 text-white hover:bg-blue-700 shadow-sm"
               >
                  <PlusIcon className="w-4 h-4" />
                  Nueva Liquidación
               </button>
            </div>
         </div>

         {/* KPIs */}
         <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
               <div className="text-xs font-medium text-[var(--muted)]">Costo Empresa ({kpis.count} liq.)</div>
               <div className="mt-1 text-xl font-bold text-blue-600 dark:text-blue-400">{clp(kpis.total_costo_empresa)}</div>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
               <div className="text-xs font-medium text-[var(--muted)]">Líquido a Pagar</div>
               <div className="mt-1 text-xl font-bold text-[var(--heading)]">{clp(kpis.total_liquido)}</div>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
               <div className="text-xs font-medium text-[var(--muted)]">Pagado en Banco</div>
               <div className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400">{clp(kpis.total_pagado)}</div>
            </div>
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
               <div className="text-xs font-medium text-[var(--muted)]">Saldo Pendiente Trabajadores</div>
               <div className="mt-1 text-xl font-bold text-amber-600 dark:text-amber-400">{clp(kpis.total_pendiente)}</div>
            </div>
         </div>

         {/* Tabs + Filtros */}
         <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-[var(--border)] pb-3">
               <div className="flex items-center gap-1.5">
                  <button
                     type="button"
                     onClick={() => setTab('slips')}
                     className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-xl transition-colors ${
                        tab === 'slips'
                           ? 'bg-blue-600 text-white'
                           : 'text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--heading)]'
                     }`}
                  >
                     <DocumentTextIcon className="w-4 h-4" />
                     Liquidaciones y Previred
                  </button>
                  <button
                     type="button"
                     onClick={() => setTab('by_employee')}
                     className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-xl transition-colors ${
                        tab === 'by_employee'
                           ? 'bg-blue-600 text-white'
                           : 'text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--heading)]'
                     }`}
                  >
                     <BanknotesIcon className="w-4 h-4" />
                     Por Trabajador
                  </button>
                  <button
                     type="button"
                     onClick={() => setTab('employees')}
                     className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-xl transition-colors ${
                        tab === 'employees'
                           ? 'bg-blue-600 text-white'
                           : 'text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--heading)]'
                     }`}
                  >
                     <UsersIcon className="w-4 h-4" />
                     Trabajadores ({employees.length})
                  </button>
               </div>

               <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                     <MagnifyingGlassIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
                     <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Buscar RUT o nombre..."
                        className="pl-9 pr-3 py-1.5 text-sm rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--heading)] w-48"
                     />
                  </div>

                  {tab !== 'employees' && (
                     <>
                        <label className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)] cursor-pointer">
                           <input
                              type="checkbox"
                              checked={allPeriods}
                              onChange={(e) => setAllPeriods(e.target.checked)}
                              className="rounded border-[var(--border)] text-blue-600"
                           />
                           Todos los meses
                        </label>
                        {!allPeriods && (
                           <input
                              type="month"
                              value={monthFilter}
                              onChange={(e) => setMonthFilter(e.target.value)}
                              className="px-3 py-1.5 text-sm rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--heading)]"
                           />
                        )}
                     </>
                  )}

                  {tab === 'slips' && (
                     <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="px-3 py-1.5 text-sm rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--heading)]"
                     >
                        <option value="">Todos los estados</option>
                        <option value="PENDING">Pendiente</option>
                        <option value="PARTIAL">Parcial</option>
                        <option value="PAID">Pagado</option>
                     </select>
                  )}
               </div>
            </div>

            {/* Tab 1: Liquidaciones y Previred */}
            {tab === 'slips' && (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                     <thead className="text-xs uppercase text-[var(--muted)] bg-[var(--surface-hover)]/60">
                        <tr>
                           <th className="px-3 py-3 text-left">Período</th>
                           <th className="px-3 py-3 text-left">Tipo</th>
                           <th className="px-3 py-3 text-left">Trabajador / Entidad</th>
                           <th className="px-3 py-3 text-right">Costo Empresa</th>
                           <th className="px-3 py-3 text-right">Leyes Soc.</th>
                           <th className="px-3 py-3 text-right">Por Pagar</th>
                           <th className="px-3 py-3 text-right">Pagado</th>
                           <th className="px-3 py-3 text-right">Saldo</th>
                           <th className="px-3 py-3 text-center">Estado</th>
                           <th className="px-3 py-3 text-right">Acciones</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-[var(--border)]">
                        {loading ? (
                           <tr>
                              <td colSpan={10} className="px-3 py-8 text-center text-[var(--muted)]">
                                 Cargando remuneraciones...
                              </td>
                           </tr>
                        ) : slips.length === 0 ? (
                           <tr>
                              <td colSpan={10} className="px-3 py-8 text-center text-[var(--muted)]">
                                 No hay liquidaciones registradas para este período. Usa &quot;Nueva Liquidación&quot; para comenzar.
                              </td>
                           </tr>
                        ) : (
                           slips.map((s) => (
                              <tr key={s.id} className={`hover:bg-[var(--surface-hover)]/40 ${s.is_previred ? 'bg-violet-50/30 dark:bg-violet-950/10' : ''}`}>
                                 <td className="px-3 py-3 whitespace-nowrap font-medium text-[var(--heading)]">
                                    {String(s.period_month).padStart(2, '0')}/{s.period_year}
                                 </td>
                                 <td className="px-3 py-3 whitespace-nowrap">
                                    <span
                                       className={`inline-block px-2 py-0.5 rounded-md text-xs font-semibold ${
                                          s.is_previred
                                             ? 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300'
                                             : 'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300'
                                       }`}
                                    >
                                       {s.is_previred ? 'PREVIRED' : 'LIQ. SUELDO'}
                                    </span>
                                 </td>
                                 <td className="px-3 py-3">
                                    <div className="font-medium text-[var(--heading)]">{s.counterparty_name}</div>
                                    <div className="text-xs text-[var(--muted)] font-mono">{s.counterparty_rut}</div>
                                 </td>
                                 <td className="px-3 py-3 text-right font-mono text-[var(--heading)]">
                                    {s.is_previred ? '-' : clp(s.costo_empresa)}
                                 </td>
                                 <td className="px-3 py-3 text-right font-mono text-[var(--muted)]">
                                    {s.is_previred ? clp(s.liquido_a_pagar) : clp(s.leyes_sociales)}
                                 </td>
                                 <td className="px-3 py-3 text-right font-mono font-semibold text-[var(--heading)]">
                                    {clp(s.liquido_a_pagar)}
                                 </td>
                                 <td className="px-3 py-3 text-right font-mono text-emerald-600">{clp(s.paid_amount)}</td>
                                 <td className="px-3 py-3 text-right font-mono text-amber-600">{clp(s.remaining_amount)}</td>
                                 <td className="px-3 py-3 text-center">
                                    <span
                                       className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                                          s.payment_status === 'PAID'
                                             ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                                             : s.payment_status === 'PARTIAL'
                                             ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'
                                             : 'bg-slate-100 text-slate-700 dark:bg-slate-700/40 dark:text-slate-300'
                                       }`}
                                    >
                                       {s.payment_status === 'PAID' ? 'Pagado' : s.payment_status === 'PARTIAL' ? 'Parcial' : 'Pendiente'}
                                    </span>
                                 </td>
                                 <td className="px-3 py-3 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5">
                                       <button
                                          type="button"
                                          onClick={() => openReconcile(s)}
                                          title={s.remaining_amount > 0 ? 'Asignar Pago Bancario' : 'Ver Pagos Conciliados'}
                                          className="px-2.5 py-1 text-xs font-medium rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-500/15 dark:text-blue-300"
                                       >
                                          {s.remaining_amount > 0 ? 'Asignar Pago' : 'Pagos'}
                                       </button>
                                       <button
                                          type="button"
                                          onClick={() => setDetailSlipId(s.id)}
                                          title="Ver detalle y asiento"
                                          className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--heading)] hover:bg-[var(--surface-hover)]"
                                       >
                                          <EyeIcon className="w-4 h-4" />
                                       </button>
                                       {!s.is_previred && (
                                          <button
                                             type="button"
                                             onClick={() => handleDeleteSlip(s)}
                                             title="Eliminar liquidación"
                                             className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10"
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
            )}

            {/* Tab 2: Sub-auxiliar por Trabajador */}
            {tab === 'by_employee' && (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                     <thead className="text-xs uppercase text-[var(--muted)] bg-[var(--surface-hover)]/60">
                        <tr>
                           <th className="px-3 py-3 text-left">Trabajador</th>
                           <th className="px-3 py-3 text-left">RUT</th>
                           <th className="px-3 py-3 text-center">Liquidaciones</th>
                           <th className="px-3 py-3 text-right">Costo Empresa</th>
                           <th className="px-3 py-3 text-right">Líquido Devengado</th>
                           <th className="px-3 py-3 text-right">Pagado</th>
                           <th className="px-3 py-3 text-right">Saldo Pendiente</th>
                           <th className="px-3 py-3 text-right">Ficha</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-[var(--border)]">
                        {byEmployeeRows.length === 0 ? (
                           <tr>
                              <td colSpan={8} className="px-3 py-8 text-center text-[var(--muted)]">
                                 No hay trabajadores registrados.
                              </td>
                           </tr>
                        ) : (
                           byEmployeeRows.map((row) => (
                              <tr key={row.employee.rut} className="hover:bg-[var(--surface-hover)]/40">
                                 <td className="px-3 py-3 font-medium text-[var(--heading)]">{row.employee.name}</td>
                                 <td className="px-3 py-3 font-mono text-xs text-[var(--muted)]">{row.employee.rut}</td>
                                 <td className="px-3 py-3 text-center">{row.count}</td>
                                 <td className="px-3 py-3 text-right font-mono">{clp(row.costo_empresa)}</td>
                                 <td className="px-3 py-3 text-right font-mono font-semibold">{clp(row.liquido)}</td>
                                 <td className="px-3 py-3 text-right font-mono text-emerald-600">{clp(row.pagado)}</td>
                                 <td className="px-3 py-3 text-right font-mono text-amber-600 font-semibold">{clp(row.pendiente)}</td>
                                 <td className="px-3 py-3 text-right">
                                    {row.employee.id && (
                                       <button
                                          type="button"
                                          onClick={() => setLedgerEmployeeId(row.employee.id)}
                                          className="px-2.5 py-1 text-xs font-medium rounded-lg bg-slate-100 text-[var(--heading)] hover:bg-slate-200 dark:bg-slate-700/50"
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
            )}

            {/* Tab 3: Maestro de Trabajadores */}
            {tab === 'employees' && (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                     <thead className="text-xs uppercase text-[var(--muted)] bg-[var(--surface-hover)]/60">
                        <tr>
                           <th className="px-3 py-3 text-left">Nombre</th>
                           <th className="px-3 py-3 text-left">RUT</th>
                           <th className="px-3 py-3 text-left">Email</th>
                           <th className="px-3 py-3 text-left">Cargo / Notas</th>
                           <th className="px-3 py-3 text-center">Estado</th>
                           <th className="px-3 py-3 text-right">Acciones</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-[var(--border)]">
                        {employees.length === 0 ? (
                           <tr>
                              <td colSpan={6} className="px-3 py-8 text-center text-[var(--muted)]">
                                 No hay trabajadores registrados. Usa &quot;Nuevo Trabajador&quot; para agregar el equipo.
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
                                 <tr key={emp.id} className="hover:bg-[var(--surface-hover)]/40">
                                    <td className="px-3 py-3 font-medium text-[var(--heading)]">{emp.name}</td>
                                    <td className="px-3 py-3 font-mono text-xs text-[var(--muted)]">{emp.rut}</td>
                                    <td className="px-3 py-3 text-xs text-[var(--muted)]">{emp.email || '-'}</td>
                                    <td className="px-3 py-3 text-xs text-[var(--muted)]">{emp.notes || '-'}</td>
                                    <td className="px-3 py-3 text-center">
                                       <span
                                          className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                                             emp.is_active
                                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                                                : 'bg-slate-100 text-slate-600 dark:bg-slate-700/40 dark:text-slate-400'
                                          }`}
                                       >
                                          {emp.is_active ? 'Activo' : 'Inactivo'}
                                       </span>
                                    </td>
                                    <td className="px-3 py-3 text-right whitespace-nowrap">
                                       <div className="inline-flex items-center gap-1.5">
                                          <button
                                             type="button"
                                             onClick={() => setLedgerEmployeeId(emp.id)}
                                             className="px-2 py-1 text-xs rounded-lg border border-[var(--border)] text-[var(--heading)] hover:bg-[var(--surface-hover)]"
                                          >
                                             Ficha
                                          </button>
                                          <button
                                             type="button"
                                             onClick={() => {
                                                setEditingEmployee(emp);
                                                setEmployeeModalOpen(true);
                                             }}
                                             className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--heading)] hover:bg-[var(--surface-hover)]"
                                             title="Editar"
                                          >
                                             <PencilSquareIcon className="w-4 h-4" />
                                          </button>
                                          <button
                                             type="button"
                                             onClick={() => handleDeleteEmployee(emp)}
                                             className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10"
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
