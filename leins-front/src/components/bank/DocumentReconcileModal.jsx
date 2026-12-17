// src/components/bank/DocumentReconcileModal.jsx
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Modal from '../Modal';
import {
   fetchDocumentReconcileCandidates,
   reconcileOne,
   reconcileBulk,
   listReconciliations,
   unreconcile,
} from '../../services/reconcileApi';
import { toast } from '../Toaster';
import {
   BuildingLibraryIcon,
   CalendarDaysIcon,
   CheckCircleIcon,
   ArrowPathIcon,
   MagnifyingGlassIcon,
   SparklesIcon,
   LinkIcon,
   ArrowUturnLeftIcon,
} from '@heroicons/react/24/outline';

function useDebounced(value, delay = 300) {
   const [debounced, setDebounced] = useState(value);
   useEffect(() => {
      const handler = setTimeout(() => setDebounced(value), delay);
      return () => clearTimeout(handler);
   }, [value, delay]);
   return debounced;
}

const currencyFmt = new Intl.NumberFormat('es-CL', {
   style: 'currency',
   currency: 'CLP',
   maximumFractionDigits: 0,
});
const clp = (val) => currencyFmt.format(Number(val || 0));

export default function DocumentReconcileModal({
   isOpen,
   onClose,
   document: doc,
   entityId,
   onSuccess,
}) {
   const [candidates, setCandidates] = useState([]);
   const [loadingCandidates, setLoadingCandidates] = useState(false);
   const [reconcilingId, setReconcilingId] = useState(null);
   const [selectedCandidates, setSelectedCandidates] = useState([]);
   const [bulkReconciling, setBulkReconciling] = useState(false);

   const [reconciliations, setReconciliations] = useState([]);
   const [loadingReconciliations, setLoadingReconciliations] = useState(false);
   const [unreconcilingId, setUnreconcilingId] = useState(null);

   const [searchQuery, setSearchQuery] = useState('');
   const debSearchQuery = useDebounced(searchQuery, 300);

   const dateFmt = useMemo(() => new Intl.DateTimeFormat('es-CL'), []);

   // Solo UNA sugerencia (la mejor calificada) puede llevar el badge "Mejor sugerencia"
   // CONDICIÓN ESTRICTA: El monto DEBE coincidir obligatoriamente (is_exact_amount)
   // y además debe coincidir el RUT o el nombre en glosa.
   const bestCandidateId = useMemo(() => {
      if (!Array.isArray(candidates)) return null;
      const best = candidates.find(
         (c) => Boolean(c.is_exact_amount) && (Boolean(c.is_rut_match) || Boolean(c.is_name_match))
      );
      return best ? best.id : null;
   }, [candidates]);
   const fmtDate = (val) => {
      if (!val) return '-';
      try {
         const parts = String(val).slice(0, 10).split('-');
         if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
         return dateFmt.format(new Date(val));
      } catch {
         return String(val);
      }
   };

   const isPaid = Boolean(doc?.is_reconciled);

   const loadCandidates = useCallback(async (signal) => {
      if (!entityId || !doc?.id) return;
      setLoadingCandidates(true);
      try {
         const isSale = doc.operation_type === 'INCOME' || [39, 41, 1001].includes(doc.doc_type_code);
         const res = await fetchDocumentReconcileCandidates({
            entityId,
            document_id: doc.id,
            operation_type: doc.operation_type || (isSale ? 'INCOME' : 'EXPENSE'),
            q: debSearchQuery?.trim() || '',
            limit: 20,
            signal,
         });
         setCandidates(Array.isArray(res.candidates) ? res.candidates : []);
      } catch (err) {
         if (err.name !== 'AbortError') {
            toast.error(err.message || 'Error al buscar movimientos bancarios');
         }
      } finally {
         setLoadingCandidates(false);
      }
   }, [entityId, doc?.id, doc?.operation_type, doc?.doc_type_code, debSearchQuery]);

   const loadReconciliations = useCallback(async () => {
      if (!entityId || !doc?.id) return;
      setLoadingReconciliations(true);
      try {
         const res = await listReconciliations({
            entityId,
            document_id: doc.id,
            limit: 10,
         });
         const items = Array.isArray(res.rows ?? res.data ?? res) ? (res.rows ?? res.data ?? res) : [];
         setReconciliations(items);
      } catch (err) {
         console.warn('Error al cargar conciliaciones existentes:', err);
      } finally {
         setLoadingReconciliations(false);
      }
   }, [entityId, doc?.id]);

   // 1. Cargar conciliaciones existentes (solo cuando se abre el modal o cambia el documento)
   useEffect(() => {
      if (!isOpen || !doc?.id || !entityId) {
         setReconciliations([]);
         setSelectedCandidates([]);
         return;
      }
      setSelectedCandidates([]);
      loadReconciliations();
   }, [isOpen, doc?.id, entityId, loadReconciliations]);

   // 2. Cargar candidatos en cartola (cuando se abre el modal o cambia la búsqueda)
   useEffect(() => {
      if (!isOpen || !doc?.id || !entityId) {
         setCandidates([]);
         setSearchQuery('');
         return;
      }

      if (isPaid) {
         setCandidates([]);
         return;
      }

      const ctrl = new AbortController();
      loadCandidates(ctrl.signal);

      return () => ctrl.abort();
   }, [isOpen, doc?.id, entityId, isPaid, loadCandidates]);

   const toggleSelectCandidate = (candidate) => {
      if (!candidate?.id) return;
      setSelectedCandidates((prev) => {
         const exists = prev.some((item) => item.id === candidate.id);
         if (exists) return prev.filter((item) => item.id !== candidate.id);
         return [...prev, candidate];
      });
   };

   const handleBulkReconcile = async () => {
      if (!entityId || !doc?.id || selectedCandidates.length === 0) return;
      setBulkReconciling(true);
      try {
         let remainingDoc = Math.abs(Number(doc.remaining_amount ?? doc.total_amount ?? 0));
         const pairs = selectedCandidates
            .map((cand) => {
               const candAvail = Math.abs(Number(cand.remaining_amount || cand.amount || 0));
               const amount = remainingDoc > 0 ? Math.min(candAvail, remainingDoc) : candAvail;
               if (remainingDoc > 0) remainingDoc = Math.max(0, remainingDoc - amount);
               return {
                  bank_transaction_id: Number(cand.id),
                  document_id: Number(doc.id),
                  amount,
               };
            })
            .filter((p) => p.bank_transaction_id && p.document_id && p.amount > 0);

         if (!pairs.length) {
            toast.error('No hay monto disponible para aplicar a los movimientos seleccionados');
            return;
         }

         if (pairs.length === 1) {
            await reconcileOne({
               entityId,
               bank_transaction_id: pairs[0].bank_transaction_id,
               document_id: pairs[0].document_id,
               amount: pairs[0].amount,
            });
         } else {
            await reconcileBulk({
               entityId,
               pairs,
               method: 'manual-multi',
            });
         }

         const totalApplied = pairs.reduce((sum, p) => sum + p.amount, 0);
         toast.success(
            pairs.length > 1
               ? `${pairs.length} movimientos conciliados por ${clp(totalApplied)}`
               : `Documento conciliado con el movimiento de ${clp(totalApplied)}`
         );
         setSelectedCandidates([]);
         onSuccess?.();
         onClose();
      } catch (err) {
         toast.error(err.message || 'Error al conciliar los movimientos seleccionados');
      } finally {
         setBulkReconciling(false);
      }
   };

   const handleReconcile = async (candidate) => {
      if (!entityId || !doc?.id || !candidate?.id) return;
      setReconcilingId(candidate.id);
      try {
         const remainingDoc = Math.abs(Number(doc.remaining_amount ?? doc.total_amount ?? 0));
         const remainingBank = Math.abs(Number(candidate.remaining_amount || candidate.amount || 0));
         const matchAmount = Math.min(remainingDoc > 0 ? remainingDoc : remainingBank, remainingBank);

         await reconcileOne({
            entityId,
            bank_transaction_id: candidate.id,
            document_id: doc.id,
            amount: matchAmount > 0 ? matchAmount : undefined,
         });

         toast.success(`Documento conciliado con el movimiento de ${clp(matchAmount)}`);
         onSuccess?.();
         onClose();
      } catch (err) {
         toast.error(err.message || 'Error al conciliar con el banco');
      } finally {
         setReconcilingId(null);
      }
   };

   const handleUnreconcile = async (recId) => {
      if (!entityId || !recId) return;
      setUnreconcilingId(recId);
      try {
         await unreconcile({
            id: recId,
            entityId,
            kind: 'document',
         });
         toast.success('Conciliación revertida');
         onSuccess?.();
         loadReconciliations();
         // Al desconciliar, la factura vuelve a estar pendiente, por lo que cargamos sugerencias de cartola
         loadCandidates();
      } catch (err) {
         toast.error(err.message || 'Error al desconciliar');
      } finally {
         setUnreconcilingId(null);
      }
   };

   if (!isOpen || !doc) return null;

   const isSale = doc.operation_type === 'INCOME' || [39, 41, 1001].includes(doc.doc_type_code);
   const isHonorarium = [1002].includes(doc.doc_type_code) || String(doc.doc_type || '').toLowerCase().includes('honorario');
   const isPayroll = [2001, 2002].includes(Number(doc.doc_type_code));
   const counterpartyLabel = isSale
      ? 'Cliente / Razón Social'
      : isHonorarium
      ? 'Prestador / Emisor'
      : isPayroll
      ? 'Trabajador / Entidad'
      : 'Proveedor / Razón Social';
   const nameMatchBadgeLabel = isSale
      ? 'Cliente en glosa'
      : isHonorarium
      ? 'Prestador en glosa'
      : isPayroll
      ? 'Trabajador en glosa'
      : 'Proveedor en glosa';
   const cartolaSectionTitle = isSale
      ? 'Abonos y transferencias en cartola'
      : 'Cargos y transferencias en cartola';
   const paidStatusLabel = isSale ? 'Cobrado' : 'Pagado';
   const paidNoticeText = isSale
      ? 'Este documento se encuentra totalmente cobrado y conciliado con el banco'
      : 'Este documento se encuentra totalmente pagado y conciliado con el banco';

   const docTotal = Number(doc.total_amount ?? doc.total ?? 0);
   const docRemaining = Number(doc.remaining_amount ?? (isPaid ? 0 : docTotal));
   const selectedIdsSet = new Set(selectedCandidates.map((c) => c.id));
   const selectedAvailableTotal = selectedCandidates.reduce(
      (sum, c) => sum + Math.abs(Number(c.remaining_amount || c.amount || 0)),
      0
   );
   const selectedApplicableTotal = docRemaining > 0
      ? Math.min(selectedAvailableTotal, docRemaining)
      : selectedAvailableTotal;
   const remainingAfterSelection = Math.max(0, docRemaining - selectedApplicableTotal);

   return (
      <Modal isOpen={isOpen} onClose={onClose} title="Conciliación con Banco" maxWidth="max-w-2xl">
         <div className="space-y-4 text-[#0A1A3F] font-sans">
            {/* Header del Documento */}
            <div className="p-4 rounded-2xl bg-[#F8FAFF] border border-[#E2EAFD] space-y-3">
               <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2EAFD] pb-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                     <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-black tracking-wide bg-[#1F6BFF] text-white shadow-xs">
                        {doc.doc_type || (isPayroll ? (Number(doc.doc_type_code) === 2002 ? 'Previred' : 'Liquidación') : 'Documento')}
                     </span>
                     <span className="font-black font-nunito text-[#0A1A3F] text-sm">
                        Folio #{doc.folio || doc.id}
                     </span>
                     <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white border border-[#E2EAFD] text-[#55607A]">
                        {fmtDate(doc.date || doc.issue_date)}
                     </span>
                  </div>
                  <div>
                     {isPaid ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#EEF3FF] text-[#1F6BFF]">
                           <span className="w-2 h-2 rounded-full bg-[#1F6BFF]" />
                           <span>{paidStatusLabel}</span>
                        </span>
                     ) : (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#0A1A3F] text-white">
                           <span className="w-2 h-2 rounded-full bg-[#1F6BFF]" />
                           <span>Sin conciliar</span>
                        </span>
                     )}
                  </div>
               </div>

               <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                     <span className="text-[#55607A] block uppercase tracking-wider text-[10px] font-bold">
                        {counterpartyLabel}
                     </span>
                     <div className="font-bold text-[#0A1A3F] truncate mt-0.5" title={doc.counterparty_name || doc.client_name}>
                        {doc.counterparty_name || doc.client_name || '—'}
                     </div>
                     <div className="font-mono text-[#8E9BB5] text-[11px]">
                        RUT: {doc.counterparty_rut || doc.client_rut || 'Sin RUT'}
                     </div>
                  </div>

                  <div className="sm:text-right">
                     <span className="text-[#55607A] block uppercase tracking-wider text-[10px] font-bold">
                        Monto Total / Pendiente
                     </span>
                     <div className="text-base font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">
                        {clp(docTotal)}
                     </div>
                     {!isPaid && docRemaining < docTotal && docRemaining > 0 && (
                        <div className="text-amber-600 font-bold text-[11px] tabular-nums">
                           Saldo pendiente: {clp(docRemaining)}
                        </div>
                     )}
                  </div>
               </div>
            </div>

            {/* Sección de Movimientos Bancarios Vinculados */}
            {((isPaid && loadingReconciliations) || reconciliations.length > 0) && (
               <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                     <div className="flex items-center gap-2 text-xs font-black font-nunito text-[#0A1A3F]">
                        <span>Movimientos Bancarios Vinculados</span>
                        {!loadingReconciliations && reconciliations.length > 0 && (
                           <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[10px] font-black bg-[#1F6BFF] text-white tabular-nums">
                              {reconciliations.length}
                           </span>
                        )}
                     </div>
                  </div>

                  {loadingReconciliations ? (
                     <div className="rounded-2xl border border-[#E2EAFD] bg-white p-4 flex items-center justify-between animate-pulse shadow-xs">
                        <div className="space-y-2">
                           <div className="h-3.5 w-44 bg-[#EFF3FF] rounded-md" />
                           <div className="h-3 w-60 bg-[#F8FAFF] rounded-md" />
                        </div>
                        <div className="h-8 w-24 bg-[#EFF3FF] rounded-full" />
                     </div>
                  ) : (
                     <div className="space-y-2.5">
                        {reconciliations.map((rec) => {
                           const bankName = rec.bank_name || rec.bank_account?.bank_name || 'Banco';
                           const accountLabel = rec.account_label || '';
                           const txDate = rec.bank_issued_at || rec.issued_at;
                           const txDesc = rec.bank_description || rec.description;
                           const txAmount = rec.amount_applied || rec.bank_amount || rec.amount;

                           return (
                              <div
                                 key={rec.id}
                                 className="rounded-2xl border border-[#E2EAFD] bg-white p-4 shadow-xs hover:border-[#1F6BFF]/40 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                 <div className="space-y-1.5 min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                       <span className="font-black font-nunito text-sm text-[#0A1A3F]">{bankName}</span>
                                       {accountLabel && (
                                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F8FAFF] border border-[#E2EAFD] text-[#55607A] font-mono">
                                             {accountLabel}
                                          </span>
                                       )}
                                       {txDate && (
                                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#55607A] tabular-nums">
                                             <CalendarDaysIcon className="w-3.5 h-3.5 text-[#8E9BB5]" />
                                             <span>{fmtDate(txDate)}</span>
                                          </span>
                                       )}
                                    </div>
                                    {txDesc && (
                                       <div className="text-[#55607A] text-xs truncate" title={txDesc}>
                                          {txDesc}
                                       </div>
                                    )}
                                 </div>

                                 <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#EFF3FF]">
                                    <div className="sm:text-right">
                                       <span className="block text-[10px] font-bold uppercase tracking-wider text-[#8E9BB5]">
                                          Monto aplicado
                                       </span>
                                       <span className="font-black font-nunito text-base text-[#1F6BFF] tabular-nums">
                                          {clp(txAmount)}
                                       </span>
                                    </div>
                                    <button
                                       type="button"
                                       onClick={() => handleUnreconcile(rec.id)}
                                       disabled={unreconcilingId === rec.id}
                                       className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-full transition disabled:opacity-50 cursor-pointer"
                                       title="Deshacer esta conciliación"
                                    >
                                       <ArrowUturnLeftIcon className="w-3.5 h-3.5" />
                                       {unreconcilingId === rec.id ? 'Revirtiendo...' : 'Desconciliar'}
                                    </button>
                                 </div>
                              </div>
                           );
                        })}
                     </div>
                  )}
               </div>
            )}

            {/* Si ya está pagado/cobrado */}
            {isPaid ? (
               <div className="p-4 rounded-2xl bg-[#EEF3FF] border border-[#DCE6FF] flex items-start gap-3">
                  <div className="h-8 w-8 rounded-full bg-[#1F6BFF] text-white flex items-center justify-center shrink-0 mt-0.5">
                     <CheckCircleIcon className="w-4.5 h-4.5" />
                  </div>
                  <div className="space-y-0.5">
                     <div className="text-xs font-black font-nunito text-[#0A1A3F]">
                        Conciliación completa · {paidStatusLabel} al 100%
                     </div>
                     <p className="text-[11.5px] text-[#55607A] leading-relaxed">
                        {paidNoticeText}. Si necesitas reasignarlo a otro movimiento, presiona <span className="font-bold text-[#0A1A3F]">Desconciliar</span> arriba.
                     </p>
                  </div>
               </div>
            ) : (
               /* Sección de Búsqueda y Sugerencias de Movimientos Bancarios */
               <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                     <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#55607A] uppercase tracking-wider">
                        <SparklesIcon className="w-4 h-4 text-[#1F6BFF]" />
                        <span>{cartolaSectionTitle}</span>
                     </div>

                     <div className="relative w-full sm:w-64">
                        <input
                           type="text"
                           className="w-full h-9 pl-8 pr-3 text-xs rounded-full border border-[#DCE6FF] bg-[#F5F8FE] text-[#0A1A3F] placeholder-[#8E9BB5] focus:outline-none focus:border-[#1F6BFF] focus:bg-white transition"
                           placeholder="Buscar por monto o glosa..."
                           value={searchQuery}
                           onChange={(e) => setSearchQuery(e.target.value)}
                        />
                        <MagnifyingGlassIcon className="w-3.5 h-3.5 text-[#8E9BB5] absolute left-3 top-2.5" />
                     </div>
                  </div>

                  {loadingCandidates ? (
                     <div className="p-8 text-center text-[#1F6BFF] font-semibold text-xs flex items-center justify-center gap-2">
                        <ArrowPathIcon className="w-4 h-4 animate-spin" />
                        <span>Buscando coincidencias en la cartola bancaria...</span>
                     </div>
                  ) : candidates.length === 0 ? (
                     <div className="p-8 text-center bg-[#F8FAFF] rounded-2xl border border-[#E2EAFD] text-[#55607A] text-xs space-y-1">
                        <p className="font-bold text-[#0A1A3F]">No se encontraron movimientos bancarios pendientes coincidentes.</p>
                        <p>Puedes ingresar palabras clave o el monto en el buscador superior para revisar la cartola.</p>
                     </div>
                  ) : (
                     <div className="space-y-2 max-h-72 overflow-y-auto pr-1 light-scrollbar">
                        {candidates.map((cand) => {
                           const isReconciling = reconcilingId === cand.id;
                           const isBestSuggestion = bestCandidateId === cand.id;
                           const isSelected = selectedIdsSet.has(cand.id);

                           return (
                              <div
                                 key={cand.id}
                                 onClick={() => toggleSelectCandidate(cand)}
                                 className={`p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 group cursor-pointer ${
                                    isSelected
                                       ? 'border-[#1F6BFF] bg-[#EEF3FF]/80 ring-1 ring-[#1F6BFF]/30'
                                       : isBestSuggestion
                                       ? 'border-[#1F6BFF]/40 bg-[#EEF3FF]/60 ring-1 ring-[#1F6BFF]/15 hover:border-[#1F6BFF]/70'
                                       : 'border-[#E2EAFD] bg-white hover:border-[#1F6BFF]/40 hover:bg-[#F8FAFF]'
                                 }`}
                              >
                                 <div className="flex items-start gap-3 flex-1 min-w-0">
                                    <input
                                       type="checkbox"
                                       checked={isSelected}
                                       onChange={() => toggleSelectCandidate(cand)}
                                       onClick={(e) => e.stopPropagation()}
                                       aria-label={`Seleccionar movimiento ${cand.description || cand.id}`}
                                       className="mt-1 h-4 w-4 rounded border-[#CBD5E1] text-[#1F6BFF] focus:ring-[#1F6BFF] cursor-pointer shrink-0"
                                    />
                                    <div className="space-y-1.5 text-xs flex-1 min-w-0">
                                       <div className="flex flex-wrap items-center gap-1.5">
                                          {isBestSuggestion && (
                                             <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#1F6BFF] text-white shadow-2xs">
                                                Mejor sugerencia
                                             </span>
                                          )}
                                          {cand.is_exact_amount && (
                                             <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">
                                                Mismo monto
                                             </span>
                                          )}
                                          {cand.is_rut_match && (
                                             <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#EEF3FF] text-[#1F6BFF]">
                                                Coincide RUT
                                             </span>
                                          )}
                                          {cand.is_name_match && (
                                             <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-700">
                                                {nameMatchBadgeLabel}
                                             </span>
                                          )}
                                       </div>

                                       <div className="font-bold text-[#0A1A3F] truncate text-sm font-nunito" title={cand.description}>
                                          {cand.description || '(Sin descripción)'}
                                       </div>

                                       <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#55607A] font-mono">
                                          <span>{fmtDate(cand.issue_date)}</span>
                                          <span>•</span>
                                          <span>{cand.account_label || 'Cuenta Bancaria'}</span>
                                          {cand.document_ref && (
                                             <>
                                                <span>•</span>
                                                <span>N°: {cand.document_ref}</span>
                                             </>
                                          )}
                                       </div>
                                    </div>
                                 </div>

                                 <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 shrink-0">
                                    <div className="text-right">
                                       <div className="text-base font-black font-nunito text-[#1F6BFF] tabular-nums">
                                          {clp(cand.remaining_amount || cand.amount)}
                                       </div>
                                       {cand.remaining_amount < cand.amount && (
                                          <div className="text-[10px] text-[#55607A]">
                                             Total: {clp(cand.amount)}
                                          </div>
                                       )}
                                    </div>

                                    {selectedCandidates.length === 0 && (
                                       <button
                                          type="button"
                                          onClick={(e) => {
                                             e.stopPropagation();
                                             handleReconcile(cand);
                                          }}
                                          disabled={isReconciling || Boolean(reconcilingId) || bulkReconciling}
                                          className="px-4 py-1.5 rounded-full text-xs font-bold text-white bg-[#1F6BFF] hover:bg-[#1657D7] shadow-xs transition disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                                       >
                                          {isReconciling ? (
                                             <>
                                                <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                                                <span>Conciliando...</span>
                                             </>
                                          ) : (
                                             <>
                                                <LinkIcon className="w-3.5 h-3.5" />
                                                <span>Conciliar</span>
                                             </>
                                          )}
                                       </button>
                                    )}
                                 </div>
                              </div>
                           );
                        })}
                     </div>
                  )}

                  {/* Barra de conciliación múltiple */}
                  {selectedCandidates.length > 0 && (
                     <div className="p-3.5 rounded-2xl bg-[#0A1A3F] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                        <div className="space-y-0.5 text-xs">
                           <div className="font-black font-nunito flex items-center gap-2">
                              <span>{selectedCandidates.length} {selectedCandidates.length === 1 ? 'movimiento seleccionado' : 'movimientos seleccionados'}</span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#1F6BFF] text-white tabular-nums">
                                 Aplicar: {clp(selectedApplicableTotal)}
                              </span>
                           </div>
                           <div className="text-[11px] text-white/75 tabular-nums">
                              Disponible seleccionado: {clp(selectedAvailableTotal)}
                              {docRemaining > 0 && (
                                 <> · Saldo restante doc.: <span className="font-bold text-white">{clp(remainingAfterSelection)}</span></>
                              )}
                           </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                           <button
                              type="button"
                              onClick={() => setSelectedCandidates([])}
                              disabled={bulkReconciling}
                              className="px-3.5 py-1.5 rounded-full text-xs font-bold text-white/85 hover:text-white hover:bg-white/10 border border-white/20 transition cursor-pointer disabled:opacity-50"
                           >
                              Limpiar
                           </button>
                           <button
                              type="button"
                              onClick={handleBulkReconcile}
                              disabled={bulkReconciling}
                              className="px-4 py-1.5 rounded-full text-xs font-black text-white bg-[#1F6BFF] hover:bg-[#1657D7] shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                           >
                              {bulkReconciling ? (
                                 <>
                                    <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                                    <span>Conciliando...</span>
                                 </>
                              ) : (
                                 <>
                                    <LinkIcon className="w-3.5 h-3.5" />
                                    <span>Conciliar ({selectedCandidates.length})</span>
                                 </>
                              )}
                           </button>
                        </div>
                     </div>
                  )}
               </div>
            )}

            <div className="flex justify-end pt-3 border-t border-[#EFF3FF]">
               <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 rounded-full text-xs font-bold text-[#55607A] hover:text-[#0A1A3F] hover:bg-[#EEF3FF] border border-[#E2EAFD] bg-white transition cursor-pointer"
               >
                  Cerrar
               </button>
            </div>
         </div>
      </Modal>
   );
}
