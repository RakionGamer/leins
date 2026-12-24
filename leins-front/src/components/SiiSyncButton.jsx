import { useEffect, useRef, useState } from 'react';
import { useEntity } from '../context/EntityContext';
import { listSiiSyncJobs, startSiiSync } from '../services/entitiesApi';
import { toast } from './Toaster';

const INITIAL_POLL_DELAY_MS = 3000;
const POLL_INTERVAL_MS = 4000;
const MAX_POLL_DURATION_MS = 10 * 60 * 1000;
const MAX_CONSECUTIVE_ERRORS = 5;

const SII_SYNC_CONFIG = {
   invoices: {
      title: 'Facturas de compra',
      buttonLabel: 'Sincronizar compras',
   },
   boletas: {
      title: 'Boletas',
      buttonLabel: 'Sincronizar boletas',
   },
   'sales-invoices': {
      title: 'Facturas de venta',
      buttonLabel: 'Sincronizar facturas',
   },
   honorarios: {
      title: 'Boletas de honorarios',
      buttonLabel: 'Sincronizar honorarios',
   },
};

export default function SiiSyncButton({ type, onSyncSuccess, label, documentTypeOptions = [], directions = null, className = '' }) {
   const { entityId } = useEntity();
   const config = SII_SYNC_CONFIG[type] || { title: 'Documentos SII', buttonLabel: 'Sincronizar SII' };
   const isBoletas = type === 'boletas';
   const normalizedDocumentTypeOptions = Array.isArray(documentTypeOptions)
      ? documentTypeOptions
         .map((option) => ({ value: String(option.value), label: option.label }))
         .filter((option) => option.value && option.label)
      : [];
   const hasDocumentTypeOptions = normalizedDocumentTypeOptions.length > 0;

   const [isOpen, setIsOpen] = useState(false);
   const [loading, setLoading] = useState(false);
   const [trackingJob, setTrackingJob] = useState(null);
   const onSyncSuccessRef = useRef(onSyncSuccess);

   useEffect(() => {
      onSyncSuccessRef.current = onSyncSuccess;
   }, [onSyncSuccess]);

   // Si el usuario cambia de entidad mientras hay un job en seguimiento, detener el polling
   useEffect(() => {
      if (trackingJob && String(trackingJob.entityId) !== String(entityId)) {
         setTrackingJob(null);
      }
   }, [entityId, trackingJob]);

   // Polling liviano del job en segundo plano para refrescar la tabla automáticamente al terminar
   useEffect(() => {
      if (!trackingJob?.jobId || !trackingJob?.entityId) return undefined;

      let cancelled = false;
      let timerId = null;
      let consecutiveErrors = 0;
      const abortCtrl = new AbortController();

      const pollJob = async () => {
         if (cancelled) return;

         if (Date.now() - trackingJob.startedAt > MAX_POLL_DURATION_MS) {
            setTrackingJob(null);
            return;
         }

         try {
            const res = await listSiiSyncJobs({
               entityId: trackingJob.entityId,
               type,
               limit: 15,
               offset: 0,
               signal: abortCtrl.signal,
            });
            if (cancelled) return;

            consecutiveErrors = 0;
            const job = (res?.items || []).find((item) => String(item.id) === String(trackingJob.jobId));

            if (job?.status === 'success') {
               setTrackingJob(null);
               const inserted = Number(job.rows_inserted || 0);
               const updated = Number(job.rows_updated || 0);
               const detail = (inserted > 0 || updated > 0)
                  ? ` (${inserted} nuevas, ${updated} actualizadas)`
                  : '';
               toast({
                  type: 'success',
                  title: 'Sincronización completada',
                  message: `${config.title} actualizada${detail}.`,
               });
               onSyncSuccessRef.current?.({ jobId: trackingJob.jobId, job });
               return;
            }

            if (job?.status === 'failed') {
               setTrackingJob(null);
               toast({
                  type: 'error',
                  title: 'Sincronización fallida',
                  message: job.error_message || `El job #${trackingJob.jobId} terminó con error.`,
               });
               return;
            }
         } catch (err) {
            if (cancelled || err?.name === 'AbortError') return;
            consecutiveErrors += 1;
            if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
               setTrackingJob(null);
               return;
            }
         }

         if (!cancelled) {
            timerId = setTimeout(pollJob, POLL_INTERVAL_MS);
         }
      };

      timerId = setTimeout(pollJob, INITIAL_POLL_DELAY_MS);

      return () => {
         cancelled = true;
         if (timerId) clearTimeout(timerId);
         abortCtrl.abort();
      };
   }, [trackingJob, type, config.title]);

   const now = new Date();
   const [year, setYear] = useState(now.getFullYear());
   const [month, setMonth] = useState(now.getMonth() + 1);
   const [selectedDocumentTypes, setSelectedDocumentTypes] = useState(() => (
      normalizedDocumentTypeOptions.map((option) => option.value)
   ));

   const toggleDocumentType = (value) => {
      setSelectedDocumentTypes((current) => (
         current.includes(value)
            ? current.filter((item) => item !== value)
            : [...current, value]
      ));
   };

   const handleSync = async () => {
      if (!entityId) return;
      if (hasDocumentTypeOptions && selectedDocumentTypes.length === 0) {
         toast({ type: 'warning', title: 'Seleccion requerida', message: 'Selecciona al menos un tipo de documento.' });
         return;
      }
      setLoading(true);

      try {
         const result = await startSiiSync({
            entityId,
            year,
            month,
            type,
            documentTypes: hasDocumentTypeOptions
               ? selectedDocumentTypes.map((value) => Number(value)).filter(Number.isFinite)
               : null,
            directions,
         });

         toast({
            type: result?.duplicated ? 'warning' : 'info',
            title: result?.duplicated ? 'Proceso ya iniciado' : 'Proceso iniciado',
            message: result?.duplicated
               ? `Ya existe una sincronización en proceso para este periodo. Job ${result.jobId}. La tabla se actualizará al finalizar.`
               : result?.jobId ? `Job ${result.jobId} creado. La tabla se actualizará automáticamente al finalizar.` : 'El proceso corre en segundo plano.',
         });
         setIsOpen(false);

         if (result?.jobId) {
            setTrackingJob({
               jobId: result.jobId,
               entityId,
               startedAt: Date.now(),
            });
         } else {
            onSyncSuccessRef.current?.(result);
         }
      } catch (error) {
         toast({ type: 'error', title: 'Error', message: error.message });
      } finally {
         setLoading(false);
      }
   };

   return (
      <>
         <button
            onClick={() => setIsOpen(true)}
            title={trackingJob ? `Sincronizando en segundo plano (Job #${trackingJob.jobId})...` : undefined}
            className={className || "px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-2xl hover:bg-indigo-700 transition-colors flex items-center gap-2"}
         >
            {(!label || typeof label === 'string') && (
               <svg className={`w-4 h-4 ${trackingJob ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
               </svg>
            )}
            {label || config.buttonLabel}
            {trackingJob && (
               <span
                  className="inline-block w-2 h-2 rounded-full bg-[#1F6BFF] animate-pulse shrink-0"
                  aria-label="Sincronización en curso"
               />
            )}
         </button>

         {isOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
               <div className={`bg-bg-content rounded-2xl shadow-xl w-full ${isBoletas ? 'max-w-md' : 'max-w-sm'} p-6 border border-border-subtle`}>
                  <h3 className="text-lg font-bold text-heading mb-4">Sincronizar {config.title}</h3>

                  <p className="text-sm text-text-soft mb-4">
                     Este proceso se conecta al SII y descarga los documentos. Puede tomar varios minutos.
                  </p>

                  <div className="grid grid-cols-2 gap-4 mb-6">
                     <div>
                        <label className="block text-xs font-medium text-text-soft mb-1">Año</label>
                        <input
                           type="number"
                           value={year}
                           onChange={(e) => setYear(e.target.value)}
                           className="w-full h-10 px-3 rounded-xl border border-border-subtle bg-surface-1 text-text-main"
                        />
                     </div>
                     <div>
                        <label className="block text-xs font-medium text-text-soft mb-1">Mes</label>
                        <select
                           value={month}
                           onChange={(e) => setMonth(e.target.value)}
                           className="w-full h-10 px-3 rounded-xl border border-border-subtle bg-surface-1 text-text-main appearance-none"
                        >
                           <option value="ALL">Todo el año</option>
                           {[...Array(12)].map((_, i) => (
                              <option key={i + 1} value={i + 1}>{i + 1}</option>
                           ))}
                        </select>
                     </div>
                  </div>

                  {hasDocumentTypeOptions && (
                     <div className="mb-6">
                        <label className="block text-xs font-medium text-text-soft mb-2">Tipo documento</label>
                        <div className="grid gap-2">
                           {normalizedDocumentTypeOptions.map((option) => (
                              <label
                                 key={option.value}
                                 className="flex items-center gap-3 rounded-xl border border-border-subtle bg-surface-1 px-3 py-2 text-sm text-text-main"
                              >
                                 <input
                                    type="checkbox"
                                    checked={selectedDocumentTypes.includes(option.value)}
                                    onChange={() => toggleDocumentType(option.value)}
                                    className="h-4 w-4 rounded border-border-subtle text-brand focus:ring-brand"
                                 />
                                 <span>{option.label}</span>
                              </label>
                           ))}
                        </div>
                     </div>
                  )}

                  {isBoletas && (
                     <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200 space-y-1.5">
                        <div className="font-bold flex items-center gap-1.5">
                           <span aria-hidden="true">⚠️</span>
                           <span>Aviso importante del SII</span>
                        </div>
                        <p className="leading-relaxed">
                           El SII permite solo <strong>1 sincronización diaria por RUT y período</strong> para el detalle de boletas electrónicas (códigos 39 y 41). Si emites boletas por fuera más tarde hoy, el SII no permitirá sincronizarlas nuevamente hasta mañana.
                        </p>
                     </div>
                  )}

                  <div className="flex justify-end gap-2">
                     <button
                        onClick={() => setIsOpen(false)}
                        disabled={loading}
                        className="px-4 py-2 text-sm text-text-main hover:bg-surface-2 rounded-xl transition-colors"
                     >
                        Cancelar
                     </button>
                     <button
                        onClick={handleSync}
                        disabled={loading}
                        className="px-4 py-2 text-sm font-medium bg-brand text-white rounded-xl hover:bg-brand-strong transition-colors disabled:opacity-50 flex items-center gap-2"
                     >
                        {loading && <span className="animate-spin h-3 w-3 border-2 border-white/30 border-t-white rounded-full" />}
                        {loading ? 'Iniciando...' : 'Iniciar'}
                     </button>
                  </div>
               </div>
            </div>
         )}
      </>
   );
}
