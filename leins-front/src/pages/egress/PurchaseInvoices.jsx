// src/pages/egress/PurchaseInvoices.jsx
import { useEffect, useMemo, useState, useCallback } from 'react';
import { usePeriod } from '../../context/PeriodContext';
import { useEntityRequired } from '../../hooks/useEntityRequired';
import { useSearchParams } from 'react-router-dom';
import EntityRequiredNotice from 'components/EntityRequiredNotice';
import SiiSyncButton from 'components/SiiSyncButton';
import DateInput from 'components/DateInput';
import Modal from 'components/Modal';
import ManualExpenseForm from './components/ManualExpenseForm';
import EditExpenseForm from './components/EditExpenseForm';
import QuickClassifyModal from '../../components/accounting/QuickClassifyModal';
import DocumentReconcileModal from '../../components/bank/DocumentReconcileModal';
import { deleteManualIncome, listSiiDocuments } from '../../services/siiDocumentsApi';
import { SII_DOCUMENT_FILTERS, getSiiDocumentTypeLabel } from '../../utils/siiConstants';
import { toast } from 'components/Toaster';
import {
   PencilSquareIcon,
   TrashIcon,
} from '@heroicons/react/24/outline';
import {
   FiltroIcon,
   MasIcon,
   SincronizarIcon,
   DocumentoIcon,
   ReciboIcon,
   GraficoIcon,
   CobrarIcon,
   CheckIcon,
   ExcelIcon,
} from '../../components/icons/SidebarIcons';

function formatClp(value) {
   const num = Math.round(Number(value || 0));
   const formatted = Math.abs(num).toLocaleString('es-CL');
   return num < 0 ? `-$ ${formatted}` : `$ ${formatted}`;
}

function ResumenPagina({ items = [] }) {
   const fmt = new Intl.NumberFormat('es-CL');
   let exentoBruto = 0;
   let afectoIvaBruto = 0;
   let notasCredito = 0;
   let total = 0;

   for (const r of items ?? []) {
      const isNc = Number(r.doc_type_code) === 61;
      const exento = Number(r.exempt_amount ?? r.exento ?? 0);
      const afecto = Number(r.net_amount ?? r.afecto ?? 0);
      const iva = Number(r.vat_amount ?? r.iva ?? 0);
      const t = Number(r.total_amount ?? r.total ?? (exento + afecto + iva));

      if (isNc) {
         notasCredito += t;
         total -= t;
      } else {
         exentoBruto += exento;
         afectoIvaBruto += (afecto + iva);
         total += t;
      }
   }

   return (
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] flex items-center justify-center shrink-0">
               <DocumentoIcon className="w-5 h-5 text-[#0A1A3F]" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Documentos</div>
               <div className="text-2xl font-black font-nunito text-[#0A1A3F] mt-0.5">{fmt.format(items.length)}</div>
            </div>
         </div>

         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] flex items-center justify-center shrink-0">
               <ReciboIcon className="w-5 h-5 text-[#0A1A3F]" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Exento total</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{formatClp(exentoBruto)}</div>
            </div>
         </div>

         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] flex items-center justify-center shrink-0">
               <GraficoIcon className="w-5 h-5 text-[#0A1A3F]" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Afecto + IVA total</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{formatClp(afectoIvaBruto)}</div>
            </div>
         </div>

         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] flex items-center justify-center shrink-0">
               <CobrarIcon className="w-5 h-5 text-[#0A1A3F]" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Notas de crédito</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">
                  {notasCredito > 0 ? `-$ ${fmt.format(notasCredito)}` : '-$ 0'}
               </div>
            </div>
         </div>

         <div className="col-span-2 lg:col-span-1 bg-[#1F6BFF] text-white rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
            <div className="h-10 w-10 rounded-full bg-white/20 flex items-center justify-center text-white shrink-0">
               <CheckIcon className="w-5 h-5 stroke-white" />
            </div>
            <div>
               <div className="text-xs text-white/80 font-medium">Total final</div>
               <div className="text-xl font-black font-nunito text-white tabular-nums mt-0.5">{formatClp(total)}</div>
            </div>
         </div>
      </div>
   );
}

function DocTypeBadge({ code, name }) {
   const c = Number(code);
   let label = 'DOC';
   let bgLeft = 'bg-[#0A1A3F]';

   if (c === 33) {
      label = 'FAC';
      bgLeft = 'bg-[#0A1A3F]';
   } else if (c === 34) {
      label = 'EXE';
      bgLeft = 'bg-[#1F6BFF]';
   } else if (c === 39) {
      label = 'BTE';
      bgLeft = 'bg-[#1F6BFF]';
   } else if (c === 61) {
      label = 'NC';
      bgLeft = 'bg-[#E5484D]';
   } else if (c === 56) {
      label = 'ND';
      bgLeft = 'bg-[#13285C]';
   } else {
      label = name ? name.slice(0, 3).toUpperCase() : 'REC';
      bgLeft = 'bg-[#0A1A3F]';
   }

   return (
      <div className="inline-flex items-center rounded-md overflow-hidden text-[10px] font-bold shadow-2xs">
         <span className={`${bgLeft} text-white px-2 py-0.5 tracking-wider font-nunito`}>{label}</span>
         {code != null && (
            <span className="bg-[#EEF3FF] text-[#0A1A3F] px-1.5 py-0.5 font-mono border-y border-r border-[#DCE6FF]">
               {code}
            </span>
         )}
      </div>
   );
}

