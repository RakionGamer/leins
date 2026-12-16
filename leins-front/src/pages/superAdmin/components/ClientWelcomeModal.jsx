// leins-front/src/pages/superAdmin/components/ClientWelcomeModal.jsx
import React, { useState } from 'react';
import Modal from 'components/Modal';
import FormInput from 'components/FormInput';
import SpinnerButton from 'components/SpinnerButton';
import { toast } from 'components/Toaster';
import { sendClientWelcomeEmail } from '../../../services/clientUsersApi';
import { EnvelopeIcon } from '@heroicons/react/24/outline';

export default function ClientWelcomeModal({ isOpen, onClose, client }) {
   const [temporaryPassword, setTemporaryPassword] = useState('');
   const [sending, setSending] = useState(false);

   if (!isOpen || !client) return null;

   const clientName = client.name
      ? `${client.name} ${client.last_name || ''}`.trim()
      : client.username;
   const entitiesText = (client.entities || [])
      .map((e) => e.name || e.legal_name)
      .filter(Boolean)
      .join(', ');

   const handleClose = () => {
      if (sending) return;
      setTemporaryPassword('');
      onClose?.();
   };

   const handleSend = async (e) => {
      e.preventDefault();
      if (!client?.email) {
         toast.error('Este cliente no tiene un email registrado');
         return;
      }

      setSending(true);
      try {
         const res = await sendClientWelcomeEmail({
            userId: client.id,
            temporaryPassword,
         });
         toast.success(res?.message || `Correo de bienvenida enviado a ${client.email}`);
         setTemporaryPassword('');
         onClose?.();
      } catch (err) {
         toast.error(err?.message || 'No se pudo enviar el correo de bienvenida');
      } finally {
         setSending(false);
      }
   };

   return (
      <Modal
         isOpen={isOpen}
         onClose={handleClose}
         maxWidth="max-w-lg"
         title="Enviar correo de bienvenida"
      >
         <form onSubmit={handleSend} className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#F8FAFF] border border-[#E2EAFD] space-y-2 text-xs">
               <div className="flex items-center gap-2 text-[#1F6BFF] font-extrabold uppercase tracking-wider text-[11px]">
                  <EnvelopeIcon className="w-4 h-4" />
                  <span>Resumen del envío</span>
               </div>
               <div className="flex justify-between gap-3">
                  <span className="text-[#55607A] font-semibold">Cliente:</span>
                  <span className="text-[#0A1A3F] font-bold text-right">{clientName}</span>
               </div>
               <div className="flex justify-between gap-3">
                  <span className="text-[#55607A] font-semibold">Correo:</span>
                  <span className="text-[#0A1A3F] font-bold text-right">{client.email || '—'}</span>
               </div>
               <div className="flex justify-between gap-3">
                  <span className="text-[#55607A] font-semibold">Empresas:</span>
                  <span className="text-[#0A1A3F] font-bold text-right">
                     {entitiesText || 'Sin empresas asignadas'}
                  </span>
               </div>
            </div>

            <FormInput
               label="Clave temporal a incluir (opcional)"
               placeholder="Déjalo vacío para generar una automáticamente"
               value={temporaryPassword}
               onChange={(e) => setTemporaryPassword(e.target.value)}
            />
            <p className="text-[11px] text-[#55607A] -mt-2">
               Si ingresas una clave aquí, se mostrará tal cual en el correo. Si lo dejas vacío, se generará una clave temporal nueva automáticamente y se actualizará en la cuenta del cliente para que pueda ingresar de inmediato.
            </p>

            <div className="pt-3 border-t border-[#E2EAFD] flex items-center justify-end gap-3">
               <button
                  type="button"
                  onClick={handleClose}
                  disabled={sending}
                  className="px-5 py-2.5 rounded-full border border-[#E2EAFD] text-[#55607A] hover:text-[#0A1A3F] text-xs font-bold transition cursor-pointer"
               >
                  Cancelar
               </button>
               <SpinnerButton
                  type="submit"
                  loading={sending}
                  disabled={!client.email}
                  className="px-6 py-2.5 rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer"
               >
                  Enviar bienvenida
               </SpinnerButton>
            </div>
         </form>
      </Modal>
   );
}
