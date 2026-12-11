import React, { useState, useEffect } from 'react';
import Modal from '../../../components/Modal';
import { createPayrollEmployee, updatePayrollEmployee } from '../../../services/payrollApi';
import { toast } from '../../../components/Toaster';

export default function PayrollEmployeeModal({ isOpen, onClose, entityId, employee, onSaved }) {
   const isEdit = Boolean(employee?.id);
   const [form, setForm] = useState({
      rut: '',
      name: '',
      email: '',
      phone: '',
      is_active: true,
      notes: '',
   });
   const [saving, setSaving] = useState(false);

   useEffect(() => {
      if (isOpen) {
         setForm({
            rut: employee?.rut || '',
            name: employee?.name || '',
            email: employee?.email || '',
            phone: employee?.phone || '',
            is_active: employee?.is_active !== undefined ? employee.is_active : true,
            notes: employee?.notes || '',
         });
      }
   }, [isOpen, employee]);

   const handleSubmit = async (e) => {
      e.preventDefault();
      if (!form.rut.trim() || !form.name.trim()) {
         toast.error('RUT y Nombre son obligatorios');
         return;
      }
      setSaving(true);
      try {
         let saved;
         if (isEdit) {
            const res = await updatePayrollEmployee(entityId, employee.id, form);
            saved = res.item;
            toast.success('Trabajador actualizado');
         } else {
            const res = await createPayrollEmployee(entityId, form);
            saved = res.item;
            toast.success('Trabajador registrado');
         }
         onSaved?.(saved);
         onClose?.();
      } catch (err) {
         toast.error(err.message || 'No se pudo guardar el trabajador');
      } finally {
         setSaving(false);
      }
   };

   return (
      <Modal
         open={isOpen}
         onClose={onClose}
         title={isEdit ? 'Editar Trabajador' : 'Nuevo Trabajador'}
         size="md"
      >
         <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
               <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">RUT *</label>
                  <input
                     type="text"
                     required
                     value={form.rut}
                     onChange={(e) => setForm((f) => ({ ...f, rut: e.target.value }))}
                     placeholder="12.345.678-9"
                     className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--heading)] focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
               </div>
               <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">Nombre Completo *</label>
                  <input
                     type="text"
                     required
                     value={form.name}
                     onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                     placeholder="Juan Pérez González"
                     className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--heading)] focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
               </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
               <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">Email</label>
                  <input
                     type="email"
                     value={form.email}
                     onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                     placeholder="juan@empresa.cl"
                     className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--heading)] focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
               </div>
               <div>
                  <label className="block text-xs font-medium text-[var(--muted)] mb-1">Teléfono</label>
                  <input
                     type="text"
                     value={form.phone}
                     onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                     placeholder="+56 9 1234 5678"
                     className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--heading)] focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
               </div>
            </div>

            <div>
               <label className="block text-xs font-medium text-[var(--muted)] mb-1">Cargo / Notas</label>
               <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Ej: Analista Contable, Contrato Indefinido"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--heading)] focus:outline-none focus:ring-2 focus:ring-blue-500"
               />
            </div>

            <label className="flex items-center gap-2 text-sm text-[var(--heading)] cursor-pointer select-none">
               <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
                  className="rounded border-[var(--border)] text-blue-600 focus:ring-blue-500"
               />
               Trabajador Activo
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
               <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm rounded-lg border border-[var(--border)] text-[var(--heading)] hover:bg-[var(--surface-hover)]"
               >
                  Cancelar
               </button>
               <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
               >
                  {saving ? 'Guardando...' : isEdit ? 'Guardar Cambios' : 'Registrar Trabajador'}
               </button>
            </div>
         </form>
      </Modal>
   );
}
