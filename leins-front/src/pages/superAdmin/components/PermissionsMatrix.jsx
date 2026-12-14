// leins-front/src/pages/superAdmin/components/PermissionsMatrix.jsx
import React, { useMemo, useState } from 'react';
import {
   PERMISSION_MODULES,
   PERMISSION_PRESETS,
   getPresetPermissions,
} from '../../../constants/permissions';
import {
   MagnifyingGlassIcon,
   SparklesIcon,
   ShieldCheckIcon,
   XMarkIcon,
} from '@heroicons/react/24/outline';
import {
   BancoIcon,
   IngresosIcon,
   EgresosIcon,
   ContabilidadIcon,
   EntidadesIcon,
   CandadoIcon,
} from '../../../components/icons/SidebarIcons';

const MODULE_ICONS = {
   bank_movements: BancoIcon,
   bank_accounts: BancoIcon,
   income_sales: IngresosIcon,
   income_receivables: IngresosIcon,
   expenses_purchases: EgresosIcon,
   expenses_honorarium: EgresosIcon,
   expenses_payables: EgresosIcon,
   accounting: ContabilidadIcon,
   entities: EntidadesIcon,
};

const BADGE_STYLES = {
   Crítico: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20',
   Peligro: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20',
   Emisso: 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-600/20',
   SII: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/20',
};

function isSamePermissions(a, b) {
   for (const [modKey, modDef] of Object.entries(PERMISSION_MODULES)) {
      for (const p of modDef.permissions) {
         if (Boolean(a?.[modKey]?.[p.key]) !== Boolean(b?.[modKey]?.[p.key])) {
            return false;
         }
      }
   }
   return true;
}

