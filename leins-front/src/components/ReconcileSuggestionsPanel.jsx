import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { fetchSuggestionsFast, reconcileOne, reconcileBulk, listReconciliations, unreconcile } from '../services/reconcileApi';
import { toast } from '../components/Toaster';
import { getSiiDocumentTypeLabel, getSiiDocumentTypeShortLabel } from '../utils/siiConstants';

function fmt(n) {
   if (n == null) return '-';
   return new Intl.NumberFormat('es-CL', { minimumFractionDigits: 0 }).format(Number(n));
}

function isoDate(d) {
   if (!d) return '-';
   const dt = typeof d === 'string' ? new Date(d) : d;
   return dt.toISOString().slice(0, 10);
}

function HoverTip({ label = 'Detalle', content }) {
   const triggerRef = useRef(null);
   const [open, setOpen] = useState(false);
   const [position, setPosition] = useState({ top: 0, left: 0 });

   const updatePosition = useCallback(() => {
      const node = triggerRef.current;
      if (!node) return;

      const rect = node.getBoundingClientRect();
      const tooltipWidth = 320;
      const estimatedHeight = 170;
      const margin = 12;

      let left = rect.left + rect.width / 2 - tooltipWidth / 2;
      left = Math.max(margin, Math.min(left, window.innerWidth - tooltipWidth - margin));

      let top = rect.bottom + 8;
      if (top + estimatedHeight > window.innerHeight - margin) {
         top = Math.max(margin, rect.top - estimatedHeight - 8);
      }

      setPosition({ top, left });
   }, []);

   useEffect(() => {
      if (!open) return undefined;
      updatePosition();

      const onViewportChange = () => updatePosition();
      window.addEventListener('scroll', onViewportChange, true);
      window.addEventListener('resize', onViewportChange);

      return () => {
         window.removeEventListener('scroll', onViewportChange, true);
         window.removeEventListener('resize', onViewportChange);
      };
   }, [open, updatePosition]);

   if (!content) return null;

   return (
      <span
         ref={triggerRef}
         className="relative inline-flex"
         onMouseEnter={() => setOpen(true)}
         onMouseLeave={() => setOpen(false)}
         onFocus={() => setOpen(true)}
         onBlur={() => setOpen(false)}
      >
         <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F8FAFF] border border-[#E2EAFD] text-[#55607A] hover:border-[#1F6BFF]/40 hover:text-[#1F6BFF] cursor-help select-none transition-colors">
            {label}
         </span>
         {open && createPortal(
            <span
               className="pointer-events-none rounded-2xl border border-[#E2EAFD] bg-white p-3 text-xs text-[#0A1A3F] shadow-xl whitespace-pre-line leading-relaxed"
               style={{
                  position: 'fixed',
                  top: position.top,
                  left: position.left,
                  width: 320,
                  zIndex: 99999,
               }}
            >
               {content}
            </span>,
            document.body
         )}
      </span>
   );
}

function candidateTone(idx) {
   if (idx === 0) {
      return {
         card: 'border-[#1F6BFF]/40 bg-[#F8FAFF] ring-1 ring-[#1F6BFF]/15',
         rank: 'bg-[#1F6BFF] text-white',
      };
   }
   if (idx === 1) {
      return {
         card: 'border-[#E2EAFD] bg-white',
         rank: 'bg-[#EEF3FF] text-[#1F6BFF]',
      };
   }
   return {
      card: 'border-[#E2EAFD] bg-white',
      rank: 'bg-[#F1F5F9] text-[#55607A]',
   };
}

function confidenceLabel(value) {
   if (value === 'high') return 'Confianza alta';
   if (value === 'medium') return 'Confianza media';
   return 'Confianza baja';
}

function confidenceBadge(value) {
   if (value === 'high') return 'bg-[#EEF3FF] text-[#1F6BFF]';
   if (value === 'medium') return 'bg-[#FFF6E5] text-[#B86E00]';
   return 'bg-[#F1F5F9] text-[#55607A]';
}

function confidenceSummary(value, reasons = []) {
   const reasonSet = new Set(Array.isArray(reasons) ? reasons : []);
   const hasExactAmount = reasonSet.has('suma=exacta') || reasonSet.has('monto=exacto');
   const hasCounterparty = reasonSet.has('mismo-rut')
      || reasonSet.has('misma-contraparte')
      || reasonSet.has('rut-emisor-en-glosa')
      || reasonSet.has('nombre-en-glosa')
      || reasonSet.has('folio-en-glosa')
      || reasonSet.has('historial-contraparte');

   if (value === 'high') {
      return hasExactAmount && hasCounterparty
         ? 'Muy probable: monto exacto y contraparte consistente.'
         : 'Muy probable: varios criterios calzan bien.';
   }
   if (value === 'medium') {
      return hasCounterparty
         ? 'Revisar: hay señal de contraparte, pero conviene validar montos.'
         : 'Revisar: monto y fecha calzan, sin señal fuerte de contraparte.';
   }
   return 'Baja certeza: revisar documentos antes de conciliar.';
}

