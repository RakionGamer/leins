import { useState, useEffect, useMemo, useCallback } from 'react';
import { useEntityRequired } from '../../hooks/useEntityRequired';
import EntityRequiredNotice from '../../components/EntityRequiredNotice';
import Modal from '../../components/Modal';
import CostCentersModal from '../../components/accounting/CostCentersModal';
import CustomSelect from '../../components/accounting/CustomSelect';
import CostCenterSelect from '../../components/accounting/CostCenterSelect';
import AccountSelect from '../../components/accounting/AccountSelect';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../components/Toaster';
import {
   getAccounts,
   createAccount,
   updateAccount,
   deleteAccount,
   seedDefaultPlan,
   getCostCenters,
} from '../../services/accountingApi';
import {
   BookOpenIcon,
   SparklesIcon,
   MagnifyingGlassIcon,
   TagIcon,
   LockClosedIcon,
   InformationCircleIcon,
   ChevronDownIcon,
} from '@heroicons/react/24/outline';
import {
   FiltroIcon,
   SincronizarIcon,
   DocumentoIcon,
   GraficoIcon,
   ContabilidadIcon,
   MasIcon,
   EditarIcon,
   EliminarIcon,
} from '../../components/icons/SidebarIcons';

const ctrl = 'w-full h-10 px-3 text-xs rounded-xl border border-[#E2EAFD] bg-white text-[#0A1A3F] placeholder-[#8E9BB5] focus:outline-none focus:border-[#1F6BFF] transition';
const selectCtrl = ctrl + ' appearance-none cursor-pointer';
const btnCtrl = 'rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-4 py-2 transition-colors flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer';

