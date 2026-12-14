import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import Modal from '../../../components/Modal';
import SpinnerButton from '../../../components/SpinnerButton';
import { toast } from '../../../components/Toaster';
import { bulkUpsertPayrollEmployees } from '../../../services/payrollApi';
import { formatRutCL, validateRut } from '../../../utils/validators';
import {
   ArrowDownTrayIcon,
   ArrowUpTrayIcon,
   CheckCircleIcon,
   ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';

function normalizeHeader(h) {
   return String(h || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '_');
}

function parseBooleanActive(val) {
   if (val === undefined || val === null || String(val).trim() === '') return true;
   const s = String(val).trim().toLowerCase();
   if (['no', 'false', '0', 'inactivo', 'inactive'].includes(s)) return false;
   return true;
}

function mapRawRow(raw, idx) {
   const normalized = {};
   for (const [k, v] of Object.entries(raw || {})) {
      normalized[normalizeHeader(k)] = v;
   }

   const rutRaw = String(normalized.rut ?? normalized.rut_trabajador ?? '').trim();
   const name = String(normalized.nombre ?? normalized.nombre_completo ?? normalized.name ?? '').trim();
   const email = String(normalized.email ?? normalized.correo ?? '').trim();
   const phone = String(normalized.telefono ?? normalized.celular ?? normalized.phone ?? '').trim();
   const address = String(normalized.direccion ?? normalized.address ?? '').trim();
   const notes = String(normalized.notas ?? normalized.observaciones ?? normalized.notes ?? '').trim();
   const isActive = parseBooleanActive(normalized.activo ?? normalized.estado ?? normalized.is_active);

   const errors = [];
   const rutErr = validateRut(rutRaw);
   if (rutErr) errors.push(rutErr);
   if (!name || name.length < 2) errors.push('Nombre obligatorio (mín. 2 caracteres)');
   if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Email inválido');

   return {
      rowNumber: idx + 2,
      rut: rutRaw,
      rutFormatted: rutErr ? rutRaw : formatRutCL(rutRaw),
      name,
      email,
      phone,
      address,
      is_active: isActive,
      notes,
      errors,
      valid: errors.length === 0,
   };
}

export default function PayrollEmployeeBulkModal({ isOpen, onClose, entityId, onSuccess }) {
   const fileInputRef = useRef(null);
   const [fileName, setFileName] = useState('');
   const [rows, setRows] = useState([]);
   const [saving, setSaving] = useState(false);

   const validRows = useMemo(() => rows.filter((r) => r.valid), [rows]);
   const invalidRows = useMemo(() => rows.filter((r) => !r.valid), [rows]);

   const reset = () => {
      setFileName('');
      setRows([]);
      if (fileInputRef.current) fileInputRef.current.value = '';
   };

   const handleClose = () => {
      if (saving) return;
      reset();
      onClose?.();
   };

   const handleDownloadTemplate = () => {
      const templateRows = [
         {
            RUT: '12.345.678-9',
            Nombre: 'Juan Pérez González',
            Email: 'juan.perez@empresa.cl',
            Telefono: '+56912345678',
            Direccion: 'Av. Providencia 1234, Santiago',
            Activo: 'SI',
            Notas: 'Jornada completa',
         },
      ];
      const ws = XLSX.utils.json_to_sheet(templateRows);
      ws['!cols'] = [
         { wch: 15 },
         { wch: 28 },
         { wch: 26 },
         { wch: 16 },
         { wch: 30 },
         { wch: 10 },
         { wch: 24 },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Colaboradores');
      XLSX.writeFile(wb, 'plantilla_colaboradores.xlsx');
   };

   const handleFileChange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      try {
         const buffer = await file.arrayBuffer();
         const wb = XLSX.read(buffer, { type: 'array' });
         const firstSheet = wb.SheetNames[0];
         if (!firstSheet) {
            toast.error('El archivo no contiene hojas válidas');
            return;
         }
         const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
         if (!rawRows.length) {
            toast.error('La hoja está vacía');
            return;
         }
         const parsed = rawRows
            .map((r, i) => mapRawRow(r, i))
            .filter((r) => r.rut || r.name || r.email);

         if (!parsed.length) {
            toast.error('No se encontraron filas con datos');
            return;
         }
         setFileName(file.name);
         setRows(parsed);
      } catch (err) {
         toast.error(err?.message || 'No se pudo leer el archivo');
      }
   };

   const handleImport = async () => {
      if (!entityId || !validRows.length) return;
      setSaving(true);
      try {
         const payload = validRows.map((r) => ({
            rut: r.rut,
            name: r.name,
            email: r.email || null,
            phone: r.phone || null,
            address: r.address || null,
            is_active: r.is_active,
            notes: r.notes || null,
         }));

         const res = await bulkUpsertPayrollEmployees(entityId, payload);
         toast.success(
            `Carga completada: ${res.created || 0} creados, ${res.updated || 0} actualizados`
         );
         reset();
         onSuccess?.();
         onClose?.();
      } catch (err) {
         toast.error(err?.message || 'Error al importar colaboradores');
      } finally {
         setSaving(false);
      }
   };

   if (!isOpen) return null;

   return (
      <Modal
         isOpen={isOpen}
         onClose={handleClose}
         maxWidth="max-w-4xl"
         title="Carga masiva de colaboradores"
      >
         <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[#F8FAFF] border border-[#E2EAFD]">
               <div className="space-y-0.5">
                  <p className="text-xs font-bold text-[#0A1A3F]">
                     Importa o actualiza colaboradores desde Excel (.xlsx) o CSV
                  </p>
                  <p className="text-[11px] text-[#55607A]">
                     Si un RUT ya existe en la empresa, sus datos se actualizarán automáticamente.
                  </p>
               </div>
               <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DCE5FF] bg-white hover:bg-[#EFF3FF] text-[#1F6BFF] text-xs font-bold transition cursor-pointer shrink-0"
               >
                  <ArrowDownTrayIcon className="w-4 h-4" />
                  Descargar plantilla
               </button>
            </div>

            {/* Selector de archivo */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
               <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileChange}
                  className="hidden"
               />
               <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={saving}
                  className="flex-1 flex items-center justify-center gap-2.5 p-5 rounded-2xl border-2 border-dashed border-[#D9E2EC] hover:border-[#1F6BFF] bg-[#FAFCFF] hover:bg-[#F0F5FF]/50 transition cursor-pointer"
               >
                  <ArrowUpTrayIcon className="w-5 h-5 text-[#1F6BFF]" />
                  <span className="text-xs font-bold text-[#0A1A3F]">
                     {fileName ? `Archivo seleccionado: ${fileName}` : 'Haz clic para seleccionar archivo (.xlsx o .csv)'}
                  </span>
               </button>
            </div>

            {/* Vista previa */}
            {rows.length > 0 && (
               <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                     <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-bold">
                        <CheckCircleIcon className="w-4 h-4" />
                        {validRows.length} válidos
                     </span>
                     {invalidRows.length > 0 && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 font-bold">
                           <ExclamationTriangleIcon className="w-4 h-4" />
                           {invalidRows.length} con errores (se omitirán)
                        </span>
                     )}
                  </div>

                  <div className="max-h-72 overflow-auto rounded-2xl border border-[#E2EAFD] bg-white">
                     <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-[#F8FAFF] border-b border-[#E2EAFD] sticky top-0">
                           <tr className="text-[11px] font-bold text-[#55607A] uppercase">
                              <th className="px-3 py-2.5">Fila</th>
                              <th className="px-3 py-2.5">RUT</th>
                              <th className="px-3 py-2.5">Nombre</th>
                              <th className="px-3 py-2.5">Email</th>
                              <th className="px-3 py-2.5">Estado</th>
                              <th className="px-3 py-2.5">Validación</th>
                           </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F5FD]">
                           {rows.map((r) => (
                              <tr key={r.rowNumber} className={r.valid ? '' : 'bg-rose-50/40'}>
                                 <td className="px-3 py-2 text-[#55607A] tabular-nums">{r.rowNumber}</td>
                                 <td className="px-3 py-2 font-semibold text-[#0A1A3F] whitespace-nowrap">
                                    {r.rutFormatted || '—'}
                                 </td>
                                 <td className="px-3 py-2 text-[#0A1A3F]">{r.name || '—'}</td>
                                 <td className="px-3 py-2 text-[#55607A]">{r.email || '—'}</td>
                                 <td className="px-3 py-2">
                                    <span
                                       className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                          r.is_active
                                             ? 'bg-emerald-50 text-emerald-700'
                                             : 'bg-slate-100 text-slate-600'
                                       }`}
                                    >
                                       {r.is_active ? 'Activo' : 'Inactivo'}
                                    </span>
                                 </td>
                                 <td className="px-3 py-2">
                                    {r.valid ? (
                                       <span className="text-emerald-700 font-semibold">OK</span>
                                    ) : (
                                       <span className="text-rose-700 font-semibold">
                                          {r.errors.join(' · ')}
                                       </span>
                                    )}
                                 </td>
                              </tr>
                           ))}
                        </tbody>
                     </table>
                  </div>
               </div>
            )}

            {/* Botones */}
            <div className="pt-3 border-t border-[#E2EAFD] flex items-center justify-end gap-3">
               <button
                  type="button"
                  onClick={handleClose}
                  disabled={saving}
                  className="px-5 py-2.5 rounded-full border border-[#E2EAFD] text-[#55607A] hover:text-[#0A1A3F] text-xs font-bold transition cursor-pointer"
               >
                  Cancelar
               </button>
               <SpinnerButton
                  type="button"
                  loading={saving}
                  disabled={!validRows.length}
                  onClick={handleImport}
                  className="px-6 py-2.5 rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer"
               >
                  Importar {validRows.length > 0 ? `(${validRows.length})` : ''}
               </SpinnerButton>
            </div>
         </div>
      </Modal>
   );
}
