// src/pages/egress/Payables.jsx
import { useEffect, useMemo, useState, useCallback } from 'react';
import { usePeriod } from '../../context/PeriodContext';
import { useEntityRequired } from '../../hooks/useEntityRequired';
import { useSearchParams } from 'react-router-dom';
import EntityRequiredNotice from 'components/EntityRequiredNotice';
import DateInput from 'components/DateInput';
import { listSiiDocuments, exportSiiDocumentsCsv } from '../../services/siiDocumentsApi';
import {
   FiltroIcon,
   SincronizarIcon,
   DocumentoIcon,
   ReciboIcon,
   GraficoIcon,
   CheckIcon,
   ExcelIcon,
} from '../../components/icons/SidebarIcons';

const PAYABLE_DOC_TYPES = '33,34,46,1001,1002,2001,2002,null';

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

// deriva el estado de pago de una compra a partir del total y el saldo pendiente
function invoiceStatus(totalAmount, remainingAmount) {
   const total = Number(totalAmount || 0);
   const remaining = Number(remainingAmount || 0);
   if (remaining <= 0) return 'paid';
   if (remaining < total) return 'partial';
   return 'pending';
}

const STATUS_LABEL = {
   paid: { label: 'Pagada', colorClass: 'bg-emerald-100 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:ring-emerald-500/30' },
   partial: { label: 'Parcial', colorClass: 'bg-amber-100 text-amber-700 ring-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:ring-amber-500/30' },
   pending: { label: 'Pendiente', colorClass: 'bg-red-100 text-red-700 ring-red-200 dark:bg-red-500/20 dark:text-red-300 dark:ring-red-500/30' },
};

function ResumenPagina({ items }) {
   let purchased = 0, paid = 0, pending = 0, pendingCount = 0;

   for (const r of items ?? []) {
      const total = Number(r.total_amount || 0);
      const remaining = Number(r.remaining_amount || 0);
      purchased += total;
      paid += total - remaining;
      pending += remaining;
      if (remaining > 0) pendingCount += 1;
   }

   return (
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] flex items-center justify-center shrink-0">
               <DocumentoIcon className="w-5 h-5 text-[#0A1A3F]" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Total comprado</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{clp(purchased)}</div>
            </div>
         </div>
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] flex items-center justify-center shrink-0">
               <ReciboIcon className="w-5 h-5 text-[#0A1A3F]" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Total pagado</div>
               <div className="text-xl font-black font-nunito text-emerald-600 tabular-nums mt-0.5">{clp(paid)}</div>
            </div>
         </div>
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] flex items-center justify-center shrink-0">
               <GraficoIcon className="w-5 h-5 text-[#0A1A3F]" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Docs. pendientes</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{pendingCount}</div>
            </div>
         </div>
         <div className="bg-[#1F6BFF] text-white rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
            <div className="h-10 w-10 rounded-full bg-white/20 flex items-center justify-center text-white shrink-0">
               <CheckIcon className="w-5 h-5 stroke-white" />
            </div>
            <div>
               <div className="text-xs text-white/80 font-medium">Por pagar</div>
               <div className="text-xl font-black font-nunito text-white tabular-nums mt-0.5">{clp(pending)}</div>
            </div>
         </div>
      </div>
   );
}

