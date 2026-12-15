// src/pages/income/SalesHonorariumReceipts.jsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePeriod } from '../../context/PeriodContext';
import { useEntityRequired } from '../../hooks/useEntityRequired';
import { useSearchParams } from 'react-router-dom';
import EntityRequiredNotice from 'components/EntityRequiredNotice';
import SiiSyncButton from 'components/SiiSyncButton';
import DateInput from 'components/DateInput';
import { listSiiDocuments } from '../../services/siiDocumentsApi';
import DocumentReconcileModal from '../../components/bank/DocumentReconcileModal';
import QuickClassifyModal from '../../components/accounting/QuickClassifyModal';
import { getSiiDocumentTypeLabel } from '../../utils/siiConstants';
import {
   FiltroIcon,
   SincronizarIcon,
   DocumentoIcon,
   ReciboIcon,
   GraficoIcon,
   CheckIcon,
   ExcelIcon,
} from '../../components/icons/SidebarIcons';

const DOC_TYPES = {
   received: '1002',
};

const TABS = [
   { key: 'received', label: 'Recibidas', operationType: 'EXPENSE', type: DOC_TYPES.received },
];

const ctrl = 'w-full h-10 px-3 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] placeholder-[#8E9BB5] focus:outline-none focus:border-[#1F6BFF] transition';
const selectCtrl = `${ctrl} cursor-pointer`;

const currencyFmt = new Intl.NumberFormat('es-CL', {
   style: 'currency',
   currency: 'CLP',
   maximumFractionDigits: 0,
});
const intFmt = new Intl.NumberFormat('es-CL');
const clp = (value) => currencyFmt.format(Number(value || 0));

function periodToYYYYMM({ month, year }) {
   return `${year}-${String(month).padStart(2, '0')}`;
}

function todayYYYYMM() {
   const d = new Date();
   return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function useDebounced(value, delay = 300) {
   const [debounced, setDebounced] = useState(value);
   useEffect(() => {
      const handler = setTimeout(() => setDebounced(value), delay);
      return () => clearTimeout(handler);
   }, [value, delay]);
   return debounced;
}

function ViewModeToggle({ mode, onChange }) {
   const button = (key, label) => (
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
         {button('month', 'Por mes')}
         {button('range', 'Por rango')}
      </div>
   );
}

function SummaryCard({ label, value, Icon, highlight = false }) {
   if (highlight) {
      return (
         <div className="bg-[#1F6BFF] text-white rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
            <div className="h-10 w-10 rounded-full bg-white/20 flex items-center justify-center text-white shrink-0">
               <Icon className="w-5 h-5 stroke-white" />
            </div>
            <div>
               <div className="text-xs text-white/80 font-medium">{label}</div>
               <div className="text-xl font-black font-nunito text-white tabular-nums mt-0.5">{value}</div>
            </div>
         </div>
      );
   }

   return (
      <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
         <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] flex items-center justify-center shrink-0">
            <Icon className="w-5 h-5 text-[#0A1A3F]" />
         </div>
         <div>
            <div className="text-xs text-[#55607A] font-medium">{label}</div>
            <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{value}</div>
         </div>
      </div>
   );
}

function MonthField({ value, onChange, disabled }) {
   return (
      <div className="space-y-1 w-full">
         <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Mes de operación</label>
         <input disabled={disabled} type="month" className={ctrl} value={value || ''} onChange={(e) => onChange(e.target.value)} />
      </div>
   );
}