function reasonLabel(reason) {
   const text = String(reason || '');
   const labels = {
      'suma=exacta': 'Suma exacta',
      'monto=exacto': 'Monto exacto',
      'mismo-rut': 'Mismo RUT',
      'misma-contraparte': 'Misma contraparte',
      'mismo-dia': 'Mismo dia',
      'rut-emisor-en-glosa': 'RUT en transferencia',
      'nombre-en-glosa': 'Nombre en transferencia',
      'folio-en-glosa': 'Folio en glosa',
      'historial-contraparte': 'Historial previo',
   };

   if (labels[text]) return labels[text];
   if (text.startsWith('fecha+/-')) return `Fecha cercana (${text.replace('fecha+/-', '+/-')})`;
   if (text.startsWith('monto~+/-')) return `Monto cercano (${text.replace('monto~+/-', '+/-$')})`;
   if (text.startsWith('suma~+/-')) return `Suma cercana (${text.replace('suma~+/-', '+/-$')})`;
   return text;
}

function formatReasons(reasons) {
   return Array.isArray(reasons) && reasons.length
      ? reasons.map(reasonLabel).join(' | ')
      : 'Sin criterios';
}

function criteriaDetail({ date, total, amount, diff, confidence, reasons }) {
   return [
      confidence ? confidenceSummary(confidence, reasons) : null,
      date ? `Fecha ${isoDate(date)}` : null,
      total != null ? `Total $${fmt(total)}` : null,
      amount != null ? `Monto $${fmt(amount)}` : null,
      diff != null ? `Diferencia $${fmt(Math.abs(Number(diff || 0)))}` : null,
      ...(Array.isArray(reasons) ? reasons.map(reasonLabel) : []),
   ].filter(Boolean).join('\n');
}

function groupPairs(row, group) {
   const txId = row?.bank_tx?.id;
   if (!txId || !Array.isArray(group?.documents)) return [];

   return group.documents
      .map((doc) => ({
         bank_transaction_id: txId,
         document_id: Number(doc.id),
         amount: Number(doc.amount ?? doc.remaining_amount ?? 0),
      }))
      .filter((pair) => pair.bank_transaction_id && pair.document_id && pair.amount > 0);
}

function groupDetail(group) {
   const docs = Array.isArray(group?.documents) ? group.documents : [];
   const lines = docs.map((doc) => (
      `${getSiiDocumentTypeShortLabel(doc.doc_type_code)} folio ${doc.folio || doc.id} - ${doc.counterparty_rut || '-'} - ${isoDate(doc.issue_date)} - $${fmt(doc.amount ?? doc.remaining_amount)}`
   ));

   return [
      `Score: ${Number(group?.score || 0).toFixed(3)}`,
      `Confianza: ${confidenceLabel(group?.confidence)}`,
      `Total: $${fmt(group?.total_amount)}`,
      `Diferencia: $${fmt(Math.abs(Number(group?.diff_amount || 0)))}`,
      `Criterios: ${formatReasons(group?.reasons)}`,
      '',
      ...lines,
   ].join('\n');
}

