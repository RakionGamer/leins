import React, { useEffect, useState } from 'react';
import Modal from '../../../components/Modal';
import { getPayrollSlipById } from '../../../services/payrollApi';

const clp = (v) =>
   new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(Number(v || 0));

export default function PayrollSlipDetailModal({ isOpen, onClose, entityId, slipId }) {
   const [data, setData] = useState(null);
   const [loading, setLoading] = useState(false);

   useEffect(() => {
      if (!isOpen || !entityId || !slipId) return;
      setLoading(true);
      getPayrollSlipById(entityId, slipId)
         .then((res) => setData(res.item))
         .catch(() => setData(null))
         .finally(() => setLoading(false));
   }, [isOpen, entityId, slipId]);

   return (
      <Modal
         open={isOpen}
         onClose={onClose}
         title={data ? `Detalle: ${data.counterparty_name} (${String(data.period_month).padStart(2, '0')}/${data.period_year})` : 'Detalle de Liquidación'}
         size="lg"
      >
         {loading ? (
            <div className="py-10 text-center text-sm text-[var(--muted)]">Cargando detalle...</div>
         ) : !data ? (
            <div className="py-10 text-center text-sm text-[var(--muted)]">No se encontró información.</div>
         ) : (
            <div className="space-y-5">
               <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[var(--surface-hover)]/40 p-3 rounded-xl border border-[var(--border)]">
                  <div>
                     <div className="text-[11px] text-[var(--muted)]">Costo Empresa</div>
                     <div className="text-sm font-bold text-blue-600">{clp(data.costo_empresa)}</div>
                  </div>
                  <div>
                     <div className="text-[11px] text-[var(--muted)]">Líquido a Pagar</div>
                     <div className="text-sm font-bold text-[var(--heading)]">{clp(data.liquido_a_pagar)}</div>
                  </div>
                  <div>
                     <div className="text-[11px] text-[var(--muted)]">Pagado en Banco</div>
                     <div className="text-sm font-bold text-emerald-600">{clp(data.paid_amount)}</div>
                  </div>
                  <div>
                     <div className="text-[11px] text-[var(--muted)]">Saldo Pendiente</div>
                     <div className="text-sm font-bold text-amber-600">{clp(data.remaining_amount)}</div>
                  </div>
               </div>

               {/* Asiento Contable */}
               <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] mb-2">
                     Desglose Contable (Asiento #{data.accounting_entry?.entry_number || '-'})
                  </h4>
                  {data.accounting_entry?.items?.length ? (
                     <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                        <table className="min-w-full text-xs">
                           <thead className="bg-[var(--surface-hover)] text-[var(--muted)]">
                              <tr>
                                 <th className="px-3 py-2 text-left">Cuenta</th>
                                 <th className="px-3 py-2 text-left">Concepto / Glosa</th>
                                 <th className="px-3 py-2 text-right">Debe</th>
                                 <th className="px-3 py-2 text-right">Haber</th>
                              </tr>
                           </thead>
                           <tbody className="divide-y divide-[var(--border)]">
                              {data.accounting_entry.items.map((it) => (
                                 <tr key={it.id}>
                                    <td className="px-3 py-2 font-mono text-[var(--heading)]">
                                       {it.account?.code} {it.account?.name}
                                    </td>
                                    <td className="px-3 py-2 text-[var(--heading)]">{it.description}</td>
                                    <td className="px-3 py-2 text-right font-mono">{Number(it.debit) > 0 ? clp(it.debit) : '-'}</td>
                                    <td className="px-3 py-2 text-right font-mono">{Number(it.credit) > 0 ? clp(it.credit) : '-'}</td>
                                 </tr>
                              ))}
                           </tbody>
                        </table>
                     </div>
                  ) : (
                     <p className="text-xs text-[var(--muted)]">Documento consolidado sin asiento individual directo (centralizado en liquidaciones).</p>
                  )}
               </div>

               {/* Pagos Conciliados */}
               <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] mb-2">
                     Pagos Bancarios Asociados
                  </h4>
                  {data.reconciliations?.length ? (
                     <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                        <table className="min-w-full text-xs">
                           <thead className="bg-[var(--surface-hover)] text-[var(--muted)]">
                              <tr>
                                 <th className="px-3 py-2 text-left">Fecha</th>
                                 <th className="px-3 py-2 text-left">Banco</th>
                                 <th className="px-3 py-2 text-left">Descripción</th>
                                 <th className="px-3 py-2 text-right">Monto Aplicado</th>
                              </tr>
                           </thead>
                           <tbody className="divide-y divide-[var(--border)]">
                              {data.reconciliations.map((r) => (
                                 <tr key={r.id}>
                                    <td className="px-3 py-2 whitespace-nowrap">{String(r.issued_at).slice(0, 10)}</td>
                                    <td className="px-3 py-2">{r.bank_name || '-'}</td>
                                    <td className="px-3 py-2">{r.description}</td>
                                    <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-600">{clp(r.amount_applied)}</td>
                                 </tr>
                              ))}
                           </tbody>
                        </table>
                     </div>
                  ) : (
                     <p className="text-xs text-[var(--muted)]">Aún no hay movimientos bancarios conciliados con este documento.</p>
                  )}
               </div>
            </div>
         )}
      </Modal>
   );
}
