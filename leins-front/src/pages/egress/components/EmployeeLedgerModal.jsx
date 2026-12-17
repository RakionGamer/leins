import React, { useEffect, useState } from 'react';
import Modal from '../../../components/Modal';
import { getEmployeeLedger } from '../../../services/payrollApi';

const clp = (v) =>
   new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(v || 0));

export default function EmployeeLedgerModal({ isOpen, onClose, entityId, employeeId, onReconcileSlip }) {
   const [data, setData] = useState(null);
   const [loading, setLoading] = useState(false);

   useEffect(() => {
      if (!isOpen || !entityId || !employeeId) return;
      setLoading(true);
      getEmployeeLedger(entityId, employeeId)
         .then((res) => setData(res))
         .catch(() => setData(null))
         .finally(() => setLoading(false));
   }, [isOpen, entityId, employeeId]);

   return (
      <Modal
         isOpen={isOpen}
         onClose={onClose}
         title={data?.employee ? `Ficha Sub-Auxiliar: ${data.employee.name} (${data.employee.rut})` : 'Ficha del Colaborador'}
         maxWidth="max-w-4xl"
      >
         {loading ? (
            <div className="py-10 text-center text-sm text-[#55607A]">Cargando historial...</div>
         ) : !data ? (
            <div className="py-10 text-center text-sm text-[#55607A]">No se pudo cargar la ficha.</div>
         ) : (
            <div className="space-y-4">
               <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#F8FAFF]/40 p-3.5 rounded-xl border border-[#E2EAFD]">
                  <div>
                     <div className="text-[11px] text-[#55607A]">Total Costo Empresa</div>
                     <div className="text-sm font-bold text-blue-600">{clp(data.summary.total_costo_empresa)}</div>
                  </div>
                  <div>
                     <div className="text-[11px] text-[#55607A]">Total Líquido Devengado</div>
                     <div className="text-sm font-bold text-[#0A1A3F]">{clp(data.summary.total_devengado_liquido)}</div>
                  </div>
                  <div>
                     <div className="text-[11px] text-[#55607A]">Total Pagado</div>
                     <div className="text-sm font-bold text-emerald-600">{clp(data.summary.total_pagado)}</div>
                  </div>
                  <div>
                     <div className="text-[11px] text-[#55607A]">Saldo Pendiente</div>
                     <div className="text-sm font-bold text-amber-600">{clp(data.summary.saldo_pendiente)}</div>
                  </div>
               </div>

               <div className="overflow-x-auto rounded-xl border border-[#E2EAFD]">
                  <table className="min-w-full text-xs">
                     <thead className="bg-[#F8FAFF] text-[#55607A]">
                        <tr>
                           <th className="px-3 py-2.5 text-left">Período</th>
                           <th className="px-3 py-2.5 text-right">Costo Empresa</th>
                           <th className="px-3 py-2.5 text-right">Leyes Soc.</th>
                           <th className="px-3 py-2.5 text-right">Líquido</th>
                           <th className="px-3 py-2.5 text-right">Pagado</th>
                           <th className="px-3 py-2.5 text-right">Pendiente</th>
                           <th className="px-3 py-2.5 text-center">Estado</th>
                           <th className="px-3 py-2.5 text-right">Acción</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-[#EFF3FF]">
                        {data.slips.length === 0 ? (
                           <tr>
                              <td colSpan={8} className="px-3 py-6 text-center text-[#55607A]">
                                 Sin liquidaciones registradas para este colaborador.
                              </td>
                           </tr>
                        ) : (
                           data.slips.map((s) => (
                              <tr key={s.id} className="hover:bg-[#F8FAFF]/40">
                                 <td className="px-3 py-2.5 font-medium text-[#0A1A3F]">
                                    {String(s.period_month).padStart(2, '0')}/{s.period_year}
                                 </td>
                                 <td className="px-3 py-2.5 text-right font-mono">{clp(s.costo_empresa)}</td>
                                 <td className="px-3 py-2.5 text-right font-mono">{clp(s.leyes_sociales)}</td>
                                 <td className="px-3 py-2.5 text-right font-mono font-semibold">{clp(s.liquido_a_pagar)}</td>
                                 <td className="px-3 py-2.5 text-right font-mono text-emerald-600">{clp(s.paid_amount)}</td>
                                 <td className="px-3 py-2.5 text-right font-mono text-amber-600">{clp(s.remaining_amount)}</td>
                                 <td className="px-3 py-2.5 text-center">
                                    <span
                                       className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-bold ${
                                          s.payment_status === 'PAID'
                                             ? 'bg-[#EEF3FF] text-[#1F6BFF]'
                                             : s.payment_status === 'PARTIAL'
                                             ? 'bg-[#FFF6E5] text-[#B86E00]'
                                             : 'bg-[#0A1A3F] text-white'
                                       }`}
                                    >
                                       <span
                                          className={`w-1.5 h-1.5 rounded-full ${
                                             s.payment_status === 'PARTIAL' ? 'bg-[#B86E00]' : 'bg-[#1F6BFF]'
                                          }`}
                                       />
                                       <span>
                                          {s.payment_status === 'PAID' ? 'Pagado' : s.payment_status === 'PARTIAL' ? 'Parcial' : 'Pendiente'}
                                       </span>
                                    </span>
                                 </td>
                                 <td className="px-3 py-2.5 text-right">
                                    <button
                                       type="button"
                                       onClick={() => onReconcileSlip?.(s)}
                                       className="text-blue-600 hover:underline font-medium"
                                    >
                                       {s.remaining_amount > 0 ? 'Asignar Pago' : 'Ver Pagos'}
                                    </button>
                                 </td>
                              </tr>
                           ))
                        )}
                     </tbody>
                  </table>
               </div>
            </div>
         )}
      </Modal>
   );
}