function MonthField({ value, onChange, disabled = false }) {
   return (
      <div className="space-y-1 w-full">
         <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Mes de emisión</label>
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

function useDebounced(value, delay = 300) {
   const [d, setD] = useState(value);
   useEffect(() => { const t = setTimeout(() => setD(value), delay); return () => clearTimeout(t) }, [value, delay]);
   return d;
}

export default function Payables() {
   const { period } = usePeriod();
   const { entityId: activeEntityId, ready } = useEntityRequired();
   const [sp, setSp] = useSearchParams();

   const [rows, setRows] = useState([]);
   const [loading, setLoading] = useState(true);
   const [err, setErr] = useState(null);
   const [exporting, setExporting] = useState(false);

   const dateFmt = useMemo(() => new Intl.DateTimeFormat('es-CL'), []);
   const fmtDate = (s) => (s ? dateFmt.format(new Date(s)) : '-');

   const orderArrow = (o) => (o === 'asc' ? '↑' : '↓');
   const intFmt = useMemo(() => new Intl.NumberFormat('es-CL'), []);
   const parsePosInt = (v, def) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.trunc(n) : def; };

   const [page, setPage] = useState(() => parsePosInt(sp.get('page'), 1));
   const allowedPageSizes = [20, 50, 100, 200];
   const [pageSize, setPageSize] = useState(() => { const n = Number(sp.get('limit')); return allowedPageSizes.includes(n) ? n : 50; });

   const [statusFilter, setStatusFilter] = useState(() => ['paid', 'pending'].includes(sp.get('status')) ? sp.get('status') : '');
   const [clientFilter, setClientFilter] = useState(() => sp.get('client') || '');
   const [mode, setMode] = useState(() => (sp.get('mode') === 'range' ? 'range' : 'month'));
   const [filterMonth, setFilterMonth] = useState(() => sp.get('month') || todayYYYYMM());
   const [fromDate, setFromDate] = useState(() => sp.get('from') || '');
   const [toDate, setToDate] = useState(() => sp.get('to') || '');
   const [entityId, setEntityId] = useState(() => sp.get('entity_id') || (activeEntityId ? String(activeEntityId) : ''));

   const ALLOWED_SORT = new Set(['issue_date', 'folio', 'total_amount', 'remaining_amount']);
   const ALLOWED_ORDER = new Set(['asc', 'desc']);
   const [sort, setSort] = useState(() => ALLOWED_SORT.has(sp.get('sort')) ? sp.get('sort') : 'issue_date');
   const [order, setOrder] = useState(() => ALLOWED_ORDER.has(sp.get('order')) ? sp.get('order') : 'desc');

   const [total, setTotal] = useState(0);
   const [totalPages, setTotalPages] = useState(1);
   const [hasPrev, setHasPrev] = useState(false);
   const [hasNext, setHasNext] = useState(false);

   const effectiveMonth = useMemo(() => filterMonth || (period ? periodToYYYYMM(period) : todayYYYYMM()), [filterMonth, period]);
   const debEntityId = useDebounced(entityId, 300);
   const debClientFilter = useDebounced(clientFilter, 300);

   const buildListParams = useCallback(({ pageOverride = page, limitOverride = pageSize, signal } = {}) => {
      const effectiveEntityId = debEntityId && /^\d+$/.test(String(debEntityId)) ? Number(debEntityId) : undefined;
      return {
         entityId: effectiveEntityId,
         operationType: 'EXPENSE',
         type: PAYABLE_DOC_TYPES,
         status: statusFilter || undefined,
         client: debClientFilter.trim() || undefined,
         month: mode === 'month' ? effectiveMonth : undefined,
         from: mode === 'range' ? (fromDate || undefined) : undefined,
         to: mode === 'range' ? (toDate || undefined) : undefined,
         page: pageOverride,
         limit: limitOverride,
         sort,
         order,
         signal,
      };
   }, [page, pageSize, sort, order, mode, effectiveMonth, fromDate, toDate, debEntityId, statusFilter, debClientFilter]);

   const rangeInvalid = mode === 'range' && fromDate && toDate && new Date(toDate) < new Date(fromDate);

   const handleExportCsv = async () => {
      setExporting(true);
      setErr(null);
      try {
         const { blob, filename } = await exportSiiDocumentsCsv(buildListParams());
         const url = window.URL.createObjectURL(blob);
         const a = document.createElement('a');
         a.href = url;
         a.download = filename;
         document.body.appendChild(a);
         a.click();
         a.remove();
         window.URL.revokeObjectURL(url);
      } catch (e) {
         setErr(e.message || 'no se pudo exportar el listado');
      } finally {
         setExporting(false);
      }
   };

   const resetToFirstPage = () => setPage(1);

   const switchToMonth = () => { setMode('month'); setFromDate(''); setToDate(''); if (!filterMonth) setFilterMonth(todayYYYYMM()); resetToFirstPage(); };
   const switchToRange = () => { setMode('range'); setFilterMonth(''); resetToFirstPage(); };

   const handleClearFilters = () => {
      setEntityId(activeEntityId ? String(activeEntityId) : '');
      setStatusFilter(''); setClientFilter(''); setMode('month'); setFilterMonth(todayYYYYMM());
      setFromDate(''); setToDate(''); setPageSize(50); resetToFirstPage();
   };

   useEffect(() => {
      const nextEntity = activeEntityId ? String(activeEntityId) : '';
      if (nextEntity !== entityId) {
         setEntityId(nextEntity);
         setPage(1);
      }
   }, [activeEntityId, entityId]);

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
            const mapped = payload.rows.map((it) => ({
               id: it.id,
               issue_date: it.issue_date,
               due_date: it.due_date,
               folio: it.folio,
               counterparty_rut: it.counterparty_rut,
               counterparty_name: it.counterparty_name,
               total_amount: Number(it.total_amount || 0),
               remaining_amount: Number(it.remaining_amount || 0),
               credit_notes_applied: Number(it.credit_notes_applied || 0),
               doc_type_code: it.doc_type_code,
            }));

            setRows(mapped);
            const totalPagesCalc = Number(payload.totalPages ?? Math.max(1, Math.ceil((payload.total ?? mapped.length) / pageSize)));
            setTotal(Number(payload.total ?? mapped.length));
            setTotalPages(totalPagesCalc);
            setHasPrev(page > 1);
            setHasNext(page < totalPagesCalc);
         } catch (e) {
            if (e.name !== 'AbortError') setErr(e.message || 'error');
         } finally {
            setLoading(false);
         }
      })();
      return () => ctrl.abort();
   }, [buildListParams, page, pageSize, rangeInvalid, ready, entityId]);

   useEffect(() => {
      const p = new URLSearchParams();
      if (statusFilter) p.set('status', statusFilter);
      if (clientFilter.trim()) p.set('client', clientFilter.trim());
      if (entityId) p.set('entity_id', String(entityId));
      p.set('mode', mode); p.set('sort', sort); p.set('order', order);
      if (mode === 'month') p.set('month', effectiveMonth);
      else { if (fromDate) p.set('from', fromDate); if (toDate) p.set('to', toDate); }
      p.set('page', String(page)); p.set('limit', String(pageSize));
      setSp(p, { replace: true });
   }, [statusFilter, clientFilter, entityId, mode, sort, order, effectiveMonth, fromDate, toDate, page, pageSize, setSp]);

   const toggleSort = (col) => {
      setOrder((s) => (sort === col ? (s === 'asc' ? 'desc' : 'asc') : 'asc'));
      setSort(col);
      setPage(1);
   };

   const start = total ? (page - 1) * pageSize + 1 : 0;
   const end = total ? Math.min(total, page * pageSize) : 0;
   const showingLabel = total ? `Mostrando ${intFmt.format(start)}-${intFmt.format(end)} de ${intFmt.format(total)}` : 'Sin resultados';

   if (!ready) {
      return <EntityRequiredNotice />;
   }

   return (
      <div className="space-y-6 text-[#0A1A3F] font-sans">
         {/* 1. BREADCRUMBS & TITULAR */}
         <div className="flex flex-col gap-4">
            <div className="flex items-center gap-1.5 text-xs text-[#8E9BB5] font-medium">
               <span>Egresos</span>
               <span>&gt;</span>
               <span className="text-[#0A1A3F]">Cuentas por pagar</span>
            </div>

            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
               <div>
                  <h1 className="text-3xl font-black font-nunito text-[#0A1A3F] tracking-tight">
                     Cuentas por pagar
                  </h1>
                  <p className="text-xs text-[#55607A] font-normal mt-1">
                     Facturas de compra, boletas de honorarios, remuneraciones y egresos pendientes de pago.
                  </p>
               </div>
               <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={exporting || !entityId || rangeInvalid}
                  className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-4 py-2 transition-colors flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer disabled:opacity-50"
               >
                  <ExcelIcon className="w-3.5 h-3.5 text-[#0A1A3F]" />
                  <span>{exporting ? 'Descargando...' : 'Exportar Excel'}</span>
               </button>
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
               <div className="space-y-1 lg:col-span-3">
                  <label htmlFor="clientFilter" className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Proveedor / Contraparte</label>
                  <input
                     id="clientFilter"
                     disabled={loading}
                     className={ctrl}
                     type="text"
                     placeholder="RUT o razón social"
                     value={clientFilter}
                     onChange={(e) => { setClientFilter(e.target.value); resetToFirstPage(); }}
                  />
               </div>

               <div className="space-y-1 lg:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Estado</label>
                  <select disabled={loading} className={selectCtrl} value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); resetToFirstPage(); }}>
                     <option value="">Todas</option>
                     <option value="pending">Pendientes</option>
                     <option value="paid">Pagadas</option>
                  </select>
               </div>

               <div className="lg:col-span-5">
                  {mode === 'month' ? (
                     <MonthField value={filterMonth} onChange={(v) => { setFilterMonth(v); resetToFirstPage(); }} disabled={loading} />
                  ) : (
                     <DateRangeField from={fromDate} to={toDate} onFrom={(v) => { setFromDate(v); resetToFirstPage(); }} onTo={(v) => { setToDate(v); resetToFirstPage(); }} disabled={loading} />
                  )}
               </div>

               <div className="space-y-1 lg:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Por página</label>
                  <select disabled={loading} className={selectCtrl} value={pageSize} onChange={(e) => { setPageSize(Math.min(200, Number(e.target.value) || 50)); resetToFirstPage(); }}>
                     <option value={20}>20 filas</option>
                     <option value={50}>50 filas</option>
                     <option value={100}>100 filas</option>
                  </select>
               </div>
            </div>
         </div>

         <ResumenPagina items={rows} />

         {/* 4. TABLA DE DOCUMENTOS */}
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
               <div>
                  <h2 className="text-base font-bold font-nunito text-[#0A1A3F]">Documentos por pagar</h2>
                  <p className="text-xs text-[#55607A] mt-0.5">
                     {intFmt.format(total || rows.length)} documentos encontrados
                  </p>
               </div>
            </div>

            {loading && <div className="py-12 text-center text-[#1F6BFF] font-semibold text-xs animate-pulse">Cargando registros...</div>}
            {err && <div className="py-8 text-center text-rose-600 font-semibold text-xs">Error: {err}</div>}

            {!loading && !err && (
               <div className="overflow-x-auto">
                  <table className="min-w-full text-left">
                     <thead>
                        <tr className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                           <th className="py-3 px-3">
                              <button type="button" className="flex items-center gap-1 hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => toggleSort('issue_date')}>
                                 <span>Emisión</span>
                                 <span className="text-[10px]">{sort === 'issue_date' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3">
                              <button type="button" className="flex items-center gap-1 hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => toggleSort('folio')}>
                                 <span>Folio</span>
                                 <span className="text-[10px]">{sort === 'folio' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3">Proveedor / Contraparte</th>
                           <th className="py-3 px-3">Vencimiento</th>
                           <th className="py-3 px-3 text-right">
                              <button type="button" className="flex items-center gap-1 justify-end w-full hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => toggleSort('total_amount')}>
                                 <span>Total</span>
                                 <span className="text-[10px]">{sort === 'total_amount' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3 text-right">
                              <button type="button" className="flex items-center gap-1 justify-end w-full hover:text-[#1F6BFF] transition-colors cursor-pointer" onClick={() => toggleSort('remaining_amount')}>
                                 <span>Saldo pendiente</span>
                                 <span className="text-[10px]">{sort === 'remaining_amount' ? (order === 'asc' ? '↑' : '↓') : '⇅'}</span>
                              </button>
                           </th>
                           <th className="py-3 px-3 text-center">Estado</th>
                        </tr>
                     </thead>
                     <tbody className="divide-y divide-[#EFF3FF]">
                        {rows.length === 0 ? (
                           <tr><td colSpan={7} className="py-12 text-center text-xs text-[#8E9BB5] italic">No se encontraron documentos para los filtros aplicados.</td></tr>
                        ) : rows.map((r) => {
                           const isNC = r.doc_type_code === 61;
                           const status = invoiceStatus(r.total_amount, r.remaining_amount);
                           const { label, colorClass } = STATUS_LABEL[status];
                           return (
                              <tr key={r.id} className="hover:bg-[#F8FAFF] transition-colors">
                                 <td className="py-3.5 px-3 text-xs font-medium text-[#0A1A3F] tabular-nums whitespace-nowrap">{fmtDate(r.issue_date)}</td>
                                 <td className="py-3.5 px-3 text-xs font-bold text-[#0A1A3F] font-nunito whitespace-nowrap">{r.folio || '—'}</td>
                                 <td className="py-3.5 px-3">
                                    <div className="text-xs font-bold text-[#0A1A3F] truncate max-w-[240px]">{r.counterparty_name || r.counterparty_rut || '—'}</div>
                                    {r.counterparty_name && r.counterparty_rut && (
                                       <div className="text-[11px] text-[#8E9BB5] font-mono">{r.counterparty_rut}</div>
                                    )}
                                 </td>
                                 <td className="py-3.5 px-3 text-xs text-[#55607A] tabular-nums whitespace-nowrap">{fmtDate(r.due_date)}</td>
                                 <td className="py-3.5 px-3 text-right text-xs font-bold text-[#0A1A3F] tabular-nums">{clp(r.total_amount)}</td>
                                 <td className="py-3.5 px-3 text-right text-xs font-bold text-amber-600 tabular-nums">{clp(Math.max(0, Number(r.remaining_amount || 0)))}</td>
                                 <td className="py-3.5 px-3 text-center">
                                    <div className="flex items-center justify-center gap-1.5">
                                       {r.credit_notes_applied > 0 && !isNC && (() => {
                                          const isAnnulled = r.credit_notes_applied >= r.total_amount;
                                          return (
                                             <span
                                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isAnnulled ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'}`}
                                                title={`Se han descontado ${clp(r.credit_notes_applied)} en Notas de Crédito`}
                                             >
                                                {isAnnulled ? 'Anulada' : 'Corregida'}
                                             </span>
                                          );
                                       })()}
                                       <Pill colorClass={colorClass}>{label}</Pill>
                                    </div>
                                 </td>
                              </tr>
                           );
                        })}
                     </tbody>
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