function DateRangeField({ from, to, onFrom, onTo, disabled }) {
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

function normalizeDocument(row) {
   const total = Number(row.total_amount || 0);
   const gross = Number(row.amount_net ?? row.net_amount ?? row.total_amount ?? 0);
   const withheld = Number(row.amount_tax_no_credit ?? row.tax_withheld ?? 0);

   return {
      id: row.id,
      entity_id: row.entity_id,
      issue_date: row.issue_date,
      folio: row.folio,
      doc_type_code: row.doc_type_code,
      doc_type: getSiiDocumentTypeLabel(row.doc_type_code),
      counterparty_rut: row.counterparty_rut,
      counterparty_name: row.counterparty_name,
      gross_amount: gross,
      tax_withheld: withheld,
      total_amount: total,
      source: row.source,
      is_reconciled: row.is_reconciled,
      reconciliation_status: row.reconciliation_status,
      remaining_amount: row.remaining_amount,
      is_classified: row.is_classified,
      is_exception: row.is_exception,
      accounting_account_id: row.accounting_account_id,
      classification_status: row.classification_status,
      accounting_account: row.accounting_account,
      is_centralized: row.is_centralized,
      centralization_status: row.centralization_status,
   };
}

export default function SalesHonorariumReceipts() {
   const { period } = usePeriod();
   const { entityId: activeEntityId, ready } = useEntityRequired();
   const [sp, setSp] = useSearchParams();

   const [activeTab, setActiveTab] = useState('received');
   const [mode, setMode] = useState(() => (sp.get('mode') === 'range' ? 'range' : 'month'));
   const [filterMonth, setFilterMonth] = useState(() => sp.get('month') || todayYYYYMM());
   const [fromDate, setFromDate] = useState(() => sp.get('from') || '');
   const [toDate, setToDate] = useState(() => sp.get('to') || '');
   const [sourceFilter, setSourceFilter] = useState(() => sp.get('source') || '');
   const [searchQuery, setSearchQuery] = useState(() => sp.get('q') || '');
   const debSearchQuery = useDebounced(searchQuery, 300);
   const [centralizationFilter, setCentralizationFilter] = useState(() => sp.get('centralization') || 'all');

   const [page, setPage] = useState(() => Math.max(1, Number(sp.get('page')) || 1));
   const [pageSize, setPageSize] = useState(() => {
      const size = Number(sp.get('limit'));
      return [20, 50, 100, 200].includes(size) ? size : 50;
   });

   const [sort, setSort] = useState(() => sp.get('sort') || 'issue_date');
   const [order, setOrder] = useState(() => sp.get('order') === 'asc' ? 'asc' : 'desc');

   const [rows, setRows] = useState([]);
   const [total, setTotal] = useState(0);
   const [totalPages, setTotalPages] = useState(1);
   const [loading, setLoading] = useState(false);
   const [error, setError] = useState('');
   const [refreshKey, setRefreshKey] = useState(0);
   const [exportingCsv, setExportingCsv] = useState(false);
   const [reconcileModalOpen, setReconcileModalOpen] = useState(false);
   const [documentToReconcile, setDocumentToReconcile] = useState(null);
   const [classifyModalOpen, setClassifyModalOpen] = useState(false);
   const [documentToClassify, setDocumentToClassify] = useState(null);

   const handleOpenReconcile = (doc) => {
      setDocumentToReconcile(doc);
      setReconcileModalOpen(true);
   };

   const handleQuickClassify = (doc) => {
      setDocumentToClassify(doc);
      setClassifyModalOpen(true);
   };

   const reloadData = () => setRefreshKey((k) => k + 1);

   const dateFmt = useMemo(() => new Intl.DateTimeFormat('es-CL'), []);
   const fmtDate = (s) => (s ? dateFmt.format(new Date(s)) : '');

   const activeConfig = useMemo(() => (
      TABS.find((tab) => tab.key === activeTab) || TABS[0]
   ), [activeTab]);

   const effectiveMonth = useMemo(() => (
      filterMonth || (period ? periodToYYYYMM(period) : todayYYYYMM())
   ), [filterMonth, period]);

   const rangeInvalid = mode === 'range' && fromDate && toDate && new Date(toDate) < new Date(fromDate);

   const loadDocuments = useCallback(async ({ pageOverride, limitOverride, signal } = {}) => {
      if (!ready || !activeEntityId || rangeInvalid) {
         return { rows: [], total: 0, totalPages: 1 };
      }

      let reconciliationStatus = undefined;
      let classificationStatus = undefined;
      let centralizationStatus = undefined;

      if (centralizationFilter === 'unreconciled') reconciliationStatus = 'unreconciled';
      else if (centralizationFilter === 'unclassified') classificationStatus = 'unclassified';
      else if (centralizationFilter === 'pending') centralizationStatus = 'pending';
      else if (centralizationFilter === 'centralized') centralizationStatus = 'centralized';

      const response = await listSiiDocuments({
         entityId: activeEntityId,
         operationType: activeConfig.operationType,
         type: activeConfig.type,
         q: debSearchQuery?.trim() || undefined,
         source: sourceFilter || undefined,
         month: mode === 'month' ? effectiveMonth : undefined,
         from: mode === 'range' ? fromDate : undefined,
         to: mode === 'range' ? toDate : undefined,
         reconciliationStatus,
         classificationStatus,
         centralizationStatus,
         page: pageOverride || page,
         limit: limitOverride || pageSize,
         sort,
         order,
         signal,
      });

      return {
         rows: response.rows.map(normalizeDocument),
         total: response.total,
         totalPages: response.totalPages,
      };
   }, [activeConfig, activeEntityId, centralizationFilter, debSearchQuery, effectiveMonth, fromDate, mode, order, page, pageSize, rangeInvalid, ready, sort, sourceFilter, toDate]);

   useEffect(() => {
      if (!ready || !activeEntityId) {
         setRows([]);
         setTotal(0);
         setTotalPages(1);
         setLoading(false);
         setError('');
         return undefined;
      }

      if (rangeInvalid) {
         setRows([]);
         setTotal(0);
         setTotalPages(1);
         setLoading(false);
         setError('');
         return undefined;
      }

      const controller = new AbortController();
      setLoading(true);
      setError('');

      loadDocuments({ signal: controller.signal })
         .then((result) => {
            setRows(result.rows);
            setTotal(result.total);
            setTotalPages(Math.max(1, result.totalPages || 1));
         })
         .catch((err) => {
            if (err.name !== 'AbortError') setError(err.message || 'No se pudieron cargar las boletas de honorarios');
         })
         .finally(() => setLoading(false));

      return () => controller.abort();
   }, [activeEntityId, loadDocuments, rangeInvalid, ready, refreshKey]);

   useEffect(() => {
      const params = new URLSearchParams();
      params.set('tab', activeTab);
      params.set('mode', mode);
      params.set('sort', sort);
      params.set('order', order);
      params.set('page', String(page));
      params.set('limit', String(pageSize));
      if (activeEntityId) params.set('entity_id', String(activeEntityId));
      if (sourceFilter) params.set('source', sourceFilter);
      if (searchQuery) params.set('q', searchQuery);
      if (centralizationFilter && centralizationFilter !== 'all') params.set('centralization', centralizationFilter);
      if (mode === 'month') params.set('month', effectiveMonth);
      if (mode === 'range') {
         if (fromDate) params.set('from', fromDate);
         if (toDate) params.set('to', toDate);
      }
      setSp(params, { replace: true });
   }, [activeEntityId, activeTab, centralizationFilter, effectiveMonth, fromDate, mode, order, page, pageSize, searchQuery, setSp, sort, sourceFilter, toDate]);

   const resetToFirstPage = () => setPage(1);

   const switchTab = (key) => {
      setActiveTab(key);
      resetToFirstPage();
   };

   const switchMode = (nextMode) => {
      setMode(nextMode);
      if (nextMode === 'month') {
         setFromDate('');
         setToDate('');
         if (!filterMonth) setFilterMonth(todayYYYYMM());
      } else {
         setFilterMonth('');
      }
      resetToFirstPage();
   };

   const clearFilters = () => {
      setMode('month');
      setFilterMonth(todayYYYYMM());
      setFromDate('');
      setToDate('');
      setSourceFilter('');
      setSearchQuery('');
      setCentralizationFilter('all');
      setPageSize(50);
      resetToFirstPage();
   };

   const orderArrow = (o) => (o === 'asc' ? '↑' : '↓');
   const toggleSort = (field) => {
      setOrder((current) => (sort === field ? (current === 'asc' ? 'desc' : 'asc') : 'asc'));
      setSort(field);
      resetToFirstPage();
   };

   const summary = useMemo(() => rows.reduce((acc, row) => ({
      docs: acc.docs + 1,
      gross: acc.gross + Number(row.gross_amount || 0),
      withheld: acc.withheld + Number(row.tax_withheld || 0),
      total: acc.total + Number(row.total_amount || 0),
   }), { docs: 0, gross: 0, withheld: 0, total: 0 }), [rows]);

   const exportCSV = async () => {
      setExportingCsv(true);
      try {
         const pageLimit = 200;
         let currentPage = 1;
         let maxPage = 1;
         const allRows = [];

         do {
            const result = await loadDocuments({ pageOverride: currentPage, limitOverride: pageLimit });
            allRows.push(...result.rows);
            maxPage = Math.max(1, result.totalPages || 1);
            currentPage += 1;
         } while (currentPage <= maxPage);

         if (!allRows.length) return;

         const delimiter = ';';
         const csvEscape = (value) => {
            const text = String(value ?? '');
            return (text.includes(delimiter) || text.includes('"') || text.includes('\n'))
               ? `"${text.replace(/"/g, '""')}"`
               : text;
         };
         const header = ['Fecha', 'Folio', 'Tipo', 'RUT', 'Razon_Social', 'Bruto_CLP', 'Retencion_CLP', 'Liquido_CLP', 'Estado_Pago', 'Clasificacion', 'Origen'];
         const body = allRows.map((row) => [
            row.issue_date || '',
            row.folio || '',
            row.doc_type || '',
            row.counterparty_rut || '',
            row.counterparty_name || '',
            row.gross_amount,
            row.tax_withheld,
            row.total_amount,
            row.is_reconciled ? 'Pagado' : 'Sin conciliar',
            row.accounting_account?.name || (row.is_classified ? 'Clasificado' : 'Sin clasificar'),
            row.source || 'SII',
         ]);

         const csv = [header, ...body].map((line) => line.map(csvEscape).join(delimiter)).join('\r\n');
         const blob = new Blob([`\uFEFFsep=${delimiter}\r\n${csv}`], { type: 'text/csv;charset=utf-8;' });
         const url = URL.createObjectURL(blob);
         const link = document.createElement('a');
         link.href = url;
         link.download = `boletas_honorarios_${activeTab}.csv`;
         link.click();
         URL.revokeObjectURL(url);
      } catch (err) {
         setError(err.message || 'No se pudo exportar CSV');
      } finally {
         setExportingCsv(false);
      }
   };

   if (!ready) {
      return <EntityRequiredNotice />;
   }

   const start = total ? (page - 1) * pageSize + 1 : 0;
   const end = total ? Math.min(total, page * pageSize) : 0;
   const hasPrev = page > 1;
   const hasNext = page < totalPages;

   return (
      <div className="space-y-6 text-[#0A1A3F] font-sans">
         <DocumentReconcileModal
            isOpen={reconcileModalOpen}
            onClose={() => setReconcileModalOpen(false)}
            document={documentToReconcile}
            entityId={activeEntityId}
            onSuccess={reloadData}
         />

         <QuickClassifyModal
            isOpen={classifyModalOpen}
            onClose={() => setClassifyModalOpen(false)}
            document={documentToClassify}
            entityId={activeEntityId}
            onSuccess={reloadData}
         />

         {/* 1. BREADCRUMBS & TITULAR */}
         <div className="flex flex-col gap-4">
            <div className="flex items-center gap-1.5 text-xs text-[#8E9BB5] font-medium">
               <span>Egresos</span>
               <span>&gt;</span>
               <span className="text-[#0A1A3F]">Boletas de honorarios</span>
            </div>

            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
               <div>
                  <h1 className="text-3xl font-black font-nunito text-[#0A1A3F] tracking-tight">
                     Boletas de honorarios
                  </h1>
                  <p className="text-xs text-[#55607A] font-normal mt-1">
                     Consulta y gestiona boletas de honorarios recibidas desde el SII.
                  </p>
               </div>

               <div className="flex flex-wrap items-center gap-2.5">
                  <button
                     type="button"
                     onClick={() => setRefreshKey((value) => value + 1)}
                     disabled={loading}
                     className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-4 py-2 transition-colors flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                     <SincronizarIcon className={`w-3.5 h-3.5 text-[#0A1A3F] ${loading ? 'animate-spin' : ''}`} />
                     <span>Actualizar</span>
                  </button>
                  <SiiSyncButton
                     type="honorarios"
                     directions="received"
                     onSyncSuccess={() => setRefreshKey((value) => value + 1)}
                     className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-5 py-2 transition-colors flex items-center gap-1.5 shadow-sm whitespace-nowrap cursor-pointer"
                     label={
                        <>
                           <SincronizarIcon className="w-3.5 h-3.5 stroke-white" />
                           <span>Sincronizar recibidas</span>
                        </>
                     }
                  />
               </div>
            </div>
         </div>

         {/* 2. TARJETA DE FILTROS DE BÚSQUEDA */}
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
               <div className="flex items-center gap-2 text-sm font-bold font-nunito text-[#0A1A3F]">
                  <FiltroIcon className="w-4 h-4 text-[#0A1A3F]" />
                  <span>Filtros de búsqueda</span>
               </div>

               <div className="flex items-center gap-4">
                  <button
                     type="button"
                     onClick={clearFilters}
                     disabled={loading}
                     className="text-xs font-semibold text-[#55607A] hover:text-[#1F6BFF] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                     <SincronizarIcon className="w-3.5 h-3.5" />
                     <span>Limpiar filtros</span>
                  </button>
                  <ViewModeToggle mode={mode} onChange={switchMode} />
               </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-12 gap-3 items-end">
               <div className="space-y-1 lg:col-span-1">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">ID Ent.</label>
                  <input disabled className="w-full h-10 px-3 text-xs font-bold rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F]" type="text" value={activeEntityId || ''} placeholder="Entidad" />
               </div>

               <div className="space-y-1 lg:col-span-3">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Buscar</label>
                  <input
                     type="text"
                     className={ctrl}
                     placeholder="Folio, RUT o Razón Social..."
                     value={searchQuery}
                     onChange={(e) => { setSearchQuery(e.target.value); resetToFirstPage(); }}
                     disabled={loading}
                  />
               </div>

               <div className="space-y-1 lg:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Origen</label>
                  <select disabled={loading} className={selectCtrl} value={sourceFilter} onChange={(e) => { setSourceFilter(e.target.value); resetToFirstPage(); }}>
                     <option value="">Todos</option>
                     <option value="SII">SII</option>
                     <option value="MANUAL">Manual</option>
                  </select>
               </div>

               <div className="lg:col-span-4">
                  {mode === 'month' ? (
                     <MonthField value={effectiveMonth} onChange={(value) => { setFilterMonth(value); resetToFirstPage(); }} disabled={loading} />
                  ) : (
                     <DateRangeField
                        from={fromDate}
                        to={toDate}
                        onFrom={(value) => { setFromDate(value); resetToFirstPage(); }}
                        onTo={(value) => { setToDate(value); resetToFirstPage(); }}
                        disabled={loading}
                     />
                  )}
               </div>

               <div className="space-y-1 lg:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Por página</label>
                  <select disabled={loading} className={selectCtrl} value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value) || 50); resetToFirstPage(); }}>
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

         {/* 3. RESUMEN DE PÁGINA (4 TARJETAS KPI) */}
         <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <SummaryCard label="Documentos" value={intFmt.format(summary.docs)} Icon={DocumentoIcon} />
            <SummaryCard label="Bruto página" value={clp(summary.gross)} Icon={ReciboIcon} />
            <SummaryCard label="Retención" value={clp(summary.withheld)} Icon={GraficoIcon} />
            <SummaryCard label="Líquido a pagar" value={clp(summary.total)} Icon={CheckIcon} highlight />
         </div>

         {/* 4. TABLA DE DOCUMENTOS */}
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
               <div>
                  <h2 className="text-base font-bold font-nunito text-[#0A1A3F]">Boletas de honorarios</h2>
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

            {loading && <div className="py-12 text-center text-[#1F6BFF] font-semibold text-xs animate-pulse">Cargando boletas de honorarios...</div>}
            {error && <div className="py-8 text-center text-rose-600 font-semibold text-xs">Error al cargar boletas: {error}</div>}

            {!loading && !error && (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-left">
                     <thead>
                        <tr className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                           <th className="py-3 px-3">
                              <button type="button" className="flex items-center gap-1 hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => toggleSort('issue_date')}>
                                 <span>Fecha</span>
                                 <span className="text-[10px]">{sort === 'issue_date' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3">
                              <button type="button" className="flex items-center gap-1 hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => toggleSort('folio')}>
                                 <span>Folio</span>
                                 <span className="text-[10px]">{sort === 'folio' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3 text-center">Tipo</th>
                           <th className="py-3 px-3">
                              <button type="button" className="flex items-center gap-1 hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => toggleSort('counterparty_name')}>
                                 <span>Profesional</span>
                                 <span className="text-[10px]">{sort === 'counterparty_name' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3 text-right">
                              <button type="button" className="flex items-center gap-1 justify-end w-full hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => toggleSort('amount_net')}>
                                 <span>Bruto</span>
                                 <span className="text-[10px]">{sort === 'amount_net' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3 text-right">
                              <button type="button" className="flex items-center gap-1 justify-end w-full hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => toggleSort('amount_tax_no_credit')}>
                                 <span>Retención</span>
                                 <span className="text-[10px]">{sort === 'amount_tax_no_credit' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3 text-right">
                              <button type="button" className="flex items-center gap-1 justify-end w-full hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => toggleSort('total_amount')}>
                                 <span>Líquido</span>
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
                           <tr>
                              <td colSpan={10} className="py-12 text-center text-xs text-[#8E9BB5] italic">No se encontraron boletas de honorarios para los filtros aplicados.</td>
                           </tr>
                        ) : rows.map((row) => (
                           <tr key={row.id} className="hover:bg-[#F8FAFF] transition-colors">
                              <td className="py-3.5 px-3 text-xs font-medium text-[#0A1A3F] tabular-nums whitespace-nowrap">{row.issue_date || '—'}</td>
                              <td className="py-3.5 px-3 text-xs font-bold text-[#0A1A3F] font-nunito whitespace-nowrap">{row.folio || '—'}</td>
                              <td className="py-3.5 px-3 text-center whitespace-nowrap">
                                 <div className="inline-flex items-center rounded-md overflow-hidden text-[10px] font-bold shadow-2xs">
                                    <span className="bg-[#1F6BFF] text-white px-2 py-0.5 tracking-wider font-nunito">BHE</span>
                                    <span className="bg-[#EEF3FF] text-[#0A1A3F] px-1.5 py-0.5 font-mono border-y border-r border-[#DCE6FF]">
                                       {row.doc_type_code || 1002}
                                    </span>
                                 </div>
                              </td>
                              <td className="py-3.5 px-3">
                                 <div className="text-xs font-bold text-[#0A1A3F] truncate max-w-[220px]" title={row.counterparty_name}>
                                    {row.counterparty_name || '—'}
                                 </div>
                                 <div className="text-[11px] text-[#8E9BB5] font-mono">{row.counterparty_rut || '—'}</div>
                              </td>
                              <td className="py-3.5 px-3 text-right text-xs text-[#55607A] tabular-nums">{clp(row.gross_amount)}</td>
                              <td className="py-3.5 px-3 text-right text-xs text-[#55607A] tabular-nums">{clp(row.tax_withheld)}</td>
                              <td className="py-3.5 px-3 text-right text-xs font-black text-[#0A1A3F] tabular-nums">{clp(row.total_amount)}</td>
                              <td className="py-3.5 px-3 text-center whitespace-nowrap">
                                 {row.is_reconciled ? (
                                    <button
                                       type="button"
                                       onClick={() => handleOpenReconcile(row)}
                                       className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 hover:bg-emerald-200 transition-colors cursor-pointer"
                                       title="Ver movimientos bancarios vinculados o desconciliar"
                                    >
                                       Pagado
                                    </button>
                                 ) : (
                                    <button
                                       type="button"
                                       onClick={() => handleOpenReconcile(row)}
                                       className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700 hover:bg-amber-200 transition-colors cursor-pointer"
                                       title={row.remaining_amount ? `Pendiente: ${clp(row.remaining_amount)} • Clic para conciliar` : 'Clic para conciliar'}
                                    >
                                       Sin conciliar
                                    </button>
                                 )}
                              </td>
                              <td className="py-3.5 px-3 text-center whitespace-nowrap">
                                 {row.is_classified ? (
                                    <button
                                       type="button"
                                       onClick={() => handleQuickClassify(row)}
                                       className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                                          row.is_exception
                                             ? 'bg-purple-100 text-purple-700 hover:bg-purple-200'
                                             : 'bg-[#EEF3FF] text-[#1F6BFF] hover:bg-[#DCE7FF]'
                                       }`}
                                       title={row.is_exception ? `Excepción asignada a este folio: ${row.accounting_account?.code || ''} ${row.accounting_account?.name || ''}` : (row.accounting_account?.name || 'Editar clasificación')}
                                    >
                                       <span className="font-mono">{row.accounting_account?.code || (row.is_exception ? 'Excepción' : 'Clasificado')}</span>
                                       {row.accounting_account?.name && (
                                          <span className="text-[11px] font-medium truncate max-w-[120px] opacity-85">
                                             {row.accounting_account.name}
                                          </span>
                                       )}
                                    </button>
                                 ) : (
                                    <button
                                       type="button"
                                       onClick={() => handleQuickClassify(row)}
                                       className="inline-flex items-center justify-center px-3 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700 hover:bg-amber-200 transition-colors cursor-pointer"
                                       title="Clic para clasificar con una cuenta contable"
                                    >
                                       Sin clasificar
                                    </button>
                                 )}
                              </td>
                              <td className="py-3.5 px-3 text-center whitespace-nowrap">
                                 <span className="inline-flex rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[10px] font-bold text-[#1F6BFF]">
                                    {row.source || 'SII'}
                                 </span>
                              </td>
                           </tr>
                        ))}
                     </tbody>
                  </table>
               </div>
            )}

            {!loading && !error && total > 0 && (
               <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-xs pt-3 border-t border-[#EFF3FF]">
                  <div className="text-[#55607A] font-medium">
                     Mostrando {intFmt.format(start)}–{intFmt.format(end)} de {intFmt.format(total)} • Página <span className="text-[#0A1A3F] font-bold">{intFmt.format(page)}</span> de {intFmt.format(totalPages)}
                  </div>
                  <div className="flex items-center gap-1.5">
                     <button className="px-4 py-1.5 rounded-full border border-[#E2EAFD] bg-white text-[#0A1A3F] font-bold hover:bg-[#EEF3FF] transition disabled:opacity-40 disabled:pointer-events-none cursor-pointer" onClick={() => setPage((value) => value - 1)} disabled={!hasPrev}>Anterior</button>
                     <button className="px-4 py-1.5 rounded-full bg-[#1F6BFF] text-white font-bold hover:bg-[#1657D7] transition disabled:opacity-40 disabled:pointer-events-none cursor-pointer" onClick={() => setPage((value) => value + 1)} disabled={!hasNext}>Siguiente</button>
                  </div>
               </div>
            )}
         </div>
      </div>
   );
}