export default function PermissionsMatrix({ permissions, onChange, disabled = false }) {
   const [search, setSearch] = useState('');
   const [onlyActive, setOnlyActive] = useState(false);

   const { activeCount, totalCount } = useMemo(() => {
      let active = 0;
      let total = 0;
      for (const [modKey, modVal] of Object.entries(PERMISSION_MODULES)) {
         for (const p of modVal.permissions) {
            total++;
            if (permissions?.[modKey]?.[p.key]) active++;
         }
      }
      return { activeCount: active, totalCount: total };
   }, [permissions]);

   const activePresetKey = useMemo(() => {
      for (const preset of PERMISSION_PRESETS) {
         if (isSamePermissions(permissions, getPresetPermissions(preset.key))) {
            return preset.key;
         }
      }
      return 'CUSTOM';
   }, [permissions]);

   const progressPct = totalCount > 0 ? Math.round((activeCount / totalCount) * 100) : 0;

   const filteredModules = useMemo(() => {
      const q = search.trim().toLowerCase();
      return Object.entries(PERMISSION_MODULES)
         .map(([modKey, modDef]) => {
            const modMatches =
               !q ||
               modDef.label.toLowerCase().includes(q) ||
               modDef.description.toLowerCase().includes(q);

            const visiblePerms = modDef.permissions.filter((p) => {
               const isChecked = Boolean(permissions?.[modKey]?.[p.key]);
               if (onlyActive && !isChecked) return false;
               if (modMatches) return true;
               return (
                  p.label.toLowerCase().includes(q) ||
                  (p.badge && p.badge.toLowerCase().includes(q))
               );
            });

            return [modKey, modDef, visiblePerms];
         })
         .filter(([, , visiblePerms]) => visiblePerms.length > 0);
   }, [search, onlyActive, permissions]);

   const handleToggleSingle = (moduleKey, permKey) => {
      if (disabled) return;
      const current = Boolean(permissions?.[moduleKey]?.[permKey]);
      const nextMod = { ...(permissions?.[moduleKey] || {}), [permKey]: !current };
      onChange({ ...(permissions || {}), [moduleKey]: nextMod });
   };

   const handleToggleModuleAll = (moduleKey, value) => {
      if (disabled) return;
      const modDef = PERMISSION_MODULES[moduleKey];
      if (!modDef) return;
      const nextMod = { ...(permissions?.[moduleKey] || {}) };
      for (const p of modDef.permissions) {
         nextMod[p.key] = value;
      }
      onChange({ ...(permissions || {}), [moduleKey]: nextMod });
   };

   const handleApplyPreset = (presetKey) => {
      if (disabled) return;
      onChange(getPresetPermissions(presetKey));
   };

   return (
      <div className="space-y-4">
         {/* TOOLBAR SUPERIOR: RESUMEN, PROGRESO, PLANTILLAS Y BUSCADOR */}
         <div className="rounded-2xl border border-[#E2EAFD] bg-gradient-to-b from-[#F8FAFF] to-white p-4 sm:p-5 shadow-2xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
               {/* Título + Barra de progreso */}
               <div className="space-y-2 min-w-0">
                  <div className="flex items-center flex-wrap gap-2">
                     <div className="w-7 h-7 rounded-lg bg-[#1F6BFF]/10 text-[#1F6BFF] flex items-center justify-center shrink-0">
                        <ShieldCheckIcon className="w-4 h-4" />
                     </div>
                     <h3 className="text-sm font-extrabold font-nunito text-[#0A1A3F] tracking-tight">
                        Control de Acceso Granular
                     </h3>
                     <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#EFF3FF] text-[#1F6BFF] ring-1 ring-inset ring-[#1F6BFF]/20 tabular-nums">
                        {activeCount} / {totalCount} permisos
                     </span>
                     {activePresetKey === 'CUSTOM' && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200">
                           Personalizado
                        </span>
                     )}
                  </div>

                  {/* Barra de progreso */}
                  <div className="flex items-center gap-2.5 max-w-sm">
                     <div className="flex-1 h-1.5 rounded-full bg-[#E2EAFD] overflow-hidden">
                        <div
                           className="h-full rounded-full bg-[#1F6BFF] transition-all duration-300"
                           style={{ width: `${progressPct}%` }}
                        />
                     </div>
                     <span className="text-[11px] font-semibold text-[#55607A] tabular-nums w-8">
                        {progressPct}%
                     </span>
                  </div>
               </div>

               {/* Plantillas de acceso (Segmented Pills) */}
               <div className="flex flex-wrap items-center gap-1.5 bg-[#F1F5FD] p-1 rounded-xl border border-[#E2EAFD]">
                  <span className="text-[11px] font-semibold text-[#55607A] px-2 flex items-center gap-1">
                     <SparklesIcon className="w-3.5 h-3.5 text-[#1F6BFF]" />
                     <span className="hidden sm:inline">Perfil:</span>
                  </span>
                  {PERMISSION_PRESETS.map((preset) => {
                     const isActive = activePresetKey === preset.key;
                     return (
                        <button
                           key={preset.key}
                           type="button"
                           disabled={disabled}
                           onClick={() => handleApplyPreset(preset.key)}
                           title={preset.desc}
                           className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer disabled:opacity-50 ${
                              isActive
                                 ? 'bg-white text-[#1F6BFF] shadow-xs ring-1 ring-[#1F6BFF]/20'
                                 : 'text-[#55607A] hover:text-[#0A1A3F] hover:bg-white/60'
                           }`}
                        >
                           {preset.label}
                        </button>
                     );
                  })}
               </div>
            </div>

            {/* Buscador + Filtro rápido */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-3 border-t border-[#E2EAFD]/70">
               <div className="relative flex-1">
                  <MagnifyingGlassIcon className="w-4 h-4 text-[#55607A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                     type="text"
                     value={search}
                     onChange={(e) => setSearch(e.target.value)}
                     placeholder="Filtrar por módulo o permiso (ej. desconciliar, SII, contabilidad)..."
                     className="w-full pl-9 pr-8 py-2 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] placeholder-[#8A94A6] focus:outline-none focus:border-[#1F6BFF] focus:ring-2 focus:ring-[#1F6BFF]/10 transition"
                  />
                  {search && (
                     <button
                        type="button"
                        onClick={() => setSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A94A6] hover:text-[#0A1A3F] cursor-pointer"
                        aria-label="Limpiar búsqueda"
                     >
                        <XMarkIcon className="w-3.5 h-3.5" />
                     </button>
                  )}
               </div>

               <button
                  type="button"
                  onClick={() => setOnlyActive((v) => !v)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer shrink-0 flex items-center justify-center gap-1.5 ${
                     onlyActive
                        ? 'bg-[#EFF3FF] border-[#1F6BFF]/30 text-[#1F6BFF]'
                        : 'bg-white border-[#E2EAFD] text-[#55607A] hover:text-[#0A1A3F] hover:bg-[#F8FAFF]'
                  }`}
               >
                  <span
                     className={`w-1.5 h-1.5 rounded-full ${
                        onlyActive ? 'bg-[#1F6BFF]' : 'bg-[#CBD5E1]'
                     }`}
                  />
                  Solo activos
               </button>
            </div>
         </div>

         {/* REJILLA DE MÓDULOS */}
         {filteredModules.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D9E2EC] bg-[#FAFCFF] p-8 text-center">
               <p className="text-xs font-bold text-[#0A1A3F]">No hay permisos que coincidan con el filtro</p>
               <p className="text-[11px] text-[#55607A] mt-1">
                  Prueba limpiando el buscador o desactivando el filtro &ldquo;Solo activos&rdquo;.
               </p>
            </div>
         ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
               {filteredModules.map(([modKey, modDef, visiblePerms]) => {
                  const Icon = MODULE_ICONS[modKey] || CandadoIcon;
                  const modPerms = permissions?.[modKey] || {};
                  const modTotal = modDef.permissions.length;
                  const modActive = modDef.permissions.filter((p) => modPerms[p.key]).length;
                  const allActive = modActive === modTotal;
                  const someActive = modActive > 0 && !allActive;

                  return (
                     <div
                        key={modKey}
                        className={`rounded-2xl border bg-white overflow-hidden transition-all duration-200 flex flex-col ${
                           modActive > 0
                              ? 'border-[#DCE5FF] shadow-xs'
                              : 'border-[#E2EAFD]'
                        }`}
                     >
                        {/* HEADER DEL MÓDULO */}
                        <div className="flex items-center justify-between gap-3 px-4 py-3.5 bg-[#FAFCFF] border-b border-[#E2EAFD]/80">
                           <div className="flex items-center gap-3 min-w-0">
                              <div
                                 className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                                    modActive > 0
                                       ? 'bg-[#EFF3FF] text-[#1F6BFF]'
                                       : 'bg-slate-100 text-[#55607A]'
                                 }`}
                              >
                                 <Icon className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                 <div className="flex items-center gap-2">
                                    <h4 className="text-xs sm:text-sm font-extrabold font-nunito text-[#0A1A3F] truncate">
                                       {modDef.label}
                                    </h4>
                                    <span
                                       className={`text-[10px] font-bold px-2 py-0.5 rounded-full tabular-nums shrink-0 ${
                                          allActive
                                             ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20'
                                             : someActive
                                             ? 'bg-[#EFF3FF] text-[#1F6BFF]'
                                             : 'bg-slate-100 text-slate-500'
                                       }`}
                                    >
                                       {modActive}/{modTotal}
                                    </span>
                                 </div>
                                 <p className="text-[11px] text-[#55607A] truncate mt-0.5">
                                    {modDef.description}
                                 </p>
                              </div>
                           </div>

                           <button
                              type="button"
                              disabled={disabled}
                              onClick={() => handleToggleModuleAll(modKey, !allActive)}
                              className={`text-[11px] font-bold px-2.5 py-1 rounded-lg transition cursor-pointer shrink-0 disabled:opacity-50 ${
                                 allActive
                                    ? 'text-[#E5484D] hover:bg-rose-50'
                                    : 'text-[#1F6BFF] hover:bg-[#EFF3FF]'
                              }`}
                           >
                              {allActive ? 'Quitar todo' : 'Activar todo'}
                           </button>
                        </div>

                        {/* LISTA LIMPIA DE PERMISOS */}
                        <div className="divide-y divide-[#F1F5FD]">
                           {visiblePerms.map((p) => {
                              const isChecked = Boolean(modPerms[p.key]);
                              const badgeClass =
                                 BADGE_STYLES[p.badge] ||
                                 'bg-[#EFF3FF] text-[#1F6BFF] ring-1 ring-inset ring-[#1F6BFF]/20';

                              return (
                                 <button
                                    key={p.key}
                                    type="button"
                                    role="switch"
                                    aria-checked={isChecked}
                                    disabled={disabled}
                                    onClick={() => handleToggleSingle(modKey, p.key)}
                                    className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed ${
                                       isChecked
                                          ? 'bg-[#F8FAFF]/90 hover:bg-[#F0F5FF]'
                                          : 'bg-white hover:bg-[#FAFCFF]'
                                    }`}
                                 >
                                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                       <span
                                          className={`text-xs transition-colors ${
                                             isChecked
                                                ? 'text-[#0A1A3F] font-semibold'
                                                : 'text-[#55607A] font-medium'
                                          }`}
                                       >
                                          {p.label}
                                       </span>
                                       {p.badge && (
                                          <span
                                             className={`text-[10px] px-2 py-0.5 rounded-full font-semibold tracking-tight shrink-0 ${badgeClass}`}
                                          >
                                             {p.badge}
                                          </span>
                                       )}
                                    </div>

                                    {/* SWITCH */}
                                    <span
                                       className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ease-in-out ${
                                          isChecked ? 'bg-[#1F6BFF]' : 'bg-[#D1D5DB]'
                                       }`}
                                    >
                                       <span
                                          className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform duration-200 ease-in-out ${
                                             isChecked ? 'translate-x-4' : 'translate-x-0'
                                          }`}
                                       />
                                    </span>
                                 </button>
                              );
                           })}
                        </div>
                     </div>
                  );
               })}
            </div>
         )}
      </div>
   );
}