function periodToYYYYMM({ month, year }) {
   const m = String(month).padStart(2, '0');
   return `${year}-${m}`;
}

function todayYYYYMM() {
   const d = new Date();
   const m = String(d.getMonth() + 1).padStart(2, '0');
   return `${d.getFullYear()}-${m}`;
}

const currencyFmt = new Intl.NumberFormat('es-CL', {
   style: 'currency', currency: 'CLP', maximumFractionDigits: 0
});
const clp = (n) => currencyFmt.format(Number(n ?? 0));

const ctrl = 'w-full h-10 px-3 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] placeholder-[#8E9BB5] focus:outline-none focus:border-[#1F6BFF] transition';
const selectCtrl = ctrl + ' cursor-pointer';

function Pill({ children, colorClass = "bg-brand/10 text-brand ring-brand/20" }) {
   return <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ring-1 ${colorClass}`}>{children}</span>;
}

function ViewModeToggle({ mode, onChange }) {
   const btn = (key, label) => (
      <button
         type="button"
         onClick={() => onChange(key)}
         className={`px-3 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
            mode === key ? 'bg-white text-[#0A1A3F] shadow-xs' : 'text-[#55607A] hover:text-[#0A1A3F]'
         }`}
      >
         {label}
      </button>
   );
   return (
      <div className="inline-flex p-0.5 bg-[#EEF3FF] rounded-full items-center gap-0.5">
         {btn('month', 'Por mes')}
         {btn('range', 'Por rango')}
      </div>
   );
}

function MonthField({ value, onChange, disabled = false }) {
   return (
      <div className="space-y-1 w-full">
         <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Mes de operación</label>
         <input disabled={disabled} type="month" className={ctrl} value={value || ''} onChange={(e) => onChange(e.target.value)} />
      </div>
   );
}

function DateRangeField({ from, to, onFrom, onTo, disabled = false }) {
   const invalid = from && to && new Date(to) < new Date(from);
   return (
      <div className="space-y-1 w-full">
         <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Rango de fechas</label>
         <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <DateInput disabled={disabled} className={ctrl} value={from || ''} onChange={onFrom} />
            <span className="hidden sm:inline text-[#8E9BB5] font-medium shrink-0">—</span>
            <DateInput disabled={disabled} className={`${ctrl} ${invalid ? 'border-rose-500 ring-1 ring-rose-500' : ''}`} value={to || ''} onChange={onTo} min={from || undefined} />
         </div>
      </div>
   );
}

function useDebounced(value, delay = 300) {
   const [d, setD] = useState(value);
   useEffect(() => { const t = setTimeout(() => setD(value), delay); return () => clearTimeout(t) }, [value, delay]);
   return d;
}

export default function PurchaseInvoicesAdapted() {
   const { period } = usePeriod();
   const { entityId: activeEntityId, ready } = useEntityRequired();
   const [sp, setSp] = useSearchParams();

   const [exportingCsv, setExportingCsv] = useState(false);
   const [isManualModalOpen, setIsManualModalOpen] = useState(false);
   const [isEditModalOpen, setIsEditModalOpen] = useState(false);
   const [documentToEdit, setDocumentToEdit] = useState(null);
   const [classifyModalOpen, setClassifyModalOpen] = useState(false);
   const [documentToClassify, setDocumentToClassify] = useState(null);
   const [reconcileModalOpen, setReconcileModalOpen] = useState(false);
   const [documentToReconcile, setDocumentToReconcile] = useState(null);
   const [centralizationFilter, setCentralizationFilter] = useState(() => sp.get('centralization') || 'all');

   const [rows, setRows] = useState([]);
   const [loading, setLoading] = useState(true);
   const [err, setErr] = useState(null);

   const dateFmt = useMemo(() => new Intl.DateTimeFormat('es-CL'), []);
   const fmtDate = (s) => (s ? dateFmt.format(new Date(s)) : '');

   const orderArrow = (o) => (o === 'asc' ? '↑' : '↓');
   const intFmt = useMemo(() => new Intl.NumberFormat('es-CL'), []);
   const parsePosInt = (v, def) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.trunc(n) : def; };

   const [page, setPage] = useState(() => parsePosInt(sp.get('page'), 1));
   const allowedPageSizes = [20, 50, 100, 200];
   const [pageSize, setPageSize] = useState(() => { const n = Number(sp.get('limit')); return allowedPageSizes.includes(n) ? n : 50; });

   const [folioQuery, setFolioQuery] = useState(() => sp.get('folio') || '');
   const debFolioQuery = useDebounced(folioQuery, 300);
   const [searchQuery, setSearchQuery] = useState(() => sp.get('client') || sp.get('q') || '');
   const debSearchQuery = useDebounced(searchQuery, 300);
   const [docType, setDocType] = useState(() => sp.get('type') || '');
   const [sourceFilter, setSourceFilter] = useState(() => sp.get('source') || '');
   const [mode, setMode] = useState(() => (sp.get('mode') === 'range' ? 'range' : 'month'));
   const [filterMonth, setFilterMonth] = useState(() => sp.get('month') || todayYYYYMM());
   const [fromDate, setFromDate] = useState(() => sp.get('from') || '');
   const [toDate, setToDate] = useState(() => sp.get('to') || '');
   const [entityId, setEntityId] = useState(() => sp.get('entityId') || sp.get('entity_id') || (activeEntityId ? String(activeEntityId) : ''));

   const ALLOWED_SORT = new Set(['issue_date', 'folio', 'doc_type_code', 'counterparty_rut', 'counterparty_name', 'total_amount', 'created_at', 'updated_at']);
   const ALLOWED_ORDER = new Set(['asc', 'desc']);
   const [sort, setSort] = useState(() => ALLOWED_SORT.has(sp.get('sort')) ? sp.get('sort') : 'issue_date');
   const [order, setOrder] = useState(() => ALLOWED_ORDER.has(sp.get('order')) ? sp.get('order') : 'desc');

   const [total, setTotal] = useState(0);
   const [totalPages, setTotalPages] = useState(1);
   const [hasPrev, setHasPrev] = useState(false);
   const [hasNext, setHasNext] = useState(false);
   const [refreshTrigger, setRefreshTrigger] = useState(0);

   const pageTotals = useMemo(() => rows.reduce((acc, r) => {
      const mult = r.doc_type_code === 61 ? -1 : 1;
      return {
         exento: acc.exento + (Number(r.exento) || 0) * mult,
         afecto: acc.afecto + (Number(r.afecto) || 0) * mult,
         iva: acc.iva + (Number(r.iva) || 0) * mult,
         total: acc.total + (Number(r.total) || 0) * mult,
      };
   }, { exento: 0, afecto: 0, iva: 0, total: 0 }), [rows]);

   const effectiveMonth = useMemo(() => filterMonth || (period ? periodToYYYYMM(period) : todayYYYYMM()), [filterMonth, period]);
   const debEntityId = useDebounced(entityId, 300);

   const buildListParams = useCallback(({ pageOverride = page, limitOverride = pageSize, signal } = {}) => {
      const effectiveEntityId = debEntityId && /^\d+$/.test(String(debEntityId)) ? Number(debEntityId) : undefined;
      let reconciliationStatus = undefined;
      let classificationStatus = undefined;
      let centralizationStatus = undefined;

      if (centralizationFilter === 'unreconciled') reconciliationStatus = 'unreconciled';
      else if (centralizationFilter === 'unclassified') classificationStatus = 'unclassified';
      else if (centralizationFilter === 'pending') centralizationStatus = 'pending';
      else if (centralizationFilter === 'centralized') centralizationStatus = 'centralized';

      return {
         entityId: effectiveEntityId,
         operationType: 'EXPENSE',
         type: docType || undefined,
         excludeType: '1002,2001,2002,2003',
         folio: debFolioQuery?.trim() || undefined,
         client: debSearchQuery?.trim() || undefined,
         source: sourceFilter || undefined,
         month: mode === 'month' ? effectiveMonth : undefined,
         from: mode === 'range' ? (fromDate || undefined) : undefined,
         to: mode === 'range' ? (toDate || undefined) : undefined,
         reconciliationStatus,
         classificationStatus,
         centralizationStatus,
         page: pageOverride,
         limit: limitOverride,
         sort,
         order,
         signal,
      };
   }, [docType, debFolioQuery, debSearchQuery, page, pageSize, sort, order, mode, effectiveMonth, fromDate, toDate, debEntityId, sourceFilter, centralizationFilter]);

   const rangeInvalid = mode === 'range' && fromDate && toDate && new Date(toDate) < new Date(fromDate);

   const reloadData = () => setRefreshTrigger(prev => prev + 1);
   const resetToFirstPage = () => setPage(1);

   const handleQuickClassify = (doc) => {
      setDocumentToClassify({
         ...doc,
         counterparty_rut: doc?.counterparty_rut,
         counterparty_name: doc?.counterparty_name || doc?.client_name || '',
      });
      setClassifyModalOpen(true);
   };

   const handleOpenReconcile = (doc) => {
      setDocumentToReconcile(doc);
      setReconcileModalOpen(true);
   };

   const openEditModal = (row) => {
      setDocumentToEdit(row);
      setIsEditModalOpen(true);
   };

   const handleDelete = async (id) => {
      const isConfirmed = window.confirm("¿está seguro que desea eliminar este registro manual? esta acción no se puede deshacer.");
      if (!isConfirmed) return;

      try {
         await deleteManualIncome(id);
         toast.success('registro eliminado con exito');
         reloadData();
      } catch (error) {
         toast.error(error.message || "ocurrio un error al intentar eliminar el registro.");
      }
   };

   const switchToMonth = () => { setMode('month'); setFromDate(''); setToDate(''); if (!filterMonth) setFilterMonth(todayYYYYMM()); resetToFirstPage(); };
   const switchToRange = () => { setMode('range'); setFilterMonth(''); resetToFirstPage(); };

   const handleClearFilters = () => {
      setFolioQuery('');
      setSearchQuery('');
      setEntityId(activeEntityId ? String(activeEntityId) : ''); setDocType(''); setSourceFilter(''); setMode('month'); setFilterMonth(todayYYYYMM());
      setFromDate(''); setToDate(''); setCentralizationFilter('all'); setPageSize(50); resetToFirstPage();
   };

   useEffect(() => {
      if (!ready || !activeEntityId) return;
      const nextEntity = String(activeEntityId);
      if (nextEntity !== entityId) {
         setEntityId(nextEntity);
         setPage(1);
      }
   }, [activeEntityId, entityId, ready]);

   useEffect(() => {
      if (!ready || !entityId) {
         setRows([]);
         setTotal(0);
         setTotalPages(1);
         setHasPrev(false);
         setHasNext(false);
         setErr(null);
         setLoading(false);
         return;
      }
      if (rangeInvalid) { setRows([]); setTotal(0); setHasPrev(false); setHasNext(false); setErr(null); setLoading(false); return; }
      const ctrl = new AbortController();
      setLoading(true); setErr(null);
      (async () => {
         try {
            const payload = await listSiiDocuments(buildListParams({ signal: ctrl.signal }));
            const items = payload.rows;
            const mapped = items.map((it) => {
               const exento = Number(it.exempt_amount ?? it.amount_exempt ?? 0);
               const afecto = Number(it.net_amount ?? it.amount_net ?? 0);
               const iva = Number(it.vat_amount ?? it.amount_vat ?? 0);
               const total = Number(it.total_amount ?? (exento + afecto + iva));
               return {
                  id: it.id,
                  entity_id: it.entity_id,
                  date: it.issue_date,
                  folio: it.folio,
                  doc_type: getSiiDocumentTypeLabel(it.doc_type_code),
                  doc_type_code: it.doc_type_code,
                  client_name: it.counterparty_name || it.counterparty_rut || '',
                  counterparty_rut: it.counterparty_rut,
                  counterparty_name: it.counterparty_name,
                  exento, afecto, iva, total,
                  credit_notes_applied: Number(it.credit_notes_applied || 0),
                  source: it.source,
                  is_reconciled: it.is_reconciled,
                  reconciliation_status: it.reconciliation_status,
                  remaining_amount: it.remaining_amount,
                  accounting_account_id: it.accounting_account_id,
                  is_exception: Boolean(it.is_exception),
                  is_classified: it.is_classified,
                  classification_status: it.classification_status,
                  accounting_account: it.accounting_account,
                  is_centralized: it.is_centralized,
                  centralization_status: it.centralization_status
               };
            });

            // seteamos directamente (la db ya nos entrego solo los egresos)
            setRows(mapped);
            setTotal(Number(payload.total ?? mapped.length));
            setTotalPages(Number(payload.totalPages ?? Math.max(1, Math.ceil((payload.total ?? mapped.length) / pageSize))));
            setHasPrev(page > 1);
            setHasNext(page < Number(payload.totalPages ?? Math.max(1, Math.ceil((payload.total ?? mapped.length) / pageSize))));
         } catch (e) {
            if (e.name !== 'AbortError') setErr(e.message || 'error');
         } finally {
            setLoading(false);
         }
      })();
      return () => ctrl.abort();
   }, [buildListParams, page, pageSize, rangeInvalid, refreshTrigger, ready, entityId]);

   useEffect(() => {
      const p = new URLSearchParams();
      if (docType) p.set('type', docType);
      if (sourceFilter) p.set('source', sourceFilter);
      if (entityId) { p.set('entityId', String(entityId)); p.set('entity_id', String(entityId)); }
      p.set('mode', mode); p.set('sort', sort); p.set('order', order);
      if (centralizationFilter && centralizationFilter !== 'all') p.set('centralization', centralizationFilter);
      if (folioQuery) p.set('folio', folioQuery);
      if (searchQuery) p.set('client', searchQuery);
      if (mode === 'month') p.set('month', effectiveMonth);
      else { if (fromDate) p.set('from', fromDate); if (toDate) p.set('to', toDate); }
      p.set('page', String(page)); p.set('limit', String(pageSize));
      setSp(p, { replace: true });
   }, [docType, folioQuery, searchQuery, sourceFilter, entityId, mode, sort, order, effectiveMonth, fromDate, toDate, page, pageSize, centralizationFilter, setSp]);

   const exportCSV = async () => {
      setExportingCsv(true);
      try {
         const DELIM = ';';
         const csvEscape = (v) => {
            const s = String(v ?? '');
            return (s.includes(DELIM) || s.includes('"') || s.includes('\n')) ? `"${s.replace(/"/g, '""')}"` : s;
         };
         const header = ['Fecha', 'Folio', 'Tipo', 'RUT', 'Proveedor', 'Exento_CLP', 'Afecto_CLP', 'IVA_CLP', 'Total_CLP', 'Origen'];
         const perPage = 200;
         const allRows = [];
         let currentPage = 1, totalPagesLocal = 1;

         do {
            const payload = await listSiiDocuments(buildListParams({ pageOverride: currentPage, limitOverride: perPage }));
            const items = payload.rows;

            for (const it of items) {
               const exento = Number(it.exempt_amount ?? it.amount_exempt ?? 0);
               const afecto = Number(it.net_amount ?? it.amount_net ?? 0);
               const iva = Number(it.vat_amount ?? it.amount_vat ?? 0);
               const total = Number(it.total_amount ?? (exento + afecto + iva));
               const typeName = getSiiDocumentTypeLabel(it.doc_type_code);
               allRows.push([it.issue_date || '', it.folio || '', typeName, it.counterparty_rut || '', it.counterparty_name || '', exento, afecto, iva, total, it.source || 'SII']);
            }
            totalPagesLocal = Number(payload.totalPages ?? 1);
            currentPage += 1;
         } while (currentPage <= totalPagesLocal);

         if (!allRows.length) return;
         const rowsCsv = [header, ...allRows].map(row => row.map(csvEscape).join(DELIM)).join('\r\n');
         const content = `\uFEFFsep=${DELIM}\r\n${rowsCsv}`;
         const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
         const url = URL.createObjectURL(blob);
         const a = document.createElement('a'); a.href = url;
         a.download = `compras_sii.csv`;
         a.click();
         URL.revokeObjectURL(url);
      } catch (e) {
         alert(e.message || 'error export');
      } finally {
         setExportingCsv(false);
      }
   };

   const start = total ? (page - 1) * pageSize + 1 : 0;
   const end = total ? Math.min(total, page * pageSize) : 0;
   const showingLabel = total ? `Mostrando ${intFmt.format(start)}–${intFmt.format(end)} de ${intFmt.format(total)}` : 'Sin resultados';

   if (!ready) {
      return <EntityRequiredNotice />;
   }

   return (
      <div className="space-y-6 text-[#0A1A3F] font-sans">
         {/* modal de creacion de compras */}
         <Modal isOpen={isManualModalOpen} onClose={() => setIsManualModalOpen(false)} title="Registrar Compra Manual" maxWidth="max-w-3xl">
            {/* destruimos el componente al cerrar para evitar datos fantasma */}
            {isManualModalOpen && (
               <ManualExpenseForm
                  entityId={entityId || activeEntityId}
                  onSuccess={() => { setIsManualModalOpen(false); reloadData(); }}
                  onCancel={() => setIsManualModalOpen(false)}
               />
            )}
         </Modal>

         <QuickClassifyModal
            isOpen={classifyModalOpen}
            onClose={() => setClassifyModalOpen(false)}
            document={documentToClassify}
            entityId={entityId}
            onSuccess={reloadData}
         />

         <DocumentReconcileModal
            isOpen={reconcileModalOpen}
            onClose={() => setReconcileModalOpen(false)}
            document={documentToReconcile}
            entityId={entityId || activeEntityId}
            onSuccess={reloadData}
         />

         {/* modal de edicion de compras */}
         <Modal isOpen={isEditModalOpen} onClose={() => setIsEditModalOpen(false)} title="Editar Compra" maxWidth="max-w-3xl">
            {isEditModalOpen && documentToEdit && (
               <EditExpenseForm
                  document={documentToEdit}
                  onSuccess={() => { setIsEditModalOpen(false); reloadData(); }}
                  onCancel={() => setIsEditModalOpen(false)}
               />
            )}
         </Modal>

         {/* 1. BREADCRUMBS & TITULAR */}
         <div className="flex flex-col gap-4">
            <div className="flex items-center gap-1.5 text-xs text-[#8E9BB5] font-medium">
               <span>Egresos</span>
               <span>&gt;</span>
               <span className="text-[#0A1A3F]">Compras</span>
            </div>

            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
               <div>
                  <h1 className="text-3xl font-black font-nunito text-[#0A1A3F] tracking-tight">
                     Compras (facturas y gastos)
                  </h1>
                  <p className="text-xs text-[#55607A] font-normal mt-1">
                     Tus facturas de compra electrónicas desde el SII, además de los egresos que registras a mano.
                  </p>
               </div>

               <div className="flex flex-wrap items-center gap-2.5">
                  <SiiSyncButton
                     type="invoices"
                     onSyncSuccess={reloadData}
                     className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-4 py-2 transition-colors flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer"
                     label={
                        <>
                           <SincronizarIcon className="w-3.5 h-3.5 text-[#0A1A3F]" />
                           <span>Sincronizar compras</span>
                        </>
                     }
                  />
                  <button
                     type="button"
                     onClick={() => setIsManualModalOpen(true)}
                     className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-5 py-2 transition-colors flex items-center gap-1.5 shadow-sm whitespace-nowrap cursor-pointer"
                     title="Añadir una nueva compra manual"
                  >
                     <MasIcon className="w-3.5 h-3.5 stroke-white" />
                     <span>Añadir compra</span>
                  </button>
               </div>
            </div>
         </div>

         {/* 2. TARJETA DE FILTROS DE BÚSQUEDA */}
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
                  <ViewModeToggle mode={mode} onChange={(k) => k === 'month' ? switchToMonth() : switchToRange()} />
               </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-12 gap-3 items-end">
               <div className="space-y-1 lg:col-span-1">
                  <label htmlFor="entityId" className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">ID Ent.</label>
                  <input id="entityId" disabled className="w-full h-10 px-3 text-xs font-bold rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F]" type="text" placeholder="Entidad" value={entityId} />
               </div>

               <div className="space-y-1 lg:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Folio</label>
                  <input
                     type="text"
                     className={ctrl}
                     placeholder="Ej: 1605"
                     value={folioQuery}
                     onChange={(e) => { setFolioQuery(e.target.value); resetToFirstPage(); }}
                     disabled={loading}
                  />
               </div>

               <div className="space-y-1 lg:col-span-3">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Proveedor</label>
                  <input
                     type="text"
                     className={ctrl}
                     placeholder="RUT o Razón Social..."
                     value={searchQuery}
                     onChange={(e) => { setSearchQuery(e.target.value); resetToFirstPage(); }}
                     disabled={loading}
                  />
               </div>

               <div className="space-y-1 lg:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Tipo</label>
                  <select disabled={loading} className={selectCtrl} value={docType} onChange={(e) => { setDocType(e.target.value); resetToFirstPage(); }}>
                     <option value="">Todos los tipos</option>
                     {SII_DOCUMENT_FILTERS.expense.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                     ))}
                  </select>
               </div>

               <div className="space-y-1 lg:col-span-1">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Origen</label>
                  <select disabled={loading} className={selectCtrl} value={sourceFilter} onChange={(e) => { setSourceFilter(e.target.value); resetToFirstPage(); }}>
                     <option value="">Todos</option>
                     <option value="SII">SII</option>
                     <option value="MANUAL">Manual</option>
                  </select>
               </div>

               <div className="lg:col-span-2">
                  {mode === 'month' ? (
                     <MonthField value={filterMonth} contextValue={period ? periodToYYYYMM(period) : todayYYYYMM()} onChange={(v) => { setFilterMonth(v); resetToFirstPage(); }} disabled={loading} />
                  ) : (
                     <DateRangeField from={fromDate} to={toDate} onFrom={(v) => { setFromDate(v); resetToFirstPage(); }} onTo={(v) => { setToDate(v); resetToFirstPage(); }} disabled={loading} />
                  )}
               </div>

               <div className="space-y-1 lg:col-span-1">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Por pág.</label>
                  <select disabled={loading} className={selectCtrl} value={pageSize} onChange={(e) => { setPageSize(Math.min(200, Number(e.target.value) || 50)); resetToFirstPage(); }}>
                     <option value={20}>20 filas</option>
                     <option value={50}>50 filas</option>
                     <option value={100}>100 filas</option>
                     <option value={200}>200 filas</option>
                  </select>
               </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[#EFF3FF]">
               <span className="text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Centralización</span>
               <div className="inline-flex p-0.5 bg-[#EEF3FF] rounded-full items-center gap-0.5">
                  {[
                     { key: 'all', label: 'Todos' },
                     { key: 'unreconciled', label: 'Sin conciliar' },
                     { key: 'unclassified', label: 'Sin clasificar' },
                     { key: 'pending', label: 'Pendientes' },
                  ].map((f) => (
                     <button
                        key={f.key}
                        type="button"
                        onClick={() => { setCentralizationFilter(f.key); resetToFirstPage(); }}
                        className={`px-3 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
                           centralizationFilter === f.key
                              ? 'bg-white text-[#0A1A3F] shadow-xs'
                              : 'text-[#55607A] hover:text-[#0A1A3F]'
                        }`}
                     >
                        {f.label}
                     </button>
                  ))}
               </div>
            </div>
         </div>

         <ResumenPagina items={rows} />

         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
               <div>
                  <h2 className="text-base font-bold font-nunito text-[#0A1A3F]">Documentos</h2>
                  <p className="text-xs text-[#55607A] mt-0.5">
                     {intFmt.format(total || rows.length)} documentos encontrados
                  </p>
               </div>
               <button
                  type="button"
                  onClick={exportCSV}
                  disabled={exportingCsv || !total}
                  className="text-xs font-semibold text-[#55607A] hover:text-[#1F6BFF] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
               >
                  <ExcelIcon className="w-4 h-4 text-[#0A1A3F]" />
                  <span>{exportingCsv ? 'Exportando...' : 'Exportar Excel'}</span>
               </button>
            </div>

            {loading && <div className="py-12 text-center text-[#1F6BFF] font-semibold text-xs animate-pulse">Cargando documentos...</div>}
            {err && <div className="py-8 text-center text-rose-600 font-semibold text-xs">Error al cargar documentos: {err}</div>}

            {!loading && !err && (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-left">
                     <thead>
                        <tr className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                           <th className="py-3 px-3">
                              <button type="button" className="flex items-center gap-1 hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => { setOrder(s => (sort === 'issue_date' ? (s === 'asc' ? 'desc' : 'asc') : 'asc')); setSort('issue_date'); setPage(1); }}>
                                 <span>Fecha</span>
                                 <span className="text-[10px]">{sort === 'issue_date' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3">
                              <button type="button" className="flex items-center gap-1 hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => { setOrder(s => (sort === 'folio' ? (s === 'asc' ? 'desc' : 'asc') : 'asc')); setSort('folio'); setPage(1); }}>
                                 <span>Folio</span>
                                 <span className="text-[10px]">{sort === 'folio' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3 text-center">
                              <button type="button" className="flex items-center justify-center gap-1 w-full hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => { setOrder(s => (sort === 'doc_type_code' ? (s === 'asc' ? 'desc' : 'asc') : 'asc')); setSort('doc_type_code'); setPage(1); }}>
                                 <span>Tipo</span>
                                 <span className="text-[10px]">{sort === 'doc_type_code' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3">
                              <button type="button" className="flex items-center gap-1 hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => { setOrder(s => (sort === 'counterparty_name' ? (s === 'asc' ? 'desc' : 'asc') : 'asc')); setSort('counterparty_name'); setPage(1); }}>
                                 <span>Proveedor</span>
                                 <span className="text-[10px]">{sort === 'counterparty_name' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3 text-right">Exento</th>
                           <th className="py-3 px-3 text-right">Afecto</th>
                           <th className="py-3 px-3 text-right">IVA</th>
                           <th className="py-3 px-3 text-right">
                              <button type="button" className="flex items-center gap-1 justify-end w-full hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => { setOrder(s => (sort === 'total_amount' ? (s === 'asc' ? 'desc' : 'asc') : 'asc')); setSort('total_amount'); setPage(1); }}>
                                 <span>Total</span>
                                 <span className="text-[10px]">{sort === 'total_amount' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3 text-center">Pago</th>
                           <th className="py-3 px-3 text-center">Clasificación</th>
                           <th className="py-3 px-3 text-center">Origen</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-[#EFF3FF]">
                        {rows.length === 0 ? (
                           <tr><td colSpan={11} className="py-12 text-center text-xs text-[#8E9BB5] italic">No se encontraron documentos para los filtros aplicados.</td></tr>
                        ) : rows.map(r => (
                           <tr key={r.id} className="hover:bg-[#F8FAFF] transition-colors group">
                              <td className="py-3.5 px-3 text-xs font-medium text-[#0A1A3F] tabular-nums whitespace-nowrap">
                                 {fmtDate(r.date)}
                              </td>
                              <td className="py-3.5 px-3 text-xs font-bold text-[#0A1A3F] font-nunito whitespace-nowrap">
                                 {r.folio || '—'}
                              </td>
                              <td className="py-3.5 px-3 text-center whitespace-nowrap">
                                 <div className="flex items-center justify-center gap-1.5">
                                    <DocTypeBadge code={r.doc_type_code} name={r.doc_type} />
                                    {r.credit_notes_applied > 0 && r.doc_type_code !== 61 && (() => {
                                       const isAnnulled = r.credit_notes_applied >= r.total;
                                       return (
                                          <span
                                             className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isAnnulled ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'}`}
                                             title={`Se han descontado ${clp(r.credit_notes_applied)} en Notas de Crédito`}
                                          >
                                             {isAnnulled ? 'Anulada' : 'Corregida'}
                                          </span>
                                       );
                                    })()}
                                 </div>
                              </td>
                              <td className="py-3.5 px-3">
                                 <div className="text-xs font-bold text-[#0A1A3F] truncate max-w-[220px]" title={r.counterparty_name || r.client_name}>
                                    {r.counterparty_name || r.client_name || '—'}
                                 </div>
                                 <div className="text-[11px] text-[#8E9BB5] font-mono">{r.counterparty_rut || '—'}</div>
                              </td>
                              <td className="py-3.5 px-3 text-right text-xs text-[#55607A] tabular-nums">{clp(r.exento)}</td>
                              <td className="py-3.5 px-3 text-right text-xs text-[#55607A] tabular-nums">{clp(r.afecto)}</td>
                              <td className="py-3.5 px-3 text-right text-xs text-[#55607A] tabular-nums">{clp(r.iva)}</td>
                              <td className="py-3.5 px-3 text-right text-xs font-black text-[#0A1A3F] tabular-nums">{clp(r.total)}</td>
                              <td className="py-3.5 px-3 text-center whitespace-nowrap">
                                 {r.is_reconciled ? (
                                    <button
                                       type="button"
                                       onClick={() => handleOpenReconcile(r)}
                                       className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 hover:bg-emerald-200 transition-colors cursor-pointer"
                                       title="Ver movimientos bancarios vinculados o desconciliar"
                                    >
                                       Pagado
                                    </button>
                                 ) : (
                                    <button
                                       type="button"
                                       onClick={() => handleOpenReconcile(r)}
                                       className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700 hover:bg-amber-200 transition-colors cursor-pointer"
                                       title={r.remaining_amount ? `Pendiente: ${clp(r.remaining_amount)} • Clic para conciliar` : 'Clic para conciliar'}
                                    >
                                       Sin conciliar
                                    </button>
                                 )}
                              </td>
                              <td className="py-3.5 px-3 text-center whitespace-nowrap">
                                 {r.is_classified ? (
                                    <button
                                        type="button"
                                        onClick={() => handleQuickClassify(r)}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer shadow-none active:scale-95 text-left ${
                                          r.is_exception
                                             ? 'bg-purple-100 text-purple-700 hover:bg-purple-200'
                                             : 'bg-[#EEF3FF] text-[#1F6BFF] hover:bg-[#DCE7FF]'
                                       }`}
                                        title={
                                           r.is_exception
                                              ? 'Excepción asignada a esta factura (clic para ver o cambiar)'
                                              : 'Regla general de proveedor (clic para ver o cambiar)'
                                        }
                                     >
                                        <span className="font-mono">{r.accounting_account?.code || 'Clasificado'}</span>
                                        {r.accounting_account?.name && (
                                           <span className={`text-[11px] font-normal truncate max-w-[130px] ${
                                              r.is_exception ? 'text-purple-700/85' : 'text-text-soft'
                                           }`}>
                                              {r.accounting_account.name}
                                           </span>
                                        )}
                                     </button>
                                 ) : (
                                    <button
                                       type="button"
                                       onClick={() => handleQuickClassify(r)}
                                       className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700 hover:bg-amber-200 transition-colors cursor-pointer"
                                       title="Clic para clasificar con cuenta contable"
                                    >
                                       <span>Sin clasificar</span>
                                    </button>
                                 )}
                              </td>
                              <td className="py-3.5 px-3 text-center whitespace-nowrap">
                                 <div className="inline-flex items-center gap-1 justify-center">
                                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                       r.source === 'MANUAL' ? 'bg-purple-100 text-purple-700' : 'bg-[#EEF3FF] text-[#1F6BFF]'
                                    }`}>
                                       {r.source || 'SII'}
                                    </span>
                                    {r.source === 'MANUAL' && (
                                       <div className="flex items-center gap-0.5">
                                          <button
                                             type="button"
                                             onClick={() => openEditModal(r)}
                                             className="p-1 rounded-full text-[#55607A] hover:text-[#1F6BFF] hover:bg-[#EEF3FF] transition cursor-pointer"
                                             title="Editar compra manual"
                                          >
                                             <PencilSquareIcon className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                             type="button"
                                             onClick={() => handleDelete(r.id)}
                                             className="p-1 rounded-full text-rose-500 hover:bg-rose-50 transition cursor-pointer"
                                             title="Eliminar compra manual"
                                          >
                                             <TrashIcon className="w-3.5 h-3.5" />
                                          </button>
                                       </div>
                                    )}
                                 </div>
                              </td>
                           </tr>
                        ))}
                     </tbody>
                     <tfoot className="bg-[#F8FAFF] border-t border-[#E2EAFD] text-[#0A1A3F] text-xs font-bold">
                        <tr>
                           <td colSpan={4} className="py-3 px-3 uppercase tracking-wider text-[10px] text-[#55607A] text-right">Totales de esta página:</td>
                           <td className="py-3 px-3 text-right tabular-nums">{clp(pageTotals.exento)}</td>
                           <td className="py-3 px-3 text-right tabular-nums">{clp(pageTotals.afecto)}</td>
                           <td className="py-3 px-3 text-right tabular-nums">{clp(pageTotals.iva)}</td>
                           <td className="py-3 px-3 text-right text-[#1F6BFF] tabular-nums">{clp(pageTotals.total)}</td>
                           <td colSpan={3}></td>
                        </tr>
                     </tfoot>
                  </table>
               </div>
            )}

            {!loading && !err && total > 0 && (
               <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-xs pt-3 border-t border-[#EFF3FF]">
                  <div className="text-[#55607A] font-medium">
                     {showingLabel} • Página <span className="text-[#0A1A3F] font-bold">{intFmt.format(page)}</span> de {intFmt.format(totalPages)}
                  </div>
                  <div className="flex items-center gap-1.5">
                     <button className="px-4 py-1.5 rounded-full border border-[#E2EAFD] bg-white text-[#0A1A3F] font-bold hover:bg-[#EEF3FF] transition disabled:opacity-40 disabled:pointer-events-none cursor-pointer" onClick={() => setPage(p => p - 1)} disabled={!hasPrev}>Anterior</button>
                     <button className="px-4 py-1.5 rounded-full bg-[#1F6BFF] text-white font-bold hover:bg-[#1657D7] transition disabled:opacity-40 disabled:pointer-events-none cursor-pointer" onClick={() => setPage(p => p + 1)} disabled={!hasNext}>Siguiente</button>
                  </div>
               </div>
            )}
         </div>
      </div>
   );
}
