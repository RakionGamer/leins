import React, { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import Modal from '../Modal';
import {
   listEmissoConnections,
   discoverAndLinkEmissoAccounts,
   createEmissoConnectLink
} from '../../services/entitiesApi';
import { toast } from 'components/Toaster';
import {
   BuildingLibraryIcon,
   ArrowPathIcon,
   ChevronDownIcon,
   CheckIcon,
   LinkIcon,
   SparklesIcon,
} from '@heroicons/react/24/outline';

const AVAILABLE_BANKS = [
   { id: 'bch_empresas', name: 'Banco de Chile', short: 'BCH' },
   { id: 'santander_empresas', name: 'Banco Santander', short: 'SAN' },
   { id: 'bci_pyme', name: 'Banco BCI (Pyme / Empresas)', short: 'BCI' },
   { id: 'banco_estado', name: 'BancoEstado', short: 'BES' },
   { id: 'scotiabank_empresas', name: 'Scotiabank', short: 'SCO' },
   { id: 'itau_empresas', name: 'Banco Itaú', short: 'ITA' },
   { id: 'bice_empresas', name: 'Banco BICE', short: 'BIC' },
   { id: 'banco_security', name: 'Banco Security', short: 'SEC' },
];

export default function EmissoConnectModal({ isOpen, onClose, entityId, onAccountsLinked, prefetch = true }) {
   const [linkingId, setLinkingId] = useState(null);
   const [creatingLink, setCreatingLink] = useState(false);
   const [selectedSystem, setSelectedSystem] = useState('bch_empresas');
   const [scopeNotice, setScopeNotice] = useState(false);

   // Dropdown custom animado para seleccionar banco
   const [bankDropdownOpen, setBankDropdownOpen] = useState(false);
   const bankDropdownRef = useRef(null);

   const {
      data: emissoData,
      isLoading: isInitialLoading,
      isFetching,
      isError,
      refetch: refetchConnections,
   } = useQuery({
      queryKey: ['emissoConnections', entityId],
      queryFn: ({ signal }) => listEmissoConnections({ entityId, signal }),
      enabled: Boolean(entityId && (prefetch || isOpen)),
      staleTime: 2 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
   });

   const connections = emissoData?.connections || [];
   const entityRut = emissoData?.entityRut || '';
   const loading = isInitialLoading || (isFetching && !emissoData);

   const bankConnections = connections.filter((c) => {
      const sys = String(c.system || '').toLowerCase().trim();
      const name = String(c.name || '').toLowerCase().trim();
      const nonBank = ['sii', 'previred', 'tgr', 'dt', 'direccion_trabajo', 'cmf'];
      if (nonBank.some((nb) => sys === nb || sys.startsWith(nb + '_') || sys.startsWith(nb + '-'))) return false;
      if (name === 'sii' || name.startsWith('sii ') || name.includes('impuestos internos') || name.includes('previred')) return false;
      return true;
   });

   const fetchConnections = async ({ silent = false } = {}) => {
      if (!entityId) return;
      setScopeNotice(false);
      const res = await refetchConnections({ throwOnError: false });
      if (res?.error && !silent) {
         toast.error(res.error?.message || 'Error al consultar conexiones de Emisso');
      }
   };

   useEffect(() => {
      if (isOpen) {
         // Si la precarga en segundo plano falló, reintentar automáticamente al abrir
         if (isError) {
            fetchConnections({ silent: false });
         }
      } else {
         setBankDropdownOpen(false);
      }
   }, [isOpen, isError]);

   useEffect(() => {
      if (!bankDropdownOpen) return undefined;
      const handleOutside = (e) => {
         if (bankDropdownRef.current && !bankDropdownRef.current.contains(e.target)) {
            setBankDropdownOpen(false);
         }
      };
      const handleEsc = (e) => {
         if (e.key === 'Escape') setBankDropdownOpen(false);
      };
      document.addEventListener('mousedown', handleOutside);
      window.addEventListener('keydown', handleEsc);
      return () => {
         document.removeEventListener('mousedown', handleOutside);
         window.removeEventListener('keydown', handleEsc);
      };
   }, [bankDropdownOpen]);

   const handleLink = async (conn) => {
      if (!entityId) return;
      setLinkingId(conn.id);
      try {
         const res = await discoverAndLinkEmissoAccounts({
            entityId,
            connectionId: conn.id,
            system: conn.system || 'bch_empresas',
         });
         toast.success(`¡Cuentas vinculadas con éxito! (${res.accountsFound || 0} cuentas detectadas)`);
         if (onAccountsLinked) {
            await onAccountsLinked();
         }
         await fetchConnections();
         onClose();
      } catch (err) {
         toast.error(err?.message || 'Error al vincular cuentas');
      } finally {
         setLinkingId(null);
      }
   };

   const handleCreateNewConnection = async () => {
      if (!entityId) return;
      setCreatingLink(true);
      setScopeNotice(false);
      try {
         const res = await createEmissoConnectLink({
            entityId,
            system: selectedSystem,
            redirectUrl: window.location.href,
         });

         const linkUrl = res?.url || res?.link || res?.enlace;
         if (linkUrl) {
            window.open(linkUrl, '_blank', 'width=600,height=700');
            (toast.info || toast)('Se abrió la ventana de conexión segura. Completa el login en el banco y luego pulsa "Actualizar lista".');
         } else {
            toast.success('Solicitud enviada a Emisso');
            await fetchConnections();
         }
      } catch (err) {
         if (String(err?.message || '').includes('scope_not_granted')) {
            setScopeNotice(true);
         } else {
            toast.error(err?.message || 'No se pudo generar el enlace de conexión');
         }
      } finally {
         setCreatingLink(false);
      }
   };

   const selectedBank = AVAILABLE_BANKS.find((b) => b.id === selectedSystem) || AVAILABLE_BANKS[0];

   return (
      <Modal isOpen={isOpen} onClose={onClose} title="Vincular Banco con Emisso Connect" maxWidth="max-w-2xl">
         <div className="space-y-5 text-[#0A1A3F] font-sans">
            {/* Header explicativo */}
            <div className="p-4 rounded-2xl bg-[#EEF3FF]/70 border border-[#DCE6FF] flex items-start gap-3">
               <div className="w-9 h-9 rounded-xl bg-white flex items-center justify-center shrink-0 shadow-2xs text-[#1F6BFF]">
                  <SparklesIcon className="w-5 h-5" />
               </div>
               <div className="text-xs text-[#55607A] leading-relaxed">
                  <p className="font-bold text-[#0A1A3F] font-nunito mb-0.5">
                     Integración bancaria automatizada
                  </p>
                  <p>
                     Conecta tus cuentas bancarias para sincronizar saldos y movimientos automáticamente cada 4 horas
                     sin necesidad de descargar ni subir archivos Excel manualmente.
                  </p>
               </div>
            </div>

            {/* Lista de conexiones detectadas */}
            <div className="space-y-3">
               <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                     <h4 className="text-xs font-bold uppercase tracking-wider text-[#55607A]">
                        Conexiones detectadas en Emisso
                     </h4>
                     {entityRut && (
                        <span className="text-[11px] font-mono font-bold text-[#0A1A3F] bg-[#EEF3FF] px-2.5 py-0.5 rounded-full">
                           RUT: {entityRut}
                        </span>
                     )}
                  </div>
                  <button
                     type="button"
                     onClick={() => fetchConnections()}
                     disabled={isFetching}
                     className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-xs font-bold text-[#1F6BFF] transition-colors cursor-pointer disabled:opacity-50"
                  >
                     <ArrowPathIcon className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                     <span>{isFetching ? 'Consultando...' : 'Actualizar lista'}</span>
                  </button>
               </div>

               {loading ? (
                  <div className="py-8 text-center text-xs font-semibold text-[#1F6BFF] flex items-center justify-center gap-2">
                     <ArrowPathIcon className="w-4 h-4 animate-spin" />
                     <span>Consultando conexiones seguras en Emisso...</span>
                  </div>
               ) : bankConnections.length === 0 ? (
                  <div className="p-5 bg-[#F8FAFF] rounded-2xl border border-[#E2EAFD] text-center text-xs text-[#55607A] space-y-1">
                     <p className="font-bold text-[#0A1A3F]">No se detectaron conexiones bancarias activas asociadas a este RUT.</p>
                     <p>Puedes conectar un banco a continuación.</p>
                  </div>
               ) : (
                  <div className="space-y-2.5">
                     {bankConnections.map((conn) => {
                        const isCurrentLinking = linkingId === conn.id;
                        const s = String(conn.status || '').toLowerCase().trim();
                        const isActive = ['activo', 'activa', 'active', 'ok', 'connected'].includes(s);

                        return (
                           <div
                              key={conn.id}
                              className="p-4 bg-white rounded-2xl border border-[#E2EAFD] flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-[#1F6BFF]/40 hover:bg-[#F8FAFF] transition-all"
                           >
                              <div className="min-w-0 space-y-1.5">
                                 <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-sm font-nunito text-[#0A1A3F]">{conn.name}</span>
                                    {isActive ? (
                                       <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
                                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                          Activa
                                       </span>
                                    ) : (
                                       <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EEF3FF] text-[#55607A]">
                                          <span className="h-1.5 w-1.5 rounded-full bg-[#8E9BB5]" />
                                          {conn.status || 'Inactiva'}
                                       </span>
                                    )}
                                    {conn.isLinked ? (
                                       <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EEF3FF] text-[#1F6BFF]">
                                          <span className="h-1.5 w-1.5 rounded-full bg-[#1F6BFF]" />
                                          Vinculada
                                       </span>
                                    ) : (
                                       <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F5F8FE] text-[#55607A] border border-[#E2EAFD]">
                                          No vinculada
                                       </span>
                                    )}
                                 </div>
                                 <div className="text-[11px] text-[#55607A] flex flex-wrap gap-x-3 gap-y-1 font-mono">
                                    <span>ID: <code className="bg-[#EEF3FF] text-[#0A1A3F] px-1.5 py-0.5 rounded text-[10px] font-bold">{conn.id}</code></span>
                                    <span>Cadencia: {conn.cadence || '4h'}</span>
                                    {conn.lastVerified && (
                                       <span>Verificada: {new Date(conn.lastVerified).toLocaleDateString()}</span>
                                    )}
                                 </div>
                              </div>

                              <div className="shrink-0 flex items-center gap-2">
                                 <button
                                    type="button"
                                    onClick={() => handleLink(conn)}
                                    disabled={isCurrentLinking || loading}
                                    className="px-4 py-2 rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white text-xs font-bold shadow-xs transition disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                                 >
                                    {isCurrentLinking ? (
                                       <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                       <LinkIcon className="w-3.5 h-3.5" />
                                    )}
                                    <span>{conn.isLinked ? 'Re-vincular cuentas' : 'Vincular cuentas'}</span>
                                 </button>
                              </div>
                           </div>
                        );
                     })}
                  </div>
               )}
            </div>

            {/* Aviso si la API key carece del scope de enlace */}
            {scopeNotice && (
               <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-800 space-y-1">
                  <p className="font-bold">Permiso adicional requerido para enlaces directos</p>
                  <p>
                     Tu API Key actual no tiene el permiso <code className="font-mono bg-amber-100 px-1.5 py-0.5 rounded">conexiones.enlace.crear</code>.
                     Para crear una conexión nueva, ingrésala directamente en tu panel de Emisso (
                     <a href="https://connect.emisso.ai" target="_blank" rel="noopener noreferrer" className="underline font-bold">
                        connect.emisso.ai
                     </a>
                     ). Una vez conectada, pulsa <strong>&quot;Actualizar lista&quot;</strong> arriba y podrás vincularla de inmediato.
                  </p>
               </div>
            )}

            {/* Conectar nuevo banco (Dropdown custom animado estilo Leins) */}
            <div className="pt-4 border-t border-[#EFF3FF] space-y-2.5">
               <h4 className="text-xs font-bold uppercase tracking-wider text-[#55607A]">
                  ¿Deseas conectar un nuevo banco?
               </h4>
               <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div ref={bankDropdownRef} className="relative flex-1">
                     <button
                        type="button"
                        onClick={() => setBankDropdownOpen((v) => !v)}
                        aria-haspopup="listbox"
                        aria-expanded={bankDropdownOpen}
                        className={`w-full h-10 flex items-center justify-between gap-2.5 rounded-full pl-2 pr-4 transition-all duration-200 cursor-pointer border ${
                           bankDropdownOpen
                              ? 'bg-white border-[#1F6BFF] ring-2 ring-[#1F6BFF]/15'
                              : 'bg-[#F5F8FE] hover:bg-[#EEF3FF] border-[#DCE6FF]'
                        }`}
                     >
                        <div className="flex items-center gap-2.5 min-w-0">
                           <div className="w-7 h-7 rounded-full bg-white border border-[#E2EAFD] flex items-center justify-center shrink-0">
                              <BuildingLibraryIcon className="w-3.5 h-3.5 text-[#1F6BFF]" />
                           </div>
                           <span className="text-xs font-bold text-[#0A1A3F] font-nunito truncate">
                              {selectedBank.name}
                           </span>
                        </div>
                        <ChevronDownIcon
                           className={`w-4 h-4 text-[#55607A] shrink-0 transition-transform duration-200 ${
                              bankDropdownOpen ? 'rotate-180 text-[#1F6BFF]' : ''
                           }`}
                        />
                     </button>

                     {/* Menú desplegable animado hacia arriba */}
                     <div
                        role="listbox"
                        aria-label="Bancos disponibles"
                        className={`absolute left-0 bottom-full mb-2 w-full rounded-2xl bg-white border border-[#E2EAFD] shadow-xl z-50 overflow-hidden transition-all duration-200 ease-out origin-bottom ${
                           bankDropdownOpen
                              ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
                              : 'opacity-0 scale-95 translate-y-2 pointer-events-none'
                        }`}
                     >
                        <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5 light-scrollbar">
                           {AVAILABLE_BANKS.map((bank) => {
                              const isSelected = bank.id === selectedSystem;
                              return (
                                 <button
                                    key={bank.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    onClick={() => {
                                       setSelectedSystem(bank.id);
                                       setBankDropdownOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                                       isSelected
                                          ? 'bg-[#EEF3FF] text-[#0A1A3F]'
                                          : 'hover:bg-[#F5F8FE] text-[#0A1A3F]'
                                    }`}
                                 >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                       <span
                                          className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-black font-nunito shrink-0 ${
                                             isSelected
                                                ? 'bg-[#1F6BFF] text-white'
                                                : 'bg-[#EEF3FF] text-[#1F6BFF]'
                                          }`}
                                       >
                                          {bank.short}
                                       </span>
                                       <span className="text-xs font-bold truncate font-nunito">{bank.name}</span>
                                    </div>
                                    {isSelected && (
                                       <span className="w-5 h-5 rounded-full bg-[#1F6BFF]/15 text-[#1F6BFF] flex items-center justify-center shrink-0">
                                          <CheckIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                                       </span>
                                    )}
                                 </button>
                              );
                           })}
                        </div>
                     </div>
                  </div>

                  <button
                     type="button"
                     onClick={handleCreateNewConnection}
                     disabled={creatingLink || loading}
                     className="h-10 px-5 rounded-full bg-[#0A1A3F] hover:bg-[#13285C] text-white text-xs font-bold shadow-xs transition disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                     {creatingLink && <ArrowPathIcon className="w-3.5 h-3.5 animate-spin" />}
                     <span>Conectar con Banco</span>
                  </button>
               </div>
            </div>

            {/* Footer */}
            <div className="flex justify-end pt-3 border-t border-[#EFF3FF]">
               <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 rounded-full text-xs font-bold text-[#55607A] hover:text-[#0A1A3F] hover:bg-[#EEF3FF] border border-[#E2EAFD] bg-white transition cursor-pointer"
               >
                  Cerrar
               </button>
            </div>
         </div>
      </Modal>
   );
}
