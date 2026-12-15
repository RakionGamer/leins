import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEntity } from '../context/EntityContext';
import { useEntities } from '../hooks/useEntities';
import { EntidadesIcon, AbajoIcon } from './icons/SidebarIcons';
import { CheckIcon, MagnifyingGlassIcon, XMarkIcon } from '@heroicons/react/24/outline';

export default function SelectEntity({ className = '' }) {
   const { entity, entityId, setEntity } = useEntity();
   const { entities: items, loading } = useEntities({ limit: 200, activeOnly: true, assignedAdminOnly: true });
   const didAutoSelect = useRef(false);

   const [isOpen, setIsOpen] = useState(false);
   const [search, setSearch] = useState('');
   const containerRef = useRef(null);
   const searchInputRef = useRef(null);

   const clearSelection = useCallback(() => {
      setEntity(null);
      try { localStorage.removeItem('entityId'); } catch {}
      const url = new URL(window.location.href);
      url.searchParams.delete('entityId');
      window.history.replaceState({}, '', url);
   }, [setEntity]);

   const applySelection = useCallback((chosen) => {
      if (!chosen?.id || Number(chosen.id) === Number(entityId)) return;

      const nextEntity = {
         id: Number(chosen.id),
         name: chosen.name || chosen.legal_name || `Entidad ${chosen.id}`,
         rut: chosen.rut || chosen.tax_id || '',
         permissions: chosen.permissions || null,
      };

      setEntity(nextEntity);
      localStorage.setItem('entityId', String(nextEntity.id));
      const url = new URL(window.location.href);
      url.searchParams.set('entityId', String(nextEntity.id));
      window.history.replaceState({}, '', url);
   }, [entityId, setEntity]);

   const handleSelect = (chosen) => {
      applySelection(chosen);
      setIsOpen(false);
      setSearch('');
   };

   useEffect(() => {
      if (loading) return;

      if (items.length === 0) {
         didAutoSelect.current = false;
         if (entityId) clearSelection();
         return;
      }

      if (entityId) {
         const current = items.find((item) => Number(item.id) === Number(entityId));
         if (!current) {
            didAutoSelect.current = false;
            clearSelection();
            return;
         }

         if (!entity?.name || !entity?.permissions) {
            setEntity({
               id: Number(current.id),
               name: current.name || current.legal_name || `Entidad ${current.id}`,
               rut: current.rut || current.tax_id || '',
               permissions: current.permissions || null,
            });
         }
         return;
      }

      if (!didAutoSelect.current) {
         didAutoSelect.current = true;
         applySelection(items[0]);
      }
   }, [items, loading, entityId, entity?.name, entity?.permissions, clearSelection, applySelection, setEntity]);

   // Cerrar al hacer click fuera o presionar Escape
   useEffect(() => {
      if (!isOpen) return undefined;
      const handleOutside = (e) => {
         if (containerRef.current && !containerRef.current.contains(e.target)) {
            setIsOpen(false);
         }
      };
      const handleEsc = (e) => {
         if (e.key === 'Escape') setIsOpen(false);
      };
      document.addEventListener('mousedown', handleOutside);
      window.addEventListener('keydown', handleEsc);
      return () => {
         document.removeEventListener('mousedown', handleOutside);
         window.removeEventListener('keydown', handleEsc);
      };
   }, [isOpen]);

   useEffect(() => {
      if (isOpen) {
         const t = setTimeout(() => searchInputRef.current?.focus(), 60);
         return () => clearTimeout(t);
      }
      setSearch('');
   }, [isOpen]);

   const filteredItems = useMemo(() => {
      const q = search.trim().toLowerCase();
      if (!q) return items;
      return items.filter((it) => {
         const name = String(it.name || it.legal_name || '').toLowerCase();
         const rut = String(it.rut || it.tax_id || '').toLowerCase();
         return name.includes(q) || rut.includes(q);
      });
   }, [items, search]);

   if (loading || items.length === 0) {
      return null;
   }

   const selectedItem = items.find((item) => Number(item.id) === Number(entityId)) || items[0] || null;

   return (
      <div ref={containerRef} className={`relative ${className}`}>
         {/* Trigger píldora cápsula */}
         <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            aria-label="Seleccionar entidad"
            className={`flex items-center gap-2.5 rounded-full pl-1.5 pr-4 h-11 transition-all duration-200 cursor-pointer group shadow-xs border ${
               isOpen
                  ? 'bg-[#E2EAFD] border-[#1F6BFF]/40 ring-2 ring-[#1F6BFF]/15 dark:bg-[#132856] dark:border-[#1F6BFF]/50'
                  : 'bg-[#EEF3FF] hover:bg-[#E2EAFD] border-transparent dark:bg-[#0E1F45] dark:hover:bg-[#132856] dark:border-[#1B315E]'
            }`}
         >
            {/* Círculo blanco con ícono de entidad oficial */}
            <div className="bg-white dark:bg-[#152D63] rounded-full w-8 h-8 flex items-center justify-center shadow-xs shrink-0 transition-transform duration-200 group-hover:scale-105">
               <EntidadesIcon className="w-4 h-4 text-[#0A1A3F] dark:text-white" />
            </div>

            {/* Textos: ENTIDAD / Nombre · RUT */}
            <div className="flex flex-col text-left leading-tight min-w-0 pr-1">
               <span className="text-[10px] font-bold uppercase tracking-wider text-[#55607A] dark:text-[#8DA2CC] font-nunito">
                  ENTIDAD
               </span>
               <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-xs font-bold text-[#0A1A3F] dark:text-white font-nunito truncate max-w-[140px] sm:max-w-[200px] md:max-w-[260px]">
                     {selectedItem ? (selectedItem.name || selectedItem.legal_name || `Entidad ${selectedItem.id}`) : 'Seleccionar entidad'}
                     {selectedItem?.rut ? ` · ${selectedItem.rut}` : ''}
                  </span>
                  <AbajoIcon
                     className={`w-3.5 h-3.5 text-[#0A1A3F] dark:text-[#8DA2CC] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#1F6BFF]' : 'group-hover:translate-y-0.5'
                     }`}
                  />
               </div>
            </div>
         </button>

         {/* Dropdown animado */}
         <div
            role="listbox"
            aria-label="Lista de entidades"
            className={`absolute left-0 mt-2 w-80 sm:w-96 rounded-2xl bg-white dark:bg-[#0B1736] border border-[#E2EAFD] dark:border-[#1B315E] shadow-xl z-50 overflow-hidden transition-all duration-200 ease-out origin-top-left ${
               isOpen
                  ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
                  : 'opacity-0 scale-95 -translate-y-2 pointer-events-none'
            }`}
         >
            {/* Cabecera con buscador */}
            <div className="p-3 border-b border-[#EFF3FF] dark:border-[#15254A] bg-[#F8FAFF] dark:bg-[#0E1F45]/60">
               <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#55607A] dark:text-[#8DA2CC] font-nunito">
                     Cambiar de empresa ({items.length})
                  </span>
               </div>
               <div className="relative flex items-center">
                  <MagnifyingGlassIcon className="w-4 h-4 text-[#8D97AE] absolute left-3 pointer-events-none" />
                  <input
                     ref={searchInputRef}
                     type="text"
                     value={search}
                     onChange={(e) => setSearch(e.target.value)}
                     placeholder="Buscar por nombre o RUT..."
                     className="w-full h-9 pl-9 pr-8 text-xs rounded-xl border border-[#DCE6FF] dark:border-[#213970] bg-white dark:bg-[#071128] text-[#0A1A3F] dark:text-white placeholder-[#8D97AE] focus:outline-none focus:border-[#1F6BFF] transition-colors"
                  />
                  {search && (
                     <button
                        type="button"
                        onClick={() => setSearch('')}
                        className="absolute right-2.5 p-0.5 text-[#8D97AE] hover:text-[#0A1A3F] dark:hover:text-white cursor-pointer"
                     >
                        <XMarkIcon className="w-3.5 h-3.5" />
                     </button>
                  )}
               </div>
            </div>

            {/* Lista de entidades */}
            <div className="max-h-48 overflow-y-auto p-1.5 space-y-0.5 sidebar-scrollbar">
               {filteredItems.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#8E9BB5] italic">
                     No se encontraron entidades para &quot;{search}&quot;
                  </div>
               ) : (
                  filteredItems.map((item) => {
                     const name = item.name || item.legal_name || `Entidad ${item.id}`;
                     const rut = item.rut || item.tax_id || '';
                     const isSelected = Number(item.id) === Number(selectedItem?.id);
                     const initial = name.trim().charAt(0).toUpperCase() || 'E';

                     return (
                        <button
                           key={item.id}
                           type="button"
                           role="option"
                           aria-selected={isSelected}
                           onClick={() => handleSelect(item)}
                           className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-all duration-150 cursor-pointer ${
                              isSelected
                                 ? 'bg-[#EEF3FF] dark:bg-[#152D63] text-[#0A1A3F] dark:text-white'
                                 : 'hover:bg-[#F5F8FE] dark:hover:bg-[#11234E] text-[#0A1A3F] dark:text-slate-200'
                           }`}
                        >
                           <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                 className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black font-nunito shrink-0 transition-colors ${
                                    isSelected
                                       ? 'bg-[#1F6BFF] text-white shadow-xs'
                                       : 'bg-[#EEF3FF] dark:bg-[#142754] text-[#1F6BFF] dark:text-[#8DA2CC]'
                                 }`}
                              >
                                 {initial}
                              </div>
                              <div className="min-w-0">
                                 <div className="text-xs font-bold truncate font-nunito">{name}</div>
                                 {rut && (
                                    <div className="text-[11px] font-mono text-[#55607A] dark:text-[#8DA2CC] truncate">
                                       {rut}
                                    </div>
                                 )}
                              </div>
                           </div>

                           {isSelected && (
                              <span className="w-5 h-5 rounded-full bg-[#1F6BFF]/15 text-[#1F6BFF] flex items-center justify-center shrink-0">
                                 <CheckIcon className="w-3.5 h-3.5 stroke-[2.5]" />
                              </span>
                           )}
                        </button>
                     );
                  })
               )}
            </div>
         </div>
      </div>
   );
}