function Pill({ children, colorClass = "bg-[#EFF3FF] text-[#1F6BFF]" }) {
   return <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${colorClass}`}>{children}</span>;
}

const TYPE_BADGES = {
   ACTIVO: 'bg-[#E8F8F0] text-[#0D7A4E]',
   PASIVO: 'bg-[#FFF6E5] text-[#B86E00]',
   PATRIMONIO: 'bg-[#F3E8FF] text-[#7E22CE]',
   INGRESOS: 'bg-[#EFF3FF] text-[#1F6BFF]',
   COSTOS: 'bg-[#FFEDD5] text-[#C2410C]',
   GASTOS: 'bg-[#F1F5F9] text-[#475569]',
};

function AccountsSummary({ accounts }) {
   const counts = useMemo(() => {
      const res = { total: accounts.length, activo: 0, pasivo: 0, patrimonio: 0, ingresos: 0, gastos: 0 };
      for (const a of accounts) {
         if (a.type === 'ACTIVO') res.activo++;
         else if (a.type === 'PASIVO') res.pasivo++;
         else if (a.type === 'PATRIMONIO') res.patrimonio++;
         else if (a.type === 'INGRESOS') res.ingresos++;
         else res.gastos++;
      }
      return res;
   }, [accounts]);

   return (
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] text-[#1F6BFF] flex items-center justify-center shrink-0">
               <DocumentoIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Total Cuentas</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{counts.total}</div>
            </div>
         </div>
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#E8F8F0] text-[#0D7A4E] flex items-center justify-center shrink-0">
               <ContabilidadIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Activos</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{counts.activo}</div>
            </div>
         </div>
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#FFF6E5] text-[#B86E00] flex items-center justify-center shrink-0">
               <GraficoIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Pasivo / Patr.</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{counts.pasivo + counts.patrimonio}</div>
            </div>
         </div>
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] text-[#1F6BFF] flex items-center justify-center shrink-0">
               <TagIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Ingresos</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{counts.ingresos}</div>
            </div>
         </div>
         <div className="col-span-2 lg:col-span-1 bg-[#1F6BFF] text-white rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
            <div className="h-10 w-10 rounded-full bg-white/20 flex items-center justify-center text-white shrink-0">
               <BookOpenIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-white/85 font-medium">Gastos y Costos</div>
               <div className="text-xl font-black font-nunito text-white tabular-nums mt-0.5">{counts.gastos}</div>
            </div>
         </div>
      </div>
   );
}

const pad2 = (n) => String(n).padStart(2, '0');

// Cuenta mayor: siguiente primer segmento del tipo, resto en 00 (63.xx.xx -> 64.00.00)
function suggestMajorCode(type, accounts) {
   const base = { ACTIVO: 10, PASIVO: 20, PATRIMONIO: 30, INGRESOS: 40, COSTOS: 50, GASTOS: 60 }[type];
   const firsts = accounts
      .filter(a => a.type === type)
      .map(a => parseInt(String(a.code).split('.')[0], 10))
      .filter(n => !isNaN(n));
   if (firsts.length === 0) return base ? `${base}.00.00` : '';
   return `${pad2(Math.max(...firsts) + 1)}.00.00`;
}

// Cuenta auxiliar: hijo siguiente de la cuenta padre elegida
function suggestChildCode(parentCode, accounts) {
   const [p0, p1] = String(parentCode).split('.');
   const siblings = accounts.map(a => String(a.code).split('.')).filter(p => p[0] === p0);
   if (p1 === '00') {
      // Padre mayor -> subgrupo XX.YY.00 (de 1 en 1)
      const nums = siblings.filter(p => p[1] !== '00').map(p => parseInt(p[1], 10)).filter(n => !isNaN(n));
      return `${p0}.${pad2((nums.length ? Math.max(...nums) : 0) + 1)}.00`;
   }
   // Padre subgrupo -> detalle XX.YY.ZZ (de 10 en 10)
   const nums = siblings.filter(p => p[1] === p1 && p[2] !== '00').map(p => parseInt(p[2], 10)).filter(n => !isNaN(n));
   const next = nums.length ? Math.floor(Math.max(...nums) / 10) * 10 + 10 : 10;
   return `${p0}.${p1}.${pad2(next)}`;
}

export default function AccountingAccounts() {
   const { isClient, role } = useAuth();
   const { entityId, ready, permissions } = useEntityRequired();
   const isAdmin = !isClient && (role === 'super_admin' || role === 'admin' || permissions?.is_admin === true || permissions?.can_update !== false);

   const [accounts, setAccounts] = useState([]);
   const [loading, setLoading] = useState(true);
   const [err, setErr] = useState(null);

   const [search, setSearch] = useState('');
   const [filterType, setFilterType] = useState('');

   const [modalOpen, setModalOpen] = useState(false);
   const [ccManagerOpen, setCcManagerOpen] = useState(false);
   const [costCenters, setCostCenters] = useState([]);
   const [editingAccount, setEditingAccount] = useState(null);

   const [formData, setFormData] = useState({
      code: '',
      name: '',
      type: 'GASTOS',
      nature: 'DEUDORA',
      cost_center_requirement: 'NONE',
      default_cost_center: '',
      require_rut: false,
      require_reference: false,
      is_auxiliary: false,
      is_title: false,
      is_active: true,
   });
   const [submitting, setSubmitting] = useState(false);
   const [accountKind, setAccountKind] = useState('AUXILIAR');
   const [parentCode, setParentCode] = useState('');

   const loadAccounts = useCallback(async () => {
      if (!entityId) return;
      setLoading(true);
      setErr(null);
      try {
         const data = await getAccounts({ entityId, type: filterType, q: search });
         setAccounts(Array.isArray(data) ? data : []);
         getCostCenters({ entityId }).then(cc => setCostCenters(Array.isArray(cc) ? cc : [])).catch(() => {});
      } catch (e) {
         setErr(e.message || 'Error al cargar plan de cuentas');
      } finally {
         setLoading(false);
      }
   }, [entityId, filterType, search]);

   useEffect(() => {
      if (ready && entityId) {
         loadAccounts();
      }
   }, [ready, entityId, loadAccounts]);

   const handleSeed = async () => {
      let force = false;
      if (accounts.length > 0) {
         const confirmReset = window.confirm(
            `Esta entidad ya cuenta con ${accounts.length} cuentas registradas (de pruebas o configuraciones anteriores).\n\n¿Deseas restablecer y cargar el Plan Base oficial de 180 cuentas?\n\n(Nota: Solo se restablecerá si la empresa no posee asientos contables registrados).`
         );
         if (!confirmReset) return;
         force = true;
      }

      setLoading(true);
      setErr(null);
      try {
         const res = await seedDefaultPlan({ entityId, force });
         toast.success(res.created ? `Se crearon ${res.created} cuentas base correctamente.` : 'El plan de cuentas base ya está listo.');
         await loadAccounts();
      } catch (e) {
         setErr(e.message || 'No se pudo poblar el plan de cuentas');
         toast.error(e.message || 'Error al restablecer plan de cuentas');
         setLoading(false);
      }
   };

   // Calcula código y casillas según el tipo de cuenta (mayor/auxiliar) y la cuenta padre
   const computeKindFields = (type, kind, parent) => {
      if (kind === 'MAYOR') {
         return { code: suggestMajorCode(type, accounts), is_title: true, is_auxiliary: false };
      }
      if (!parent) {
         return { code: getSuggestedCode(type, accounts), is_title: false, is_auxiliary: true };
      }
      const isSubgroup = parent.endsWith('.00.00');
      return {
         code: suggestChildCode(parent, accounts),
         is_title: isSubgroup,
         is_auxiliary: !isSubgroup,
      };
   };

   // Cuentas que pueden ser padre: terminan en .00 (XX.00.00 o XX.YY.00) del mismo tipo
   const parentOptions = useMemo(() => (
      accounts
         .filter(a => a.type === formData.type && String(a.code).endsWith('.00'))
         .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
   ), [accounts, formData.type]);

   const applyKind = (kind, parent = '') => {
      setAccountKind(kind);
      setParentCode(parent);
      setFormData(prev => ({ ...prev, ...computeKindFields(prev.type, kind, parent) }));
   };

   const openCreateModal = () => {
      setEditingAccount(null);
      setAccountKind('AUXILIAR');
      setParentCode('');
      const initialType = 'GASTOS';
      const initialNature = 'DEUDORA';
      setFormData({
         code: getSuggestedCode(initialType, accounts),
         name: '',
         type: initialType,
         nature: initialNature,
         cost_center_requirement: 'NONE',
         default_cost_center: '',
         require_rut: false,
         require_reference: false,
         is_auxiliary: false,
         is_title: false,
         is_active: true,
         ...computeKindFields(initialType, 'AUXILIAR', ''),
      });
      setModalOpen(true);
   };

   const getSuggestedCode = (type, currentAccounts) => {
      const accountsOfType = currentAccounts.filter(a => a.type === type);
      if (accountsOfType.length === 0) {
         if (type === 'ACTIVO') return '10.00.00';
         if (type === 'PASIVO') return '20.00.00';
         if (type === 'PATRIMONIO') return '30.00.00';
         if (type === 'INGRESOS') return '40.00.00';
         if (type === 'COSTOS') return '50.00.00';
         if (type === 'GASTOS') return '60.00.00';
         return '';
      }
      accountsOfType.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
      const lastCode = accountsOfType[accountsOfType.length - 1].code;
      const parts = lastCode.split('.');
      const lastNum = parseInt(parts[parts.length - 1], 10);
      if (!isNaN(lastNum)) {
         // Si tiene ceros a la izquierda (ej: 00), mantenemos el padding si es necesario
         const isPadded = parts[parts.length - 1].length > 1 && parts[parts.length - 1].startsWith('0');
         let nextNum = lastNum + 10;

         // Si al sumar 10 nos pasamos a un número redondo como 100, no lo recortamos pero tampoco obligamos padding
         let nextStr = nextNum.toString();
         if (isPadded && nextStr.length < parts[parts.length - 1].length) {
            nextStr = nextStr.padStart(parts[parts.length - 1].length, '0');
         }

         parts[parts.length - 1] = nextStr;
         return parts.join('.');
      }
      return lastCode + '.10';
   };

   const openEditModal = (acc) => {
      setEditingAccount(acc);
      setFormData({
         code: acc.code,
         name: acc.name,
         type: acc.type,
         nature: acc.nature,
         cost_center_requirement: acc.cost_center_requirement || 'NONE',
         default_cost_center: acc.default_cost_center || '',
         require_rut: !!acc.require_rut,
         require_reference: !!acc.require_reference,
         is_auxiliary: !!acc.is_auxiliary,
         is_title: !!acc.is_title,
         is_active: acc.is_active !== false,
      });
      setModalOpen(true);
   };

   const handleSubmit = async (e) => {
      e.preventDefault();
      setSubmitting(true);
      setErr(null);
      try {
         if (editingAccount) {
            await updateAccount(
               editingAccount.id,
               {
                  entityId,
                  name: formData.name,
                  type: formData.type,
                  nature: formData.nature,
                  cost_center_requirement: formData.cost_center_requirement,
                  default_cost_center: formData.cost_center_requirement === 'NONE' ? null : (formData.default_cost_center || null),
                  require_rut: formData.require_rut,
                  require_reference: formData.require_reference,
                  is_auxiliary: formData.is_auxiliary,
                  is_title: formData.is_title,
                  is_active: formData.is_active,
               },
               { entityId }
            );
            toast.success('Cuenta actualizada correctamente');
         } else {
            await createAccount({
               entityId,
               ...formData,
               default_cost_center: formData.cost_center_requirement === 'NONE' ? null : (formData.default_cost_center || null),
            });
            toast.success('Cuenta creada correctamente');
         }
         setModalOpen(false);
         loadAccounts();
      } catch (e) {
         setErr(e.message || 'Error al guardar la cuenta');
      } finally {
         setSubmitting(false);
      }
   };

   const handleDelete = async (acc) => {
      if (!isAdmin) {
         toast.error('Solo los administradores pueden eliminar cuentas contables.');
         return;
      }
      if (Number(acc.movements_count || 0) > 0) {
         toast.error(`No se puede eliminar la cuenta ${acc.code}: posee ${acc.movements_count} movimiento(s) contable(s) registrado(s).`);
         return;
      }
      if (!window.confirm(`¿Seguro que deseas eliminar la cuenta ${acc.code} - ${acc.name}?`)) return;
      setLoading(true);
      setErr(null);
      try {
         await deleteAccount(acc.id, entityId);
         toast.success('Cuenta eliminada correctamente');
         loadAccounts();
      } catch (e) {
         setErr(e.message || 'Error al eliminar cuenta');
         setLoading(false);
      }
   };

   const handleClearFilters = () => {
      setSearch('');
      setFilterType('');
   };

   const groupedAccounts = useMemo(() => {
      const groups = {
         ACTIVO: [],
         PASIVO: [],
         PATRIMONIO: [],
         INGRESOS: [],
         COSTOS: [],
         GASTOS: [],
      };
      accounts.forEach((acc) => {
         if (groups[acc.type]) groups[acc.type].push(acc);
         else groups.GASTOS.push(acc);
      });
      Object.values(groups).forEach(list => list.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })));
      return groups;
   }, [accounts]);

   if (!ready) return <EntityRequiredNotice />;

   return (
      <div className="space-y-6 text-[#0A1A3F] font-sans">
         {/* Breadcrumb & Header */}
         <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
               <div className="flex items-center gap-1.5 text-xs text-[#8E9BB5] font-medium mb-1">
                  <span>Contabilidad</span>
                  <span>&gt;</span>
                  <span className="text-[#0A1A3F]">Plan de cuentas</span>
               </div>
               <h1 className="text-3xl font-black font-nunito text-[#0A1A3F] tracking-tight">Plan de Cuentas Contables</h1>
               <p className="text-xs text-[#55607A] font-normal mt-1">
                  Estructura general de cuentas y clasificación para la contabilidad de la empresa.
               </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
               <button
                  onClick={handleSeed}
                  disabled={loading}
                  className={btnCtrl}
                  title="Cargar plan de cuentas base estándar"
               >
                  <SparklesIcon className="w-4 h-4 text-[#1F6BFF]" />
                  <span className="hidden sm:inline">Cargar Plan Base</span>
               </button>
               <button
                  onClick={() => setCcManagerOpen(true)}
                  className={btnCtrl}
                  title="Administrar Centros de Costo de la sociedad"
               >
                  <TagIcon className="w-4 h-4 text-[#1F6BFF]" />
                  <span className="hidden sm:inline">Centros de Costo</span>
               </button>
               {isAdmin && (
                  <button
                     onClick={openCreateModal}
                     className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-5 py-2 transition-colors flex items-center gap-1.5 shadow-sm whitespace-nowrap cursor-pointer"
                     title="Crear nueva cuenta contable"
                  >
                     <MasIcon className="w-4 h-4" />
                     <span>Crear Cuenta</span>
                  </button>
               )}
            </div>
         </div>

         {/* Filter Card */}
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
               <div className="flex items-center gap-2 text-xs font-bold text-[#0A1A3F]">
                  <FiltroIcon className="w-4 h-4 text-[#1F6BFF]" /> Filtros de búsqueda
               </div>
               <button
                  onClick={handleClearFilters}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#55607A] hover:text-[#1F6BFF] transition-colors disabled:opacity-50 cursor-pointer"
               >
                  <SincronizarIcon className="w-3.5 h-3.5" /> Limpiar filtros
               </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
               <div className="space-y-1.5 md:col-span-8">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Buscar Cuenta</label>
                  <div className="relative">
                     <MagnifyingGlassIcon className="w-4 h-4 absolute left-3 top-3 text-[#8E9BB5]" />
                     <input
                        type="text"
                        placeholder="Buscar por código o nombre de cuenta..."
                        className={`${ctrl} pl-9`}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                     />
                  </div>
               </div>
               <div className="space-y-1.5 md:col-span-4">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Tipo de Cuenta</label>
                  <div className="relative">
                     <select className={`${selectCtrl} pr-8`} value={filterType} onChange={(e) => setFilterType(e.target.value)}>
                        <option value="">Todos los tipos</option>
                        <option value="ACTIVO">1 ACTIVO</option>
                        <option value="PASIVO">2 PASIVO</option>
                        <option value="PATRIMONIO">3 PATRIMONIO</option>
                        <option value="INGRESOS">4 INGRESOS</option>
                        <option value="COSTOS">5 COSTOS</option>
                        <option value="GASTOS">6 GASTOS</option>
                     </select>
                     <ChevronDownIcon className="w-4 h-4 text-[#8E9BB5] absolute right-3 top-3 pointer-events-none" />
                  </div>
               </div>
            </div>
         </div>

         {/* Summary Cards */}
         <AccountsSummary accounts={accounts} />

         {/* Error Notice */}
         {err && (
            <div className="p-4 bg-[#FEE2E2] text-[#B91C1C] rounded-2xl border border-[#FECACA] text-xs font-semibold">
               Error: {err}
            </div>
         )}

         {/* Content / Grouped Accounts */}
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-6 shadow-xs space-y-6">
            {loading ? (
               <div className="p-10 text-center text-[#1F6BFF] text-xs font-bold animate-pulse flex items-center justify-center gap-2">
                  <SincronizarIcon className="w-4 h-4 animate-spin text-[#1F6BFF]" /> Cargando plan de cuentas...
               </div>
            ) : accounts.length === 0 ? (
               <div className="p-10 text-center text-[#55607A]">
                  <BookOpenIcon className="w-12 h-12 mx-auto text-[#8E9BB5]/50 mb-3" />
                  <p className="text-base font-black font-nunito text-[#0A1A3F]">No hay cuentas contables registradas</p>
                  <p className="text-xs text-[#55607A] mt-1 mb-5">Puedes cargar la plantilla estándar o crear una cuenta manualmente.</p>
                  <button
                     onClick={handleSeed}
                     className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-5 py-2.5 shadow-sm transition cursor-pointer"
                  >
                     Cargar Plan Base Ahora
                  </button>
               </div>
            ) : (
               Object.entries(groupedAccounts).map(([type, accList]) => {
                  if (accList.length === 0 && filterType && filterType !== type) return null;
                  return (
                     <div key={type} className="space-y-3">
                        <div className="flex items-center justify-between pb-2 border-b border-[#E2EAFD]">
                           <h3 className="text-sm font-black font-nunito text-[#0A1A3F] flex items-center gap-2.5">
                              <Pill colorClass={TYPE_BADGES[type]}>{type}</Pill>
                              <span className="text-xs text-[#8E9BB5] font-medium">({accList.length} cuentas)</span>
                           </h3>
                        </div>

                        {accList.length === 0 ? (
                           <p className="text-xs text-[#8E9BB5] italic pl-1">Sin cuentas registradas en esta categoría.</p>
                        ) : (
                           <div className="overflow-x-auto rounded-xl border border-[#E2EAFD]">
                              <table className="min-w-full text-xs text-left">
                                 <thead className="bg-[#F8FAFF] border-b border-[#E2EAFD] text-[#55607A] font-bold">
                                    <tr>
                                       <th className="py-3 px-4">Código</th>
                                       <th className="py-3 px-4">Nombre Cuenta</th>
                                       <th className="py-3 px-4">Naturaleza</th>
                                       <th className="py-3 px-4">Atributos</th>
                                       <th className="py-3 px-4 text-center">Acciones</th>
                                    </tr>
                                 </thead>
                                 <tbody className="divide-y divide-[#EFF3FF]">
                                    {accList.map((acc) => {
                                       const level = String(acc.code).endsWith('.00.00') ? 0 : String(acc.code).endsWith('.00') ? 1 : 2;
                                       return (
                                          <tr key={acc.id} className={`hover:bg-[#F8FAFF] transition-colors group ${level === 0 ? 'bg-[#F8FAFF]/70 border-t border-[#E2EAFD]' : ''}`}>
                                             <td className="py-3 px-4 font-mono text-[#0A1A3F]">
                                                <div className={`flex items-center ${level === 1 ? 'pl-6' : level === 2 ? 'pl-12' : ''}`}>
                                                   {level > 0 && <span className="text-[#CBD5E1] mr-2 font-sans">└</span>}
                                                   <span className={level === 0 ? 'font-bold text-[#1F6BFF]' : level === 1 ? 'font-semibold text-[#0A1A3F]' : 'text-[#55607A]'}>{acc.code}</span>
                                                </div>
                                             </td>
                                             <td className={`py-3 px-4 text-[#0A1A3F] ${level === 0 ? 'font-bold' : level === 1 ? 'font-semibold' : ''}`}>
                                                {acc.name}
                                                {acc.is_system && (
                                                   <span className="ml-2 inline-flex px-2 py-0.5 bg-[#EFF3FF] rounded-full font-mono text-[10px] font-bold text-[#1F6BFF]">
                                                      SISTEMA
                                                   </span>
                                                )}
                                             </td>
                                             <td className="py-3 px-4">
                                                <Pill colorClass="bg-[#F1F5F9] text-[#475569]">
                                                   {acc.nature}
                                                </Pill>
                                             </td>
                                             <td className="py-3 px-4 text-[#55607A] text-xs">
                                                <div className="flex flex-wrap gap-1">
                                                   {acc.is_title && <Pill colorClass="bg-[#EFF3FF] text-[#1F6BFF]">TÍTULO</Pill>}
                                                   {acc.require_rut && <Pill colorClass="bg-[#F1F5F9] text-[#475569]">RUT</Pill>}
                                                   {acc.require_reference && <Pill colorClass="bg-[#F1F5F9] text-[#475569]">Ref</Pill>}
                                                   {acc.is_auxiliary && <Pill colorClass="bg-[#F1F5F9] text-[#475569]">Aux</Pill>}
                                                   {acc.cost_center_requirement === 'REQUIRED' && <Pill colorClass="bg-[#EFF3FF] text-[#1F6BFF]">CC Oblig.</Pill>}
                                                   {acc.cost_center_requirement === 'OPTIONAL' && <Pill colorClass="bg-[#F1F5F9] text-[#475569]">CC Opc.</Pill>}
                                                   {!acc.is_title && !acc.require_rut && !acc.require_reference && !acc.is_auxiliary && acc.cost_center_requirement === 'NONE' && (
                                                      <span className="text-[#8E9BB5] italic">Básica</span>
                                                   )}
                                                </div>
                                             </td>
                                             <td className="py-3 px-4 text-center">
                                                <div className="flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                                   <button
                                                      onClick={() => openEditModal(acc)}
                                                      className="p-1.5 rounded-full text-[#55607A] hover:text-[#1F6BFF] hover:bg-[#EFF3FF] transition cursor-pointer"
                                                      title={isAdmin ? "Editar cuenta" : "Ver detalles de la cuenta"}
                                                   >
                                                      <EditarIcon className="w-4 h-4" />
                                                   </button>
                                                   {!acc.is_system && (
                                                      <button
                                                         onClick={() => handleDelete(acc)}
                                                         disabled={!isAdmin || Number(acc.movements_count || 0) > 0}
                                                         className="p-1.5 rounded-full text-[#55607A] hover:text-[#B91C1C] hover:bg-[#FEE2E2] transition disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[#55607A] disabled:cursor-not-allowed cursor-pointer"
                                                         title={
                                                            !isAdmin
                                                               ? 'Solo los administradores pueden eliminar cuentas'
                                                               : Number(acc.movements_count || 0) > 0
                                                               ? `No se puede eliminar: posee ${acc.movements_count} movimiento(s) registrado(s)`
                                                               : 'Eliminar cuenta'
                                                         }
                                                      >
                                                         <EliminarIcon className="w-4 h-4" />
                                                      </button>
                                                   )}
                                                </div>
                                             </td>
                                          </tr>
                                       );
                                    })}
                                 </tbody>
                              </table>
                           </div>
                        )}
                     </div>
                  );
               })
            )}
         </div>

         {/* Create / Edit Modal */}
         <Modal
            isOpen={modalOpen}
            onClose={() => setModalOpen(false)}
            title={editingAccount ? (isAdmin ? 'Editar Cuenta Contable' : 'Ver Cuenta Contable (Solo Lectura)') : 'Crear Nueva Cuenta Contable'}
            maxWidth="max-w-lg"
         >
            {(() => {
               const hasMovements = Number(editingAccount?.movements_count || 0) > 0;
               const isLockedForNonAdmin = Boolean(editingAccount && !isAdmin);

               return (
            <form onSubmit={handleSubmit} className="space-y-4">
               {isLockedForNonAdmin && (
                  <div className="p-3 bg-[#FFF6E5] border border-[#FDE68A] rounded-xl flex items-start gap-2.5 text-xs text-[#B86E00]">
                     <LockClosedIcon className="w-5 h-5 text-[#B86E00] shrink-0 mt-0.5" />
                     <div>
                        <span className="font-bold block">Acceso Restringido (Solo Lectura)</span>
                        Solo los usuarios administradores tienen permisos para modificar la configuración de cuentas existentes en el plan contable.
                     </div>
                  </div>
               )}

               {editingAccount && hasMovements && (
                  <div className="p-3 bg-[#EFF3FF] border border-[#BFDBFE] rounded-xl flex items-start gap-2.5 text-xs text-[#1F6BFF]">
                     <InformationCircleIcon className="w-5 h-5 text-[#1F6BFF] shrink-0 mt-0.5" />
                     <div>
                        <span className="font-bold block">Cuenta con {editingAccount.movements_count} movimiento(s) contable(s)</span>
                        Esta cuenta ya posee asientos registrados en el libro diario, por lo que <strong>no puede ser eliminada</strong>. Su código y naturaleza se mantienen protegidos para mantener la integridad de los balances.
                     </div>
                  </div>
               )}
               {!editingAccount && (
                  <div className="grid grid-cols-2 gap-2 p-1 rounded-full bg-[#F8FAFF] border border-[#E2EAFD]">
                     {[['MAYOR', 'Cuenta mayor'], ['AUXILIAR', 'Cuenta auxiliar']].map(([k, label]) => (
                        <button
                           key={k}
                           type="button"
                           onClick={() => applyKind(k, '')}
                           className={`h-9 rounded-full text-xs font-bold transition cursor-pointer ${accountKind === k ? 'bg-[#1F6BFF] text-white shadow-sm' : 'text-[#55607A] hover:text-[#1F6BFF]'}`}
                        >
                           {label}
                        </button>
                     ))}
                  </div>
               )}
               <div className="grid grid-cols-2 gap-4">
                  <div>
                     <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A] mb-1">Tipo de Cuenta</label>
                     <div className="relative">
                        <select
                           className={`${selectCtrl} pr-8 ${editingAccount && !isAdmin ? 'opacity-70 bg-[#F8FAFF] cursor-not-allowed' : ''}`}
                           disabled={editingAccount && !isAdmin}
                           value={formData.type}
                           onChange={(e) => {
                              const t = e.target.value;
                              const nat = ['ACTIVO', 'COSTOS', 'GASTOS'].includes(t) ? 'DEUDORA' : 'ACREEDORA';
                              if (!editingAccount) setParentCode('');
                              setFormData({
                                 ...formData,
                                 type: t,
                                 nature: nat,
                                 ...(editingAccount ? {} : computeKindFields(t, accountKind, ''))
                              });
                           }}
                        >
                           <option value="ACTIVO">ACTIVO</option>
                           <option value="PASIVO">PASIVO</option>
                           <option value="PATRIMONIO">PATRIMONIO</option>
                           <option value="INGRESOS">INGRESOS</option>
                           <option value="COSTOS">COSTOS</option>
                           <option value="GASTOS">GASTOS</option>
                        </select>
                        <ChevronDownIcon className="w-4 h-4 text-[#8E9BB5] absolute right-3 top-3 pointer-events-none" />
                     </div>
                  </div>

                  <div>
                     <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A] mb-1">Naturaleza</label>
                     <select
                        className={`${selectCtrl} bg-[#F8FAFF] opacity-80`}
                        value={formData.nature}
                        disabled
                     >
                        <option value="DEUDORA">DEUDORA</option>
                        <option value="ACREEDORA">ACREEDORA</option>
                     </select>
                  </div>
               </div>

               <div>
                  {!editingAccount && accountKind === 'AUXILIAR' && (
                     <div className="mb-4">
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A] mb-1">Cuenta padre</label>
                        <AccountSelect
                           accounts={parentOptions.map(p => ({ ...p, id: p.code }))}
                           value={parentCode}
                           onChange={(val) => applyKind('AUXILIAR', val)}
                           placeholder="Sin cuenta padre (correlativo simple)"
                           allowClear={true}
                        />
                     </div>
                  )}
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A] mb-1">Código Correlativo Sugerido</label>
                  <input
                     type="text"
                     disabled={!!editingAccount}
                     required
                     placeholder="Ej: 5.2.1 o 6.1.5"
                     className={`${ctrl} ${editingAccount ? 'bg-[#F8FAFF] opacity-80' : ''}`}
                     value={formData.code}
                     onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                  />
               </div>

               <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A] mb-1">Nombre de la Cuenta</label>
                  <input
                     type="text"
                     required
                     placeholder="Ej: Gastos de Operación"
                     className={`${ctrl} ${editingAccount && !isAdmin ? 'opacity-70 bg-[#F8FAFF] cursor-not-allowed' : ''}`}
                     disabled={editingAccount && !isAdmin}
                     value={formData.name}
                     onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  />
               </div>

               <div className="space-y-2.5">
                   <div>
                      <label className="block text-xs font-semibold uppercase text-text-soft mb-1">
                         Exigencia de Centro de Costo
                      </label>
                      <CustomSelect
                         value={formData.cost_center_requirement}
                         onChange={(val) => {
                            setFormData({
                               ...formData,
                               cost_center_requirement: val,
                               default_cost_center: val === 'NONE' ? '' : formData.default_cost_center,
                            });
                         }}
                         disabled={editingAccount && !isAdmin}
                         options={[
                            {
                               value: 'NONE',
                               label: 'No requiere',
                               description: 'No solicita ni imputa centro de costo en compras ni asientos',
                            },
                            {
                               value: 'OPTIONAL',
                               label: 'Opcional',
                               description: 'Permite asociar opcionalmente un centro de costo',
                            },
                            {
                               value: 'REQUIRED',
                               label: 'Obligatorio',
                               description: 'Exige obligatoriamente seleccionar un centro de costo',
                            },
                         ]}
                      />
                   </div>

                   {formData.cost_center_requirement !== 'NONE' && (
                      <div className="p-3 bg-surface-2/60 border border-brand/20 rounded-2xl space-y-1.5 animate-in fade-in-0 duration-200">
                         <div className="flex items-center justify-between">
                            <label className="block text-xs font-semibold uppercase text-brand">
                               Centro de Costo por Defecto (Sugerido)
                            </label>
                            <span className="text-[10px] text-text-soft">Opcional</span>
                         </div>
                         <CostCenterSelect
                            value={formData.default_cost_center || ''}
                            onChange={(val) => setFormData({ ...formData, default_cost_center: val })}
                            entityId={entityId}
                            costCenters={costCenters}
                            onCostCentersChange={setCostCenters}
                            placeholder="Seleccionar centro de costo sugerido..."
                            allowClear={true}
                            disabled={editingAccount && !isAdmin}
                         />
                         <p className="text-[11px] text-text-soft">
                            Al seleccionar esta cuenta en Reglas de Proveedores o Asientos, se sugerirá este centro de costo automáticamente.
                         </p>
                      </div>
                   )}
                </div>

               <div className="pt-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A] mb-2">Atributos de la Cuenta</label>
                  <div className="grid grid-cols-2 gap-2.5">
                     <label className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-[#E2EAFD] bg-[#F8FAFF] transition cursor-pointer select-none ${
                        editingAccount && !isAdmin ? 'opacity-70 cursor-not-allowed' : 'hover:bg-[#EEF3FF]'
                     }`}>
                        <input
                           type="checkbox"
                           className="w-4 h-4 rounded text-[#1F6BFF] focus:ring-[#1F6BFF] border-[#E2EAFD] cursor-pointer"
                           disabled={editingAccount && !isAdmin}
                           checked={formData.is_title}
                           onChange={(e) => setFormData({ ...formData, is_title: e.target.checked })}
                        />
                        <span className="text-xs font-semibold text-[#0A1A3F]">Es Título Agrupador</span>
                     </label>
                     <label className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-[#E2EAFD] bg-[#F8FAFF] transition cursor-pointer select-none ${
                        editingAccount && !isAdmin ? 'opacity-70 cursor-not-allowed' : 'hover:bg-[#EEF3FF]'
                     }`}>
                        <input
                           type="checkbox"
                           className="w-4 h-4 rounded text-[#1F6BFF] focus:ring-[#1F6BFF] border-[#E2EAFD] cursor-pointer"
                           disabled={editingAccount && !isAdmin}
                           checked={formData.is_auxiliary}
                           onChange={(e) => setFormData({ ...formData, is_auxiliary: e.target.checked })}
                        />
                        <span className="text-xs font-semibold text-[#0A1A3F]">Es Cuenta Auxiliar</span>
                     </label>
                     <label className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-[#E2EAFD] bg-[#F8FAFF] transition cursor-pointer select-none ${
                        editingAccount && !isAdmin ? 'opacity-70 cursor-not-allowed' : 'hover:bg-[#EEF3FF]'
                     }`}>
                        <input
                           type="checkbox"
                           className="w-4 h-4 rounded text-[#1F6BFF] focus:ring-[#1F6BFF] border-[#E2EAFD] cursor-pointer"
                           disabled={editingAccount && !isAdmin}
                           checked={formData.require_rut}
                           onChange={(e) => setFormData({ ...formData, require_rut: e.target.checked })}
                        />
                        <span className="text-xs font-semibold text-[#0A1A3F]">Requiere RUT</span>
                     </label>
                     <label className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-[#E2EAFD] bg-[#F8FAFF] transition cursor-pointer select-none ${
                        editingAccount && !isAdmin ? 'opacity-70 cursor-not-allowed' : 'hover:bg-[#EEF3FF]'
                     }`}>
                        <input
                           type="checkbox"
                           className="w-4 h-4 rounded text-[#1F6BFF] focus:ring-[#1F6BFF] border-[#E2EAFD] cursor-pointer"
                           disabled={editingAccount && !isAdmin}
                           checked={formData.require_reference}
                           onChange={(e) => setFormData({ ...formData, require_reference: e.target.checked })}
                        />
                        <span className="text-xs font-semibold text-[#0A1A3F]">Requiere Referencia</span>
                     </label>

                     <label className={`col-span-2 flex items-center justify-between px-3 py-2.5 rounded-xl border transition cursor-pointer select-none ${
                        !formData.is_active
                           ? 'bg-[#FEE2E2] border-[#FECACA] text-[#B91C1C]'
                           : 'border-[#E2EAFD] bg-[#F8FAFF] text-[#55607A] hover:bg-[#EEF3FF]'
                     } ${editingAccount && !isAdmin ? 'opacity-70 cursor-not-allowed' : ''}`}>
                        <div className="flex items-center gap-2">
                           <span className={`text-xs font-bold ${!formData.is_active ? 'text-[#B91C1C]' : 'text-[#0A1A3F]'}`}>
                              Cuenta Bloqueada (Inactiva)
                           </span>
                           <span className="text-[11px] text-[#55607A] hidden sm:inline">
                              — No permitirá nuevos asientos contables
                           </span>
                        </div>
                        <input
                           type="checkbox"
                           className="w-4 h-4 rounded text-[#B91C1C] focus:ring-[#B91C1C] border-[#E2EAFD] cursor-pointer"
                           disabled={editingAccount && !isAdmin}
                           checked={!formData.is_active}
                           onChange={(e) => setFormData({ ...formData, is_active: !e.target.checked })}
                        />
                     </label>
                  </div>
               </div>

               <div className="flex items-center justify-between pt-4 border-t border-[#E2EAFD]">
                  <div>
                     {editingAccount && (
                        <button
                           type="button"
                           onClick={() => {
                              if (hasMovements) {
                                 toast.error(`No se puede eliminar: la cuenta posee ${editingAccount.movements_count} movimiento(s) contable(s) registrado(s).`);
                                 return;
                              }
                              if (!isAdmin) {
                                 toast.error('Solo los administradores pueden eliminar cuentas contables.');
                                 return;
                              }
                              setModalOpen(false);
                              handleDelete(editingAccount);
                           }}
                           disabled={hasMovements || !isAdmin || loading}
                           className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold text-[#B91C1C] hover:bg-[#FEE2E2] border border-[#FECACA] transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                           title={hasMovements ? `No se puede eliminar: tiene ${editingAccount.movements_count} movimiento(s) contable(s) registrados` : !isAdmin ? 'Solo administradores pueden eliminar cuentas' : 'Eliminar esta cuenta contable'}
                        >
                           <EliminarIcon className="w-4 h-4" />
                           <span>Eliminar Cuenta</span>
                        </button>
                     )}
                  </div>

                  <div className="flex items-center gap-2.5">
                     <button
                        type="button"
                        onClick={() => setModalOpen(false)}
                        className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] font-bold text-xs px-4 py-2 transition-colors cursor-pointer"
                     >
                        {isLockedForNonAdmin ? 'Cerrar' : 'Cancelar'}
                     </button>
                     {!isLockedForNonAdmin && (
                        <button
                           type="submit"
                           disabled={submitting}
                           className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-5 py-2 shadow-sm transition disabled:opacity-50 cursor-pointer"
                        >
                           {submitting ? 'Guardando...' : 'Guardar Cuenta'}
                        </button>
                     )}
                  </div>
               </div>
            </form>
               );
            })()}
         </Modal>

         <CostCentersModal
            isOpen={ccManagerOpen}
            onClose={() => setCcManagerOpen(false)}
            entityId={entityId}
            costCenters={costCenters}
            onCostCentersChange={setCostCenters}
         />
      </div>
   );
}


