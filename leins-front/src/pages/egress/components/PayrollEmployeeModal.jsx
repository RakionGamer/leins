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
            toast.success('Colaborador actualizado');
         } else {
            const res = await createPayrollEmployee(entityId, form);
            saved = res.item;
            toast.success('Colaborador registrado');
         }
         onSaved?.(saved);
         onClose?.();
      } catch (err) {
         toast.error(err.message || 'No se pudo guardar el colaborador');
      } finally {
         setSaving(false);
      }
   };

   return (
      <Modal
         isOpen={isOpen}
         onClose={onClose}
         title={isEdit ? 'Editar Colaborador' : 'Nuevo Colaborador'}
         maxWidth="max-w-md"
      >
         <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
               <div>
                  <label className="block text-xs font-medium text-[#55607A] mb-1">RUT *</label>
                  <input
                     type="text"
                     required
                     value={form.rut}
                     onChange={(e) => setForm((f) => ({ ...f, rut: e.target.value }))}
                     placeholder="12.345.678-9"
                     className="w-full rounded-lg border border-[#E2EAFD] bg-white px-3 py-2 text-sm text-[#0A1A3F] focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
               </div>
               <div>
                  <label className="block text-xs font-medium text-[#55607A] mb-1">Nombre Completo *</label>
                  <input
                     type="text"
                     required
                     value={form.name}
                     onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                     placeholder="Juan Pérez González"
                     className="w-full rounded-lg border border-[#E2EAFD] bg-white px-3 py-2 text-sm text-[#0A1A3F] focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
               </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
               <div>
                  <label className="block text-xs font-medium text-[#55607A] mb-1">Email</label>
                  <input
                     type="email"
                     value={form.email}
                     onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                     placeholder="juan@empresa.cl"
                     className="w-full rounded-lg border border-[#E2EAFD] bg-white px-3 py-2 text-sm text-[#0A1A3F] focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
               </div>
               <div>
                  <label className="block text-xs font-medium text-[#55607A] mb-1">Teléfono</label>
                  <input
                     type="text"
                     value={form.phone}
                     onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                     placeholder="+56 9 1234 5678"
                     className="w-full rounded-lg border border-[#E2EAFD] bg-white px-3 py-2 text-sm text-[#0A1A3F] focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
               </div>
            </div>

            <div>
               <label className="block text-xs font-medium text-[#55607A] mb-1">Cargo / Notas</label>
               <input
                  type="text"
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Ej: Analista Contable, Contrato Indefinido"
                  className="w-full rounded-lg border border-[#E2EAFD] bg-white px-3 py-2 text-sm text-[#0A1A3F] focus:outline-none focus:ring-2 focus:ring-blue-500"
               />
            </div>

            <label className="flex items-center gap-2 text-sm text-[#0A1A3F] cursor-pointer select-none">
               <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
                  className="rounded border-[#E2EAFD] text-blue-600 focus:ring-blue-500"
               />
               Colaborador Activo
            </label>

            <div className="flex justify-end gap-3 pt-4 border-t border-[#EFF3FF]">
               <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-bold text-[#55607A] hover:bg-[#EEF3FF] rounded-full transition-colors cursor-pointer"
               >
                  Cancelar
               </button>
               <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-[#1F6BFF] text-white text-xs font-bold rounded-full hover:bg-[#1657D7] shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
               >
                  {saving ? 'Guardando...' : isEdit ? 'Guardar Cambios' : 'Registrar Colaborador'}
               </button>
            </div>
         </form>
      </Modal>
   );
}
