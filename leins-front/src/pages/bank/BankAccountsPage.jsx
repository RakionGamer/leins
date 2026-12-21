import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEntityRequired } from '../../hooks/useEntityRequired';
import { usePermissions } from '../../hooks/usePermissions';
import EntityRequiredNotice from 'components/EntityRequiredNotice';
import EmissoConnectModal from '../../components/bank/EmissoConnectModal';
import {
   listBankAccounts,
   createBankAccount,
   updateBankAccount,
   deleteBankAccount,
   revealBankAccountNumber,
   discoverAndLinkEmissoAccounts
} from '../../services/entitiesApi';
import { toast } from 'components/Toaster';

const DEFAULT_FORM = {
   bankName: '',
   accountNumber: '',
   currency: 'CLP',
   initialBalance: '',
   initialBalanceDate: '',
};

const CURRENCY_OPTIONS = [
   { value: 'CLP', label: 'CLP' },
   { value: 'USD', label: 'DOLAR' },
];

const clpFmt = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });

function normalizeCurrency(input) {
   const raw = String(input || '').trim().toUpperCase();
   if (raw === 'DOLAR') return 'USD';
   if (raw === 'USD') return 'USD';
   return 'CLP';
}

export default function BankAccountsPage() {
   const queryClient = useQueryClient();
   const { can } = usePermissions();
   const { entityId, ready, permissions } = useEntityRequired();
   const canViewAccounts = can('bank_accounts', 'view');
   const canManageAccounts = can('bank_accounts', 'manage');
   const canConnectBank = can('bank_accounts', 'connect_bank');

   const canDelete = (permissions?.can_delete ?? true) && canManageAccounts;
   const canCreate = (permissions?.can_create ?? true) && canManageAccounts;
   const canUpdate = (permissions?.can_update ?? true) && canManageAccounts;
   const canConnect = (permissions?.can_create ?? true) && canConnectBank;
   const canReveal = (permissions?.can_update ?? true) && canViewAccounts;
   const [form, setForm] = useState(DEFAULT_FORM);
   const [editingId, setEditingId] = useState(null);
   const [saving, setSaving] = useState(false);
   const [deletingId, setDeletingId] = useState(null);
   const [revealingId, setRevealingId] = useState(null);
   const [revealedNumbers, setRevealedNumbers] = useState({});

   const {
      data,
      isLoading,
      isFetching,
      error
   } = useQuery({
      queryKey: ['bankAccounts', entityId],
      queryFn: ({ signal }) => listBankAccounts({ entityId, signal }),
      enabled: Boolean(entityId && canViewAccounts)
   });

   const rows = data?.rows || [];
   const total = Number(data?.total || rows.length || 0);

   const formTitle = useMemo(
      () => (editingId ? 'Editar cuenta bancaria' : 'Agregar cuenta bancaria'),
      [editingId]
   );

   const resetForm = () => {
      setForm(DEFAULT_FORM);
      setEditingId(null);
   };

   const refreshAccounts = async () => {
      await queryClient.invalidateQueries({ queryKey: ['bankAccounts', entityId] });
      await queryClient.invalidateQueries({ queryKey: ['bankTransactions'] });
      await queryClient.invalidateQueries({ queryKey: ['bankTotals'] });
      await queryClient.invalidateQueries({ queryKey: ['sugerenciasCount'] });
   };

   const [emissoModalOpen, setEmissoModalOpen] = useState(false);


   const onSubmit = async (e) => {
      e.preventDefault();
      if (!entityId) return;

      const bankName = String(form.bankName || '').trim();
      const accountNumber = String(form.accountNumber || '').trim();
      const currency = normalizeCurrency(form.currency || 'CLP');
      const initialBalanceInput = String(form.initialBalance || '').trim();
      const initialBalance = initialBalanceInput === '' ? undefined : Number(initialBalanceInput.replace(/\./g, '').replace(',', '.'));
      const initialBalanceDate = form.initialBalanceDate || undefined;

      if (!bankName) return toast.error('Ingresa el nombre del banco');
      if (!editingId && !accountNumber) return toast.error('Ingresa el numero de cuenta');
      if (!['CLP', 'USD'].includes(currency)) return toast.error('Moneda invalida');
      if (initialBalance !== undefined && !Number.isFinite(initialBalance)) return toast.error('Saldo inicial invalido');

      try {
         setSaving(true);
         if (editingId) {
            await updateBankAccount({
               entityId,
               id: editingId,
               bankName,
               accountNumber,
               currency,
               initialBalance,
               initialBalanceDate
            });
            toast.success('Cuenta bancaria actualizada');
         } else {
            await createBankAccount({
               entityId,
               bankName,
               accountNumber,
               currency,
               initialBalance,
               initialBalanceDate
            });
            toast.success('Cuenta bancaria creada');
         }

         await refreshAccounts();
         resetForm();
      } catch (err) {
         toast.error(err?.message || 'No se pudo guardar la cuenta bancaria');
      } finally {
         setSaving(false);
      }
   };

   const startEdit = (row) => {
      setEditingId(Number(row.id));
      setForm({
         bankName: row.bank_name || '',
         accountNumber: '',
         currency: row.currency || 'CLP',
         initialBalance: row.initial_balance != null ? String(row.initial_balance) : '',
         initialBalanceDate: row.initial_balance_date || '',
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      document.getElementById('account-initial-balance')?.focus();
   };

   const onDelete = async (row) => {
      if (!entityId) return;
      const ok = window.confirm(`Eliminar la cuenta ${row.bank_name} - ${row.account_number}?`);
      if (!ok) return;

      try {
         setDeletingId(Number(row.id));
         await deleteBankAccount({ entityId, id: row.id });
         toast.success('Cuenta bancaria eliminada');
         await refreshAccounts();
         if (Number(editingId) === Number(row.id)) resetForm();
      } catch (err) {
         toast.error(err?.message || 'No se pudo eliminar la cuenta bancaria');
      } finally {
         setDeletingId(null);
      }
   };

   const onReveal = async (row) => {
      if (!entityId) return;
      const ok = window.confirm(
         'Vas a revelar el numero completo de una cuenta bancaria. Esta accion quedara auditada en el sistema. ¿Deseas continuar?'
      );
      if (!ok) return;

      try {
         setRevealingId(Number(row.id));
         const out = await revealBankAccountNumber({ entityId, id: row.id });
         const full = out?.row?.account_number_full;
         if (!full) throw new Error('No fue posible revelar el numero de cuenta');

         setRevealedNumbers((prev) => ({ ...prev, [row.id]: full }));
         toast.success('Numero revelado por 15 segundos');

         setTimeout(() => {
            setRevealedNumbers((prev) => {
               const next = { ...prev };
               delete next[row.id];
               return next;
            });
         }, 15000);
      } catch (err) {
         toast.error(err?.message || 'No se pudo revelar el numero de cuenta');
      } finally {
         setRevealingId(null);
      }
   };

   if (!ready) {
      return <EntityRequiredNotice />;
   }

   if (!canViewAccounts && !canManageAccounts && !canConnectBank) {
      return (
         <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
            <h1 className="text-lg font-semibold">Seccion administrada por tu administrador</h1>
            <p className="mt-1 text-sm">
               No tienes permisos para acceder a la gestion de cuentas bancarias. Si necesitas agregar o modificar una cuenta, contacta a tu administrador.
            </p>
         </div>
      );
   }

   const inputCls =
      'w-full h-10 px-3 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] placeholder-[#8E9BB5] focus:outline-none focus:border-[#1F6BFF] transition';

   return (
      <div className="space-y-6 text-[#0A1A3F] font-sans">
         {/* 1. BREADCRUMBS & TITULAR */}
         <div className="flex flex-col gap-4">
            <div className="flex items-center gap-1.5 text-xs text-[#8E9BB5] font-medium">
               <span>Banco</span>
               <span>&gt;</span>
               <span className="text-[#0A1A3F]">Cuentas bancarias</span>
            </div>

            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
               <div>
                  <h1 className="text-3xl font-black font-nunito text-[#0A1A3F] tracking-tight">
                     Mantenedor de cuentas bancarias
                  </h1>
                  <p className="text-xs text-[#55607A] font-normal mt-1">
                     Administra las cuentas corrientes y conexiones Emisso asociadas a la entidad seleccionada.
                  </p>
               </div>

               <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex items-center gap-2 rounded-full border border-[#E2EAFD] bg-[#EEF3FF] px-4 py-2 text-xs">
                     <span className="text-[#55607A] font-semibold">Total cuentas</span>
                     <span className="font-black font-nunito text-[#0A1A3F]">{total}</span>
                     {isFetching && <span className="text-[11px] text-[#1F6BFF] font-semibold">(actualizando)</span>}
                  </div>
                  {canConnect && (
                     <button
                        type="button"
                        onClick={() => setEmissoModalOpen(true)}
                        className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-5 py-2.5 transition-colors inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap cursor-pointer"
                     >
                        <span>Vincular Banco</span>
                     </button>
                  )}
               </div>
            </div>
         </div>

         <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
            {/* Formulario */}
            <section className="xl:col-span-1 rounded-2xl border border-[#E2EAFD] bg-white p-6 shadow-xs">
               <h2 className="text-base font-bold font-nunito text-[#0A1A3F] pb-3 border-b border-[#EFF3FF]">{formTitle}</h2>
               <form className="mt-4 space-y-3.5" onSubmit={onSubmit}>
                  <div className="space-y-1">
                     <label htmlFor="bank-name" className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Banco</label>
                     <input
                        id="bank-name"
                        type="text"
                        value={form.bankName}
                        onChange={(e) => setForm((s) => ({ ...s, bankName: e.target.value }))}
                        className={inputCls}
                        placeholder="Ej: Banco de Chile"
                        maxLength={120}
                        autoComplete="off"
                     />
                  </div>

                  <div className="space-y-1">
                     <label htmlFor="account-number" className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Número de cuenta</label>
                     <input
                        id="account-number"
                        type="text"
                        value={form.accountNumber}
                        onChange={(e) => setForm((s) => ({ ...s, accountNumber: e.target.value }))}
                        className={inputCls}
                        placeholder={editingId ? 'Deja vacío para mantener el número actual' : 'Ej: 00123456789'}
                        maxLength={31}
                        autoComplete="off"
                     />
                  </div>

                  <div className="space-y-1">
                     <label htmlFor="account-currency" className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Moneda</label>
                     <select
                        id="account-currency"
                        value={form.currency}
                        onChange={(e) => setForm((s) => ({ ...s, currency: e.target.value }))}
                        className={`${inputCls} cursor-pointer`}
                     >
                        {CURRENCY_OPTIONS.map((opt) => (
                           <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                     </select>
                  </div>

                  <div className="space-y-1">
                     <label htmlFor="account-initial-balance" className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Saldo inicial</label>
                     <input
                        id="account-initial-balance"
                        type="text"
                        inputMode="decimal"
                        value={form.initialBalance}
                        onChange={(e) => setForm((s) => ({ ...s, initialBalance: e.target.value }))}
                        className={inputCls}
                        placeholder="Ej: 1500000"
                     />
                  </div>

                  <div className="space-y-1">
                     <label htmlFor="account-initial-balance-date" className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Saldo inicial al día</label>
                     <input
                        id="account-initial-balance-date"
                        type="date"
                        value={form.initialBalanceDate}
                        onChange={(e) => setForm((s) => ({ ...s, initialBalanceDate: e.target.value }))}
                        className={inputCls}
                     />
                     <p className="text-[11px] text-[#55607A] leading-relaxed pt-0.5">
                        El sistema calculará el saldo de cada movimiento a partir de esta fecha. Los movimientos anteriores no mostrarán saldo calculado.
                     </p>
                  </div>

                  {(editingId ? canUpdate : canCreate) ? (
                     <div className="flex items-center gap-2.5 pt-2">
                        <button
                           type="submit"
                           disabled={saving}
                           className="px-5 py-2.5 rounded-full text-xs font-black text-white bg-[#1F6BFF] hover:bg-[#1657D7] shadow-xs transition disabled:opacity-50 cursor-pointer"
                        >
                           {saving ? 'Guardando...' : (editingId ? 'Guardar cambios' : 'Agregar cuenta')}
                        </button>
                        {editingId && (
                           <button
                              type="button"
                              onClick={resetForm}
                              className="px-4 py-2.5 rounded-full border border-[#E2EAFD] bg-white text-xs font-bold text-[#55607A] hover:text-[#0A1A3F] hover:bg-[#EEF3FF] transition cursor-pointer"
                           >
                              Cancelar
                           </button>
                        )}
                     </div>
                  ) : (
                     <div className="pt-1 text-xs text-[#55607A]">
                        No tienes permiso para {editingId ? 'editar' : 'crear'} cuentas bancarias en esta entidad.
                     </div>
                  )}
               </form>
            </section>

            {/* Tabla de cuentas existentes */}
            <section className="xl:col-span-2 rounded-2xl border border-[#E2EAFD] bg-white p-6 shadow-xs space-y-4">
               <div className="flex items-center justify-between">
                  <div>
                     <h2 className="text-base font-bold font-nunito text-[#0A1A3F]">Cuentas existentes</h2>
                     <p className="text-xs text-[#55607A] mt-0.5">{rows.length} cuentas registradas</p>
                  </div>
               </div>

               {error && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold p-3.5">
                     {error?.message || 'No se pudieron cargar las cuentas bancarias'}
                  </div>
               )}

               {isLoading ? (
                  <div className="py-12 text-center text-xs font-semibold text-[#1F6BFF] animate-pulse">
                     Cargando cuentas bancarias...
                  </div>
               ) : (
                  <div className="overflow-x-auto">
                     <table className="w-full min-w-[640px] text-left">
                        <thead>
                           <tr className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                              <th className="py-3 px-3">Banco</th>
                              <th className="py-3 px-3">Cuenta</th>
                              <th className="py-3 px-3 text-center">Moneda</th>
                              <th className="py-3 px-3 text-right">Saldo inicial</th>
                              <th className="py-3 px-3 text-center">ID</th>
                              <th className="py-3 px-3 text-right">Acciones</th>
                           </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFF3FF]">
                           {rows.length === 0 && (
                              <tr>
                                 <td colSpan={6} className="py-12 text-center text-xs text-[#8E9BB5] italic">
                                    Aún no hay cuentas bancarias registradas para esta entidad.
                                 </td>
                              </tr>
                           )}
                           {rows.map((row) => (
                              <tr key={row.id} className="hover:bg-[#F8FAFF] transition-colors">
                                 <td className="py-3.5 px-3">
                                    <div className="text-xs font-bold text-[#0A1A3F]">{row.bank_name}</div>
                                    {row.emisso_connection_id ? (
                                       <div className="flex items-center gap-1.5 mt-1">
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#EEF3FF] text-[#1F6BFF]">
                                             <span className="w-1.5 h-1.5 rounded-full bg-[#1F6BFF]" />
                                             Auto Emisso
                                          </span>
                                          {row.last_synced_at && (
                                             <span className="text-[10px] text-[#8E9BB5]">
                                                · Sinc: {new Date(row.last_synced_at).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
                                             </span>
                                          )}
                                       </div>
                                    ) : (
                                       <span className="inline-block mt-1 bg-[#EEF3FF] text-[#55607A] text-[10px] font-bold px-2 py-0.5 rounded uppercase">
                                          Manual
                                       </span>
                                    )}
                                 </td>
                                 <td className="py-3.5 px-3 text-xs font-mono font-medium text-[#0A1A3F]">
                                    {revealedNumbers[row.id] || row.account_number}
                                 </td>
                                 <td className="py-3.5 px-3 text-center">
                                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#EEF3FF] text-[#0A1A3F] text-[11px] font-bold">
                                       {row.currency_label || row.currency}
                                    </span>
                                 </td>
                                 <td className="py-3.5 px-3 text-right">
                                    <div className="text-xs font-bold text-[#0A1A3F] tabular-nums">
                                       {clpFmt.format(Number(row.initial_balance || 0))}
                                    </div>
                                    {row.initial_balance_date && (
                                       <div className="text-[10px] text-[#8E9BB5]">al {row.initial_balance_date}</div>
                                    )}
                                 </td>
                                 <td className="py-3.5 px-3 text-center text-xs font-mono text-[#55607A]">{row.id}</td>
                                 <td className="py-3.5 px-3">
                                    <div className="flex justify-end gap-1.5">
                                       {canReveal && (
                                          <button
                                             type="button"
                                             onClick={() => onReveal(row)}
                                             disabled={Number(revealingId) === Number(row.id)}
                                             className="px-3 py-1 rounded-full border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 text-[11px] font-bold transition disabled:opacity-60 cursor-pointer"
                                          >
                                             {Number(revealingId) === Number(row.id) ? 'Ver...' : 'Ver'}
                                          </button>
                                       )}
                                       {canUpdate && (
                                          <button
                                             type="button"
                                             onClick={() => startEdit(row)}
                                             className="px-3 py-1 rounded-full bg-[#EEF3FF] text-[#1F6BFF] hover:bg-[#DCE7FF] text-[11px] font-bold transition cursor-pointer"
                                          >
                                             Editar
                                          </button>
                                       )}
                                       {canDelete && (
                                          <button
                                             type="button"
                                             onClick={() => onDelete(row)}
                                             disabled={Number(deletingId) === Number(row.id)}
                                             className="px-3 py-1 rounded-full bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200 text-[11px] font-bold transition disabled:opacity-50 cursor-pointer"
                                          >
                                             {Number(deletingId) === Number(row.id) ? 'Eliminando...' : 'Eliminar'}
                                          </button>
                                       )}
                                    </div>
                                 </td>
                              </tr>
                           ))}
                        </tbody>
                     </table>
                  </div>
               )}
            </section>
         </div>

         <EmissoConnectModal
            isOpen={emissoModalOpen}
            onClose={() => setEmissoModalOpen(false)}
            entityId={entityId}
            onAccountsLinked={refreshAccounts}
            prefetch={canConnect}
         />
      </div>
   );
}