export default function ReconcileSuggestionsPanel({
   entityId,
   accountId,
   type,
   dateFrom,
   dateTo,
   daysWindow = 45,
   docTypeCodes = null,
   onApplied
}) {
   const queryClient = useQueryClient();
   const [pageSize, setPageSize] = useState(100);
   const [page, setPage] = useState(0);
   const [bulk, setBulk] = useState(new Map());
   const [pendingGroup, setPendingGroup] = useState(null);

   const { data, isLoading, isFetching, isError, error } = useQuery({
      queryKey: ['reconcileSuggestions', { entityId, accountId, type, dateFrom, dateTo, daysWindow, page, pageSize }],
      queryFn: ({ signal }) => {
         const params = {
            entityId,
            type,
            dateFrom,
            dateTo,
            daysWindow,
            limit: pageSize,
            offset: page * pageSize,
            signal
         };
         if (accountId) params.accountId = accountId;
         return fetchSuggestionsFast(params);
      },
      enabled: !!entityId,
      keepPreviousData: true,
      // si la busqueda se pasa del tope de tiempo del servidor, preferimos fallar rapido
      // y mostrar el error en vez de reintentar varias veces y quedar "pegado" cargando
      retry: 1
   });

   const rows = useMemo(() => {
      const codeSet = Array.isArray(docTypeCodes) && docTypeCodes.length > 0
         ? new Set(docTypeCodes.map((n) => Number(n)))
         : null;
      return (data?.rows || [])
         .map((row) => {
            if (!codeSet) return row;
            const candidates = (row?.candidates || []).filter((c) => codeSet.has(Number(c.doc_type_code)));
            const candidate_groups = (row?.candidate_groups || []).filter((g) =>
               Array.isArray(g?.docs) && g.docs.length > 0 && g.docs.every((d) => codeSet.has(Number(d.doc_type_code)))
            );
            return { ...row, candidates, candidate_groups };
         })
         .filter((row) => (row?.candidates || []).length > 0 || (row?.candidate_groups || []).length > 0);
   }, [data?.rows, docTypeCodes]);
   const total = Number(data?.total || 0);
   const hasMore = Boolean(data?.has_more);
   const isEstimated = Boolean(data?.is_estimated);
   const bulkPairsCount = useMemo(() => (
      Array.from(bulk.values()).reduce((sum, item) => sum + (Array.isArray(item?.pairs) ? item.pairs.length : 0), 0)
   ), [bulk]);

   const bulkButtonLabel = useMemo(() => {
      if (bulk.size === 0) return 'Conciliar sugeridas';
      if (bulk.size === bulkPairsCount) {
         return `Conciliar sugeridas (${bulk.size})`;
      }
      return `Conciliar sugeridas (${bulk.size} movs · ${bulkPairsCount} docs)`;
   }, [bulk.size, bulkPairsCount]);

   useEffect(() => {
      const next = new Map();
      rows.forEach((r) => {
         const tx = r.bank_tx;
         const bestGroup = r.candidate_groups?.[0];
         const top = r.candidates?.[0];
         if (!tx) return;

         if (bestGroup) {
            const pairs = groupPairs(r, bestGroup);
            if (pairs.length) {
               next.set(tx.id, { kind: 'group', pairs, label: `${pairs.length} docs` });
               return;
            }
         }

         if (top) {
            next.set(tx.id, {
               kind: 'single',
               pairs: [{ bank_transaction_id: tx.id, document_id: top.id }],
               label: '1 doc',
            });
         }
      });
      setBulk(next);
   }, [rows]);

   const recOneMut = useMutation({
      mutationFn: (payload) => reconcileOne(payload),
      onSuccess: () => {
         toast.success('Conciliado correctamente');
         queryClient.invalidateQueries({ queryKey: ['reconcileSuggestions'] });
         if (onApplied) onApplied();
      },
      onError: (err) => toast.error(err.message || 'Error al conciliar')
   });

   const recBulkMut = useMutation({
      mutationFn: (pairs) => reconcileBulk({ entityId, pairs, method: 'suggested' }),
      onSuccess: () => {
         toast.success('Conciliacion masiva exitosa');
         setPendingGroup(null);
         setBulk(new Map());
         queryClient.invalidateQueries({ queryKey: ['reconcileSuggestions'] });
         if (onApplied) onApplied();
      },
      onError: (err) => toast.error(err.message || 'Error masivo')
   });

   const [linksFor, setLinksFor] = useState(null);
   const { data: linksData, isLoading: loadingLinks } = useQuery({
      queryKey: ['reconciliations', entityId, linksFor],
      queryFn: () => listReconciliations({ entityId, bank_transaction_id: linksFor, limit: 100, offset: 0 }),
      enabled: !!linksFor
   });
   const links = linksData?.rows || [];

   const undoMut = useMutation({
      mutationFn: ({ id, kind }) => unreconcile({ id, entityId, kind }),
      onSuccess: () => {
         toast.success('Conciliacion deshecha');
         queryClient.invalidateQueries({ queryKey: ['reconciliations', entityId, linksFor] });
         queryClient.invalidateQueries({ queryKey: ['reconcileSuggestions'] });
         if (onApplied) onApplied();
      },
      onError: (err) => toast.error(err.message || 'Error al deshacer')
   });

   const doReconcileOne = (row, cand, amountStr) => {
      const payload = { entityId, bank_transaction_id: row.bank_tx.id, document_id: cand.id };
      const v = amountStr != null && String(amountStr).trim() !== '' ? Number(amountStr) : null;
      if (v != null) payload.amount = v;
      recOneMut.mutate(payload);
   };

   const doReconcileGroup = (row, group) => {
      const pairs = groupPairs(row, group);
      if (!pairs.length) return toast.error('El grupo no tiene montos pendientes para conciliar');
      setPendingGroup({ row, group, pairs });
   };

   const confirmPendingGroup = () => {
      if (!pendingGroup?.pairs?.length) return;
      recBulkMut.mutate(pendingGroup.pairs);
   };

   const doReconcileBest = (row) => {
      const bestGroup = row.candidate_groups?.[0];
      if (bestGroup) return doReconcileGroup(row, bestGroup);

      const top = row.candidates?.[0];
      if (top) doReconcileOne(row, top, null);
   };

   const doBulk = () => {
      if (bulk.size === 0) return;
      const pairs = Array.from(bulk.values()).flatMap((item) => item.pairs || []);
      if (!pairs.length) return;
      if (window.confirm(`Seguro que deseas conciliar ${pairs.length} aplicacion(es) en ${bulk.size} movimiento(s)?`)) {
         recBulkMut.mutate(pairs);
      }
   };

   const undoLink = (id, kind) => {
      if (window.confirm(`Deshacer conciliacion #${id}?`)) {
         undoMut.mutate({ id, kind });
      }
   };

   const isBusy = isLoading || recOneMut.isPending || recBulkMut.isPending;

   return (
      <div className="mt-4 space-y-4 text-[#0A1A3F] font-sans">
         <section className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
               <div>
                  <div className="text-base font-black font-nunito text-[#0A1A3F]">Sugerencias de conciliación</div>
                  <div className="text-xs text-[#55607A] mt-0.5">
                     {isEstimated ? `Resultados en página: ${fmt(rows.length)}` : `Resultados: ${fmt(total)}`}
                     {isFetching && <span className="ml-2 animate-pulse font-bold text-[#1F6BFF]">actualizando...</span>}
                  </div>
               </div>
               <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold bg-[#EEF3FF] text-[#1F6BFF]">
                     Top 3 por movimiento
                  </span>
                  <HoverTip
                     label="Cómo funciona"
                     content={'Mostramos grupos de documentos cuando la suma calza con el movimiento y también 3 candidatos individuales por score.\nPuedes conciliar uno por uno o en bloque.'}
                  />
                  <button
                     className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-5 py-2 transition-colors shadow-sm disabled:opacity-45 cursor-pointer"
                     disabled={isBusy || bulk.size === 0}
                     onClick={doBulk}
                     title={bulk.size > 0 ? `${bulk.size} movimiento(s) seleccionado(s) con ${bulkPairsCount} documento(s)` : undefined}
                  >
                     {bulkButtonLabel}
                  </button>
               </div>
            </div>
         </section>

         <section className="space-y-4">
            {isError ? (
               <div className="bg-[#FEE2E2] rounded-2xl border border-[#FECACA] p-5 text-xs font-semibold text-[#B91C1C]">
                  {error?.message || 'No se pudieron cargar las sugerencias.'}
                  {' '}Prueba acotar el rango de fechas o filtrar por una cuenta bancaria específica.
               </div>
            ) : (!isLoading && rows.length === 0) ? (
               <div className="bg-white rounded-2xl border border-[#E2EAFD] p-10 text-center text-xs text-[#8E9BB5] shadow-xs">
                  No hay sugerencias de conciliación para los filtros seleccionados.
               </div>
            ) : (
               rows.map((row) => {
                  const tx = row.bank_tx;
                  const groups = row.candidate_groups || [];
                  const top = row.candidates?.[0];
                  const hasBest = groups.length > 0 || Boolean(top);
                  return (
                     <article key={tx.id} className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs hover:border-[#1F6BFF]/35 transition-colors">
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between pb-4 border-b border-[#EFF3FF]">
                           <div className="min-w-0 flex-1">
                              <div className="text-base font-black font-nunito text-[#0A1A3F] leading-snug truncate" title={tx.description || '(sin descripción)'}>
                                 {tx.description || '(sin descripción)'}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 mt-2">
                                 <span className="text-xs font-semibold text-[#55607A] tabular-nums">{isoDate(tx.issued_at)}</span>
                                 <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F8FAFF] border border-[#E2EAFD] text-[#55607A] font-mono">
                                    TX #{tx.id}
                                 </span>
                                 <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EEF3FF] text-[#1F6BFF] tabular-nums">
                                    Saldo ${fmt(tx.remaining_amount)}
                                 </span>
                                 <HoverTip label="Glosa" content={tx.description || '(sin descripción)'} />
                                 <button
                                    type="button"
                                    className="text-xs font-bold text-[#1F6BFF] hover:underline underline-offset-2 cursor-pointer"
                                    onClick={() => setLinksFor(tx.id)}
                                 >
                                    Ver aplicaciones
                                 </button>
                              </div>
                           </div>

                           <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-2 shrink-0">
                              <div className="lg:text-right">
                                 <div className="text-[10px] font-bold uppercase tracking-wider text-[#8E9BB5]">Monto movimiento</div>
                                 <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums">${fmt(tx.amount)}</div>
                              </div>
                              {hasBest ? (
                                 <button
                                    type="button"
                                    className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-4 py-2 transition-colors shadow-xs disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                    disabled={isBusy}
                                    onClick={() => doReconcileBest(row)}
                                 >
                                    {groups.length ? 'Conciliar mejor grupo' : 'Conciliar mejor'}
                                 </button>
                              ) : (
                                 <span className="text-xs text-[#8E9BB5]">Sin acción</span>
                              )}
                           </div>
                        </div>

                        {groups.length > 0 && (
                           <div className="mt-4">
                              <div className="mb-2.5 flex flex-wrap items-center gap-2">
                                 <div className="text-[11px] font-bold uppercase tracking-wider text-[#55607A]">Calces múltiples</div>
                                 <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#0A1A3F] text-white">
                                    Suma de documentos
                                 </span>
                              </div>
                              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-3">
                                 {groups.map((group, idx) => {
                                    const pairs = groupPairs(row, group);
                                    return (
                                       <div
                                          key={`${tx.id}-group-${idx}`}
                                          className={`rounded-2xl border p-4 transition-all hover:border-[#1F6BFF]/40 ${
                                             idx === 0 ? 'border-[#1F6BFF]/40 bg-[#F8FAFF] ring-1 ring-[#1F6BFF]/15' : 'border-[#E2EAFD] bg-white'
                                          }`}
                                       >
                                          <div className="flex items-start justify-between gap-3">
                                             <div className="min-w-0">
                                                <div className="font-black font-nunito text-sm text-[#0A1A3F]">
                                                   Grupo #{idx + 1} · {group.documents_count || pairs.length} docs
                                                </div>
                                                <div className="text-xs text-[#55607A] mt-0.5 tabular-nums">
                                                   Total <span className="font-bold text-[#0A1A3F]">${fmt(group.total_amount)}</span> · Dif. ${fmt(Math.abs(Number(group.diff_amount || 0)))}
                                                </div>
                                             </div>
                                             <div className="flex flex-col items-end gap-1 shrink-0">
                                                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black ${idx === 0 ? 'bg-[#1F6BFF] text-white' : 'bg-[#F1F5F9] text-[#55607A]'}`}>
                                                   {idx === 0 ? 'Mejor' : `#${idx + 1}`}
                                                </span>
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${confidenceBadge(group.confidence)}`}>
                                                   {confidenceLabel(group.confidence)}
                                                </span>
                                             </div>
                                          </div>

                                          <div className="mt-3 space-y-1.5 border-t border-[#EFF3FF] pt-2.5">
                                             {(group.documents || []).slice(0, 4).map((doc) => (
                                                <div key={doc.id} className="flex items-center justify-between gap-2 text-xs">
                                                   <span className="truncate font-medium text-[#0A1A3F]" title={`${getSiiDocumentTypeLabel(doc.doc_type_code)} - Folio ${doc.folio || doc.id}`}>
                                                      {getSiiDocumentTypeShortLabel(doc.doc_type_code)} #{doc.folio || doc.id}
                                                   </span>
                                                   <span className="shrink-0 font-mono font-bold text-[#55607A] tabular-nums">${fmt(doc.amount ?? doc.remaining_amount)}</span>
                                                </div>
                                             ))}
                                             {(group.documents || []).length > 4 && (
                                                <div className="text-[11px] text-[#8E9BB5]">+{group.documents.length - 4} documento(s)</div>
                                             )}
                                          </div>

                                          <div className="mt-3 pt-2.5 border-t border-[#EFF3FF] flex flex-wrap items-center justify-between gap-2">
                                             <div className="flex flex-wrap items-center gap-1.5">
                                                <HoverTip
                                                   label="Criterios"
                                                   content={criteriaDetail({
                                                      total: group.total_amount,
                                                      diff: group.diff_amount,
                                                      confidence: group.confidence,
                                                      reasons: group.reasons,
                                                   })}
                                                />
                                                <HoverTip label="Detalle" content={groupDetail(group)} />
                                             </div>
                                             <button
                                                type="button"
                                                className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#1F6BFF] hover:text-white hover:border-[#1F6BFF] text-[#0A1A3F] font-bold text-xs px-3.5 py-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                                                disabled={isBusy || pairs.length === 0}
                                                onClick={() => doReconcileGroup(row, group)}
                                             >
                                                Conciliar grupo
                                             </button>
                                          </div>
                                       </div>
                                    );
                                 })}
                              </div>
                           </div>
                        )}

                        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                           {row.candidates && row.candidates.map((c, idx) => {
                              const tone = candidateTone(idx);
                              return (
                                 <div key={c.id} className={`rounded-2xl border p-4 ${tone.card} transition-all hover:border-[#1F6BFF]/45 flex flex-col justify-between`}>
                                    <div>
                                       <div className="flex items-start justify-between gap-2">
                                          <div className="min-w-0">
                                             <div className="font-black font-nunito text-sm text-[#0A1A3F] truncate" title={`${getSiiDocumentTypeLabel(c.doc_type_code)} - Folio ${c.folio || '-'}`}>
                                                {getSiiDocumentTypeShortLabel(c.doc_type_code)} · Folio {c.folio || '-'}
                                             </div>
                                             <div className="text-[11px] font-mono text-[#55607A] mt-0.5 truncate" title={c.counterparty_rut || '-'}>
                                                {c.counterparty_rut || '-'} · ${fmt(c.remaining_amount ?? c.total_amount)}
                                             </div>
                                          </div>
                                          <div className="flex flex-col items-end gap-1 shrink-0">
                                             <div className="flex items-center gap-1">
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black ${tone.rank}`}>#{idx + 1}</span>
                                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F8FAFF] border border-[#E2EAFD] text-[#55607A] font-mono">
                                                   {Number(c.score).toFixed(3)}
                                                </span>
                                             </div>
                                             <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold ${confidenceBadge(c.confidence)}`}>
                                                {confidenceLabel(c.confidence)}
                                             </span>
                                          </div>
                                       </div>

                                       <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                                          <HoverTip
                                             label="Criterios"
                                             content={criteriaDetail({
                                                date: c.issue_date,
                                                total: c.total_amount,
                                                confidence: c.confidence,
                                                reasons: c.reasons,
                                             })}
                                          />
                                          <HoverTip
                                             label="Detalle doc."
                                             content={`Documento: ${getSiiDocumentTypeLabel(c.doc_type_code)} / Folio ${c.folio || '-'}\nRUT: ${c.counterparty_rut || '-'}\nFecha: ${isoDate(c.issue_date)}\nScore: ${Number(c.score).toFixed(3)}\nConfianza: ${confidenceLabel(c.confidence)}\nTotal: ${fmt(c.total_amount)}\nSaldo: ${fmt(c.remaining_amount)}\nCriterios: ${formatReasons(c.reasons)}`}
                                          />
                                          {idx === 0 && (
                                             <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#EEF3FF] text-[#1F6BFF]">
                                                <span className="relative flex h-1.5 w-1.5">
                                                   <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#1F6BFF] opacity-75" />
                                                   <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#1F6BFF]" />
                                                </span>
                                                Recomendada
                                             </span>
                                          )}
                                       </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 mt-3.5 pt-3 border-t border-[#EFF3FF]">
                                       <input
                                          type="number"
                                          placeholder="Monto opcional"
                                          className="flex-1 min-w-[110px] h-9 px-3 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] placeholder-[#8E9BB5] focus:outline-none focus:border-[#1F6BFF] tabular-nums"
                                          id={`amt-${tx.id}-${c.id}`}
                                       />
                                       <button
                                          type="button"
                                          className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#1F6BFF] hover:text-white hover:border-[#1F6BFF] text-[#0A1A3F] font-bold text-xs px-4 py-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                                          disabled={isBusy}
                                          onClick={() => {
                                             const v = document.getElementById(`amt-${tx.id}-${c.id}`)?.value;
                                             doReconcileOne(row, c, v);
                                          }}
                                       >
                                          Conciliar
                                       </button>
                                    </div>
                                 </div>
                              );
                           })}
                        </div>
                     </article>
                  );
               })
            )}
         </section>

         <section className="bg-white rounded-2xl border border-[#E2EAFD] px-5 py-3.5 shadow-xs">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
               <div className="text-xs font-medium text-[#55607A]">
                  {isEstimated ? (
                     <>Página <span className="font-bold text-[#0A1A3F]">{page + 1}</span></>
                  ) : (
                     <>Página <span className="font-bold text-[#0A1A3F]">{page + 1}</span> de <span className="font-bold text-[#0A1A3F]">{Math.max(1, Math.ceil(total / pageSize))}</span></>
                  )}
               </div>
               <div className="flex flex-wrap items-center gap-2">
                  <button
                     type="button"
                     className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-3.5 py-1.5 transition-colors disabled:opacity-40 cursor-pointer"
                     disabled={page === 0 || isBusy}
                     onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                     Anterior
                  </button>
                  <button
                     type="button"
                     className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-3.5 py-1.5 transition-colors disabled:opacity-40 cursor-pointer"
                     disabled={isBusy || (isEstimated ? !hasMore : (page + 1) * pageSize >= total)}
                     onClick={() => setPage((p) => p + 1)}
                  >
                     Siguiente
                  </button>
                  <label className="text-xs font-bold text-[#55607A] ml-1">Filas</label>
                  <select
                     className="h-8 px-2.5 text-xs font-semibold rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] focus:outline-none focus:border-[#1F6BFF] cursor-pointer"
                     value={pageSize}
                     onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}
                  >
                     <option value={20}>20</option>
                     <option value={50}>50</option>
                     <option value={100}>100 (Recomendado)</option>
                     <option value={200}>200 (Todas)</option>
                  </select>
               </div>
            </div>
         </section>

         {linksFor != null && typeof document !== 'undefined' && createPortal(
            <div className="fixed inset-0 bg-[#0A1A3F]/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center z-[200] p-3" onClick={() => setLinksFor(null)}>
               <div className="bg-white rounded-2xl border border-[#E2EAFD] shadow-2xl w-[95vw] max-w-4xl max-h-[80vh] overflow-auto text-[#0A1A3F]" onClick={(e) => e.stopPropagation()}>
                  <div className="p-4 border-b border-[#E2EAFD] flex items-center justify-between sticky top-0 bg-white">
                     <div className="font-black font-nunito text-base text-[#0A1A3F]">Historial de movimiento #{linksFor}</div>
                     <button
                        type="button"
                        className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] text-xs font-bold px-3.5 py-1.5 transition-colors cursor-pointer"
                        onClick={() => setLinksFor(null)}
                     >
                        Cerrar
                     </button>
                  </div>
                  <div className="p-4">
                     {loadingLinks ? (
                        <div className="p-6 text-center text-xs font-bold text-[#1F6BFF] animate-pulse">Cargando aplicaciones...</div>
                     ) : (!links || links.length === 0) ? (
                        <div className="p-6 text-center text-xs text-[#8E9BB5]">No se encontraron conciliaciones previas.</div>
                     ) : (
                        <div className="overflow-x-auto rounded-xl border border-[#E2EAFD]">
                           <table className="min-w-full text-xs text-left">
                              <thead className="bg-[#F8FAFF] border-b border-[#E2EAFD] text-[#55607A] font-bold">
                                 <tr>
                                    <th className="py-2.5 px-3">#</th>
                                    <th className="py-2.5 px-3">Documento</th>
                                    <th className="py-2.5 px-3 text-right">Monto</th>
                                    <th className="py-2.5 px-3 text-right">Acciones</th>
                                 </tr>
                              </thead>
                              <tbody className="divide-y divide-[#EFF3FF]">
                                 {links.map((l) => {
                                    const isBankMatch = l.kind === 'bank_transaction';
                                    return (
                                       <tr key={`${l.kind || 'document'}-${l.id}`} className="hover:bg-[#F8FAFF]">
                                          <td className="py-2.5 px-3 font-mono font-bold text-[#55607A]">{l.id}</td>
                                          <td className="py-2.5 px-3 font-medium text-[#0A1A3F]">
                                             {isBankMatch
                                                ? `Cruce con mov. ${l.folio || `MOV-${l.target_bank_transaction_id}`} - ${l.bank_description || '-'} - ${isoDate(l.issue_date)}`
                                                : `${getSiiDocumentTypeShortLabel(l.doc_type_code)} - folio ${l.folio} - ${l.counterparty_rut} - ${isoDate(l.issue_date)}`}
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-mono font-bold text-[#1F6BFF] tabular-nums">${fmt(l.amount_applied)}</td>
                                          <td className="py-2.5 px-3 text-right">
                                             <button
                                                type="button"
                                                className="rounded-full px-3 py-1 text-xs font-bold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] transition-colors disabled:opacity-50 cursor-pointer"
                                                onClick={() => undoLink(l.id, l.kind)}
                                                disabled={undoMut.isPending}
                                             >
                                                Deshacer
                                             </button>
                                          </td>
                                       </tr>
                                    );
                                 })}
                              </tbody>
                           </table>
                        </div>
                     )}
                  </div>
               </div>
            </div>,
            document.body
         )}

         {pendingGroup && createPortal(
            <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#0A1A3F]/45 backdrop-blur-[1px] p-3" onClick={() => setPendingGroup(null)}>
               <div
                  className="w-full max-w-5xl max-h-[88vh] overflow-hidden rounded-2xl border border-[#E2EAFD] bg-white text-[#0A1A3F] shadow-2xl font-sans"
                  onClick={(e) => e.stopPropagation()}
               >
                  <div className="sticky top-0 z-10 flex flex-col gap-3 border-b border-[#E2EAFD] bg-white p-5 md:flex-row md:items-start md:justify-between">
                     <div>
                        <div className="text-lg font-black font-nunito text-[#0A1A3F]">Revisar grupo antes de conciliar</div>
                        <div className="mt-1 text-xs text-[#55607A]">
                           {confidenceSummary(pendingGroup.group.confidence, pendingGroup.group.reasons)}
                        </div>
                     </div>
                     <button
                        type="button"
                        className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] text-xs font-bold px-4 py-1.5 transition-colors cursor-pointer"
                        onClick={() => setPendingGroup(null)}
                     >
                        Cerrar
                     </button>
                  </div>

                  <div className="max-h-[calc(88vh-84px)] overflow-auto p-5 light-scrollbar">
                     <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                        <section className="rounded-2xl border border-[#E2EAFD] bg-[#F8FAFF] p-4">
                           <div className="text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Movimiento bancario</div>
                           <div className="mt-2 text-sm font-black font-nunito text-[#0A1A3F]">{pendingGroup.row.bank_tx.description || '(sin descripción)'}</div>
                           <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-[#55607A] tabular-nums">{isoDate(pendingGroup.row.bank_tx.issued_at)}</span>
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-[#E2EAFD] text-[#55607A] font-mono">
                                 TX #{pendingGroup.row.bank_tx.id}
                              </span>
                           </div>
                           <div className="mt-3 text-2xl font-black font-nunito text-[#1F6BFF] tabular-nums">${fmt(pendingGroup.row.bank_tx.amount)}</div>
                           <div className="mt-0.5 text-xs text-[#55607A] tabular-nums">Saldo ${fmt(pendingGroup.row.bank_tx.remaining_amount)}</div>
                        </section>

                        <section className="rounded-2xl border border-[#E2EAFD] bg-[#F8FAFF] p-4">
                           <div className="text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Grupo sugerido</div>
                           <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                              <div>
                                 <div className="text-[11px] text-[#55607A]">Documentos</div>
                                 <div className="font-black font-nunito text-sm text-[#0A1A3F] tabular-nums">{pendingGroup.group.documents_count || pendingGroup.pairs.length}</div>
                              </div>
                              <div>
                                 <div className="text-[11px] text-[#55607A]">Diferencia</div>
                                 <div className="font-black font-nunito text-sm text-[#0A1A3F] tabular-nums">${fmt(Math.abs(Number(pendingGroup.group.diff_amount || 0)))}</div>
                              </div>
                              <div>
                                 <div className="text-[11px] text-[#55607A]">Suma</div>
                                 <div className="font-black font-nunito text-sm text-[#0A1A3F] tabular-nums">${fmt(pendingGroup.group.total_amount)}</div>
                              </div>
                              <div>
                                 <div className="text-[11px] text-[#55607A]">Score</div>
                                 <div className="font-black font-nunito text-sm text-[#0A1A3F] tabular-nums">{Number(pendingGroup.group.score || 0).toFixed(3)}</div>
                              </div>
                           </div>
                           <div className="mt-3 flex flex-wrap gap-1.5">
                              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold ${confidenceBadge(pendingGroup.group.confidence)}`}>
                                 {confidenceLabel(pendingGroup.group.confidence)}
                              </span>
                              {(pendingGroup.group.reasons || []).slice(0, 5).map((reason) => (
                                 <span key={reason} className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-[#E2EAFD] text-[#55607A]">
                                    {reasonLabel(reason)}
                                 </span>
                              ))}
                           </div>
                        </section>

                        <section className="rounded-2xl border border-[#E2EAFD] bg-[#F8FAFF] p-4 flex flex-col justify-between">
                           <div>
                              <div className="text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Revisión</div>
                              <div className="mt-2 text-xs text-[#55607A] leading-relaxed">
                                 Confirma que los documentos correspondan al mismo pago antes de aplicar la conciliación.
                              </div>
                           </div>
                           <div className="mt-3 flex flex-col gap-2">
                              <button
                                 type="button"
                                 className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs w-full px-4 py-2 transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
                                 disabled={recBulkMut.isPending}
                                 onClick={confirmPendingGroup}
                              >
                                 {recBulkMut.isPending ? 'Conciliando...' : `Conciliar grupo (${pendingGroup.pairs.length})`}
                              </button>
                              <button
                                 type="button"
                                 className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs w-full px-4 py-2 transition-colors cursor-pointer"
                                 disabled={recBulkMut.isPending}
                                 onClick={() => setPendingGroup(null)}
                              >
                                 Cancelar
                              </button>
                           </div>
                        </section>
                     </div>

                     <div className="mt-4 overflow-hidden rounded-2xl border border-[#E2EAFD]">
                        <table className="min-w-full text-xs text-left">
                           <thead className="bg-[#F8FAFF] border-b border-[#E2EAFD] text-[#55607A] font-bold">
                              <tr>
                                 <th className="py-2.5 px-3">Tipo</th>
                                 <th className="py-2.5 px-3">Folio</th>
                                 <th className="py-2.5 px-3">Fecha</th>
                                 <th className="py-2.5 px-3">Contraparte</th>
                                 <th className="py-2.5 px-3 text-right">Monto</th>
                              </tr>
                           </thead>
                           <tbody className="divide-y divide-[#EFF3FF]">
                              {(pendingGroup.group.documents || []).map((doc) => (
                                 <tr key={doc.id} className="hover:bg-[#F8FAFF]">
                                    <td className="py-2.5 px-3 font-bold text-[#1F6BFF]">{getSiiDocumentTypeShortLabel(doc.doc_type_code)}</td>
                                    <td className="py-2.5 px-3 font-mono font-bold text-[#0A1A3F]">{doc.folio || doc.id}</td>
                                    <td className="py-2.5 px-3 text-[#55607A] tabular-nums">{isoDate(doc.issue_date)}</td>
                                    <td className="py-2.5 px-3">
                                       <div className="font-bold text-[#0A1A3F]">{doc.counterparty_name || '-'}</div>
                                       <div className="text-[11px] font-mono text-[#8E9BB5]">{doc.counterparty_rut || '-'}</div>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono font-bold text-[#0A1A3F] tabular-nums">${fmt(doc.amount ?? doc.remaining_amount)}</td>
                                 </tr>
                              ))}
                           </tbody>
                        </table>
                     </div>
                  </div>
               </div>
            </div>,
            document.body
         )}
      </div>
   );
}
