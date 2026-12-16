import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useEntityRequired } from '../../hooks/useEntityRequired';
import EntityRequiredNotice from '../../components/EntityRequiredNotice';
import { toast } from '../../components/Toaster';
import { getBalances } from '../../services/accountingApi';
import {
   ChevronDownIcon,
   ChevronRightIcon,
   BuildingStorefrontIcon,
   UserIcon,
   MagnifyingGlassIcon,
} from '@heroicons/react/24/outline';
import {
   FiltroIcon,
   SincronizarIcon,
   DocumentoIcon,
   GraficoIcon,
} from '../../components/icons/SidebarIcons';

const clp = (n) =>
   new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(n || 0));

const ctrl = 'w-full h-10 px-3 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] placeholder-[#8E9BB5] focus:outline-none focus:border-[#1F6BFF] transition';
const selectCtrl = ctrl + ' appearance-none cursor-pointer';

function Pill({ children, colorClass = "bg-[#EFF3FF] text-[#1F6BFF]" }) {
   return <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${colorClass}`}>{children}</span>;
}

function ResumenSaldos({ balances }) {
   const fmt = new Intl.NumberFormat('es-CL');
   const stats = useMemo(() => {
      let clientes = 0, proveedores = 0, saldoTotal = 0;
      for (const b of balances ?? []) {
         if (b.account_type === 'CLIENTE') clientes++;
         else proveedores++;
         saldoTotal += Number(b.balance || 0);
      }
      return { total: balances?.length ?? 0, clientes, proveedores, saldoTotal };
   }, [balances]);

   return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] text-[#1F6BFF] flex items-center justify-center shrink-0">
               <DocumentoIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Total Entidades</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{stats.total}</div>
            </div>
         </div>
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] text-[#1F6BFF] flex items-center justify-center shrink-0">
               <UserIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Clientes (Por Cobrar)</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{stats.clientes}</div>
            </div>
         </div>
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#F3E8FF] text-[#7E22CE] flex items-center justify-center shrink-0">
               <BuildingStorefrontIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Proveedores (Por Pagar)</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{stats.proveedores}</div>
            </div>
         </div>
         <div className="bg-[#1F6BFF] text-white rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
            <div className="h-10 w-10 rounded-full bg-white/20 flex items-center justify-center text-white shrink-0">
               <GraficoIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-white/85 font-medium">Saldo Total Pendiente</div>
               <div className="text-xl font-black font-nunito text-white tabular-nums mt-0.5">$ {fmt.format(stats.saldoTotal)}</div>
            </div>
         </div>
      </div>
   );
}

export default function AccountingBalances() {
   const { entityId, ready } = useEntityRequired();

   const [balances, setBalances] = useState([]);
   const [loading, setLoading] = useState(true);
   const [err, setErr] = useState(null);

   const [search, setSearch] = useState('');
   const [typeFilter, setTypeFilter] = useState('ALL');
   const [expandedRut, setExpandedRut] = useState(null);

   const [currentPage, setCurrentPage] = useState(1);
   const itemsPerPage = 15;

   const loadBalances = useCallback(async () => {
      if (!entityId) return;
      setLoading(true);
      setErr(null);
      try {
         const data = await getBalances({ entityId, type: typeFilter, q: search });
         setBalances(Array.isArray(data) ? data : []);
         setCurrentPage(1); // Reset page on new load
      } catch (e) {
         setErr(e.message || 'Error al obtener saldos por RUT');
      } finally {
         setLoading(false);
      }
   }, [entityId, typeFilter, search]);

   useEffect(() => {
      if (ready && entityId) {
         loadBalances();
      }
   }, [ready, entityId, loadBalances]);

   if (!ready) return <EntityRequiredNotice />;

   const totalPages = Math.ceil(balances.length / itemsPerPage);
   const paginatedBalances = balances.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

   return (
      <div className="space-y-6 text-[#0A1A3F] font-sans">
         {/* Breadcrumb & Header */}
         <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
               <div className="flex items-center gap-1.5 text-xs text-[#8E9BB5] font-medium mb-1">
                  <span>Contabilidad</span>
                  <span>&gt;</span>
                  <span className="text-[#0A1A3F]">Saldos por RUT</span>
               </div>
               <h1 className="text-3xl font-black font-nunito text-[#0A1A3F] tracking-tight">Saldos Contables por RUT</h1>
               <p className="text-xs text-[#55607A] font-normal mt-1">
                  Resumen consolidado de saldos pendientes por cobrar y por pagar por cliente y proveedor.
               </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
               <button
                  onClick={() => {
                     loadBalances();
                     toast.success('Saldos contables actualizados');
                  }}
                  className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-4 py-2 transition-colors flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer"
               >
                  <SincronizarIcon className="w-4 h-4 text-[#1F6BFF]" />
                  <span>Actualizar Saldos</span>
               </button>
            </div>
         </div>

         {/* Filter Card */}
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
               <div className="flex items-center gap-2 text-xs font-bold text-[#0A1A3F]">
                  <FiltroIcon className="w-4 h-4 text-[#1F6BFF]" /> Filtros de búsqueda
               </div>
               <button
                  onClick={() => { setSearch(''); setTypeFilter('ALL'); loadBalances(); }}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#55607A] hover:text-[#1F6BFF] transition-colors disabled:opacity-50 cursor-pointer"
               >
                  <SincronizarIcon className="w-3.5 h-3.5" /> Limpiar filtros
               </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
               <div className="space-y-1.5 md:col-span-8">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Buscar por RUT o Nombre</label>
                  <div className="relative">
                     <MagnifyingGlassIcon className="w-4 h-4 absolute left-3 top-3 text-[#8E9BB5]" />
                     <input
                        type="text"
                        placeholder="Buscar por RUT o razón social..."
                        className={`${ctrl} pl-9`}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                     />
                  </div>
               </div>
               <div className="space-y-1.5 md:col-span-4">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Tipo de Cuenta</label>
                  <div className="relative">
                     <select
                        className={`${selectCtrl} pr-8`}
                        value={typeFilter}
                        onChange={(e) => setTypeFilter(e.target.value)}
                     >
                        <option value="ALL">Todos (Clientes y Proveedores)</option>
                        <option value="RECEIVABLE">Solo Clientes (Cuentas por Cobrar)</option>
                        <option value="PAYABLE">Solo Proveedores (Cuentas por Pagar)</option>
                     </select>
                     <ChevronDownIcon className="w-4 h-4 text-[#8E9BB5] absolute right-3 top-3 pointer-events-none" />
                  </div>
               </div>
            </div>
         </div>

         {/* Resumen Tarjetas */}
         <ResumenSaldos balances={balances} />

         {err && (
            <div className="p-4 bg-[#FEE2E2] text-[#B91C1C] rounded-2xl border border-[#FECACA] text-xs font-semibold">
               Error: {err}
            </div>
         )}

         {/* Balances Table */}
         <div className={`bg-white rounded-2xl border border-[#E2EAFD] p-6 shadow-xs space-y-4 transition-all ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            <div className="overflow-x-auto">
               <table className="min-w-full text-xs text-left">
                  <thead className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                     <tr>
                        <th className="py-3 px-3 w-8"></th>
                        <th className="py-3 px-3">RUT</th>
                        <th className="py-3 px-3">Razón Social / Nombre</th>
                        <th className="py-3 px-3">Tipo Cuenta</th>
                        <th className="py-3 px-3 text-right">Total Acumulado</th>
                        <th className="py-3 px-3 text-right">Abonos / Pagos</th>
                        <th className="py-3 px-3 text-right">Saldo Pendiente</th>
                        <th className="py-3 px-3 text-center">Estado</th>
                     </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFF3FF]">
                     {paginatedBalances.length === 0 ? (
                        <tr>
                           <td className="py-12 text-center text-[#8E9BB5]" colSpan={8}>
                              Sin resultados. Ajusta los filtros de búsqueda.
                           </td>
                        </tr>
                     ) : (
                        paginatedBalances.map((row) => {
                           const isClient = row.account_type === 'CLIENTE';
                           const totalDoc = isClient ? row.total_debit : row.total_credit;
                           const paidDoc = isClient ? row.total_credit : row.total_debit;
                           const isPaid = row.balance <= 0;
                           const isPartial = row.balance > 0 && row.balance < totalDoc;
                           const isExpanded = expandedRut === row.rut;

                           return (
                              <React.Fragment key={row.rut}>
                                 <tr
                                    className="hover:bg-[#F8FAFF] transition-colors cursor-pointer group"
                                    onClick={() => setExpandedRut(isExpanded ? null : row.rut)}
                                 >
                                    <td className="py-3.5 px-3 text-[#8E9BB5] group-hover:text-[#1F6BFF]">
                                       {isExpanded ? <ChevronDownIcon className="w-4 h-4" /> : <ChevronRightIcon className="w-4 h-4" />}
                                    </td>
                                    <td className="py-3.5 px-3 font-mono font-bold text-[#0A1A3F] whitespace-nowrap">{row.rut}</td>
                                    <td className="py-3.5 px-3 font-semibold text-[#0A1A3F]">{row.name}</td>
                                    <td className="py-3.5 px-3">
                                       <Pill colorClass={isClient ? 'bg-[#EFF3FF] text-[#1F6BFF]' : 'bg-[#F3E8FF] text-[#7E22CE]'}>
                                          {isClient ? <UserIcon className="w-3.5 h-3.5" /> : <BuildingStorefrontIcon className="w-3.5 h-3.5" />}
                                          {isClient ? 'CLIENTE' : 'PROVEEDOR'}
                                       </Pill>
                                    </td>
                                    <td className="py-3.5 px-3 text-right font-mono font-semibold text-[#0A1A3F] tabular-nums">{clp(totalDoc)}</td>
                                    <td className="py-3.5 px-3 text-right font-mono text-[#55607A] tabular-nums">{clp(paidDoc)}</td>
                                    <td
                                       className={`py-3.5 px-3 text-right font-mono font-black tabular-nums ${
                                          isPaid ? 'text-[#0A1A3F]' : 'text-[#1F6BFF]'
                                       }`}
                                    >
                                       {clp(row.balance)}
                                    </td>
                                    <td className="py-3.5 px-3 text-center">
                                       <Pill colorClass={
                                          isPaid
                                             ? 'bg-[#E8F8F0] text-[#0D7A4E]'
                                             : isPartial
                                             ? 'bg-[#FFF6E5] text-[#B86E00]'
                                             : 'bg-[#FEE2E2] text-[#B91C1C]'
                                       }>
                                          {row.status}
                                       </Pill>
                                    </td>
                                 </tr>
                                 {isExpanded && row.entries && row.entries.length > 0 && (
                                    <tr>
                                       <td colSpan={8} className="p-0 bg-[#F8FAFF]">
                                          <div className="p-5 space-y-3 border-b border-[#E2EAFD]">
                                             <h4 className="text-[11px] uppercase font-bold text-[#55607A] tracking-wider">
                                                Historial de Movimientos Contables ({row.entries.length})
                                             </h4>
                                             <div className="overflow-x-auto rounded-xl border border-[#E2EAFD] bg-white">
                                                <table className="min-w-full text-xs text-left">
                                                   <thead className="bg-[#F8FAFF] border-b border-[#E2EAFD] text-[10px] text-[#55607A] font-bold uppercase tracking-wider">
                                                      <tr>
                                                         <th className="py-2.5 px-4">Fecha</th>
                                                         <th className="py-2.5 px-4">Concepto / Glosa</th>
                                                         <th className="py-2.5 px-4 text-right">Debe (Cargo)</th>
                                                         <th className="py-2.5 px-4 text-right">Haber (Abono)</th>
                                                      </tr>
                                                   </thead>
                                                   <tbody className="divide-y divide-[#EFF3FF]">
                                                      {row.entries.map((entry) => (
                                                         <tr key={entry.id} className="hover:bg-[#F8FAFF]">
                                                            <td className="py-2.5 px-4 text-[#55607A] font-medium whitespace-nowrap">{entry.date}</td>
                                                            <td className="py-2.5 px-4 font-semibold text-[#0A1A3F]">{entry.concept}</td>
                                                            <td className="py-2.5 px-4 text-right font-mono font-bold text-[#0A1A3F] tabular-nums">{entry.debit > 0 ? clp(entry.debit) : '-'}</td>
                                                            <td className="py-2.5 px-4 text-right font-mono font-bold text-[#1F6BFF] tabular-nums">{entry.credit > 0 ? clp(entry.credit) : '-'}</td>
                                                         </tr>
                                                      ))}
                                                   </tbody>
                                                </table>
                                             </div>
                                          </div>
                                       </td>
                                    </tr>
                                 )}
                              </React.Fragment>
                           );
                        })
                     )}
                  </tbody>
               </table>
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
               <div className="pt-4 border-t border-[#E2EAFD] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="text-[#55607A] font-medium">
                     Mostrando <span className="font-bold text-[#0A1A3F]">{(currentPage - 1) * itemsPerPage + 1}</span> a{' '}
                     <span className="font-bold text-[#0A1A3F]">{Math.min(currentPage * itemsPerPage, balances.length)}</span> de{' '}
                     <span className="font-bold text-[#0A1A3F]">{balances.length}</span> resultados
                  </div>
                  <div className="flex items-center gap-2">
                     <button
                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold px-3.5 py-1.5 disabled:opacity-40 transition-colors cursor-pointer"
                     >
                        Anterior
                     </button>
                     <div className="font-bold text-[#0A1A3F] px-2">
                        Página {currentPage} de {totalPages}
                     </div>
                     <button
                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                        className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold px-3.5 py-1.5 disabled:opacity-40 transition-colors cursor-pointer"
                     >
                        Siguiente
                     </button>
                  </div>
               </div>
            )}
         </div>
      </div>
   );
}

