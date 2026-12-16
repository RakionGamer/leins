import { useState, useEffect, useCallback, useMemo } from 'react';
import { useEntityRequired } from '../../hooks/useEntityRequired';
import EntityRequiredNotice from '../../components/EntityRequiredNotice';
import Modal from '../../components/Modal';
import AccountSelect from '../../components/accounting/AccountSelect';
import CounterpartyInput from '../../components/accounting/CounterpartyInput';
import ContactSelect from '../../components/accounting/ContactSelect';
import ContactsDirectoryModal from '../../components/accounting/ContactsDirectoryModal';
import ContactsBatchPickerModal from '../../components/accounting/ContactsBatchPickerModal';
import CostCentersModal from '../../components/accounting/CostCentersModal';
import CostCenterSelect from '../../components/accounting/CostCenterSelect';
import { toast } from '../../components/Toaster';
import {
   getRules,
   upsertRule,
   upsertBulkRules,
   searchCounterpartyName,
   deleteRule,
   getAccounts,
   getCostCenters,
   createCostCenter,
} from '../../services/accountingApi';
import {
   BookOpenIcon,
   TagIcon,
   CurrencyDollarIcon,
   MagnifyingGlassIcon,
   UserGroupIcon,
   ChevronDownIcon,
} from '@heroicons/react/24/outline';
import {
   FiltroIcon,
   SincronizarIcon,
   DocumentoIcon,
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

const getRoleFromAccount = (account) => {
   if (!account) return 'Desconocido';
   const code = account.code || '';
   const name = (account.name || '').toLowerCase();
   
   if (code.startsWith('11.05.') || name.includes('cliente')) return 'Cliente';
   if (code === '21.12.15' || name.includes('honorarios')) return 'Prestador de Servicios (BH)';
   if (code === '21.12.10' || name.includes('remuneraciones')) return 'Colaborador (Liq)';
   if (code.startsWith('2') || code.startsWith('6') || name.includes('proveedor')) return 'Proveedor';
   
   return 'Otro';
};

const getRoleColor = (role) => {
   switch (role) {
      case 'Cliente': return 'bg-blue-100 text-blue-700 ring-blue-200';
      case 'Proveedor': return 'bg-purple-100 text-purple-700 ring-purple-200';
      case 'Prestador de Servicios (BH)': return 'bg-amber-100 text-amber-700 ring-amber-200';
      case 'Colaborador (Liq)': return 'bg-emerald-100 text-emerald-700 ring-emerald-200';
      default: return 'bg-slate-100 text-slate-700 ring-slate-200';
   }
};

const formatRut = (rut) => {
   let value = String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
   if (value.length > 9) value = value.slice(0, 9);
   if (value.length <= 1) return value;
   let body = value.slice(0, -1);
   let dv = value.slice(-1);
   body = body.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
   return `${body}-${dv}`;
};

const cleanRut = (rut) => String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase();

function ResumenReglas({ rules, onOpenCostCenters }) {
   const stats = useMemo(() => {
      const ruts = new Set();
      const accounts = new Set();
      let costCenters = 0;

      for (const r of rules ?? []) {
         if (r.counterparty_rut) ruts.add(r.counterparty_rut);
         if (r.account_id) accounts.add(r.account_id);
         if (r.cost_center) costCenters++;
      }
      return { total: rules?.length ?? 0, ruts: ruts.size, accounts: accounts.size, costCenters };
   }, [rules]);

   return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#EFF3FF] text-[#1F6BFF] flex items-center justify-center shrink-0">
               <DocumentoIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Total Reglas</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{stats.total}</div>
            </div>
         </div>
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#F3E8FF] text-[#7E22CE] flex items-center justify-center shrink-0">
               <TagIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">RUTs Configurados</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{stats.ruts}</div>
            </div>
         </div>
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-4 flex items-center gap-3.5 shadow-xs">
            <div className="h-10 w-10 rounded-xl bg-[#E8F8F0] text-[#0D7A4E] flex items-center justify-center shrink-0">
               <BookOpenIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-[#55607A] font-medium">Cuentas Asignadas</div>
               <div className="text-xl font-black font-nunito text-[#0A1A3F] tabular-nums mt-0.5">{stats.accounts}</div>
            </div>
         </div>
         <div
            onClick={onOpenCostCenters}
            className="bg-[#1F6BFF] text-white rounded-2xl p-4 flex items-center gap-3.5 shadow-sm cursor-pointer hover:bg-[#1657D7] transition group"
            title="Administrar Centros de Costo de la sociedad"
         >
            <div className="h-10 w-10 rounded-full bg-white/20 flex items-center justify-center text-white shrink-0 group-hover:scale-105 transition-transform">
               <CurrencyDollarIcon className="w-5 h-5" />
            </div>
            <div>
               <div className="text-xs text-white/85 font-medium">Centros de Costo</div>
               <div className="text-xl font-black font-nunito text-white tabular-nums mt-0.5">{stats.costCenters}</div>
            </div>
         </div>
      </div>
   );
}

export default function AccountingRules() {
   const { entityId, ready } = useEntityRequired();

   const [rules, setRules] = useState([]);
   const [accounts, setAccounts] = useState([]);
   const [loading, setLoading] = useState(true);
   const [err, setErr] = useState(null);
   const [search, setSearch] = useState('');
   const [accountFilter, setAccountFilter] = useState('');
   const [roleFilter, setRoleFilter] = useState('');

   const clearFilters = () => {
      setSearch('');
      setAccountFilter('');
      setRoleFilter('');
      loadRules();
   };

   const [modalOpen, setModalOpen] = useState(false);
   const [editingGroup, setEditingGroup] = useState(null);
   const [contactsModalOpen, setContactsModalOpen] = useState(false);
   const [batchPickerOpen, setBatchPickerOpen] = useState(false);
   const [ccManagerOpen, setCcManagerOpen] = useState(false);
   const [formData, setFormData] = useState({
      account_id: '',
      glosa: '',
      cost_center: '',
      ruts: [{ rut: '', name: '', displayValue: '' }],
   });
   const [submitting, setSubmitting] = useState(false);
   const [costCenters, setCostCenters] = useState([]);
   const [isCreatingCC, setIsCreatingCC] = useState(false);
   const [newCCName, setNewCCName] = useState('');
   const [savingCC, setSavingCC] = useState(false);

   const selectedAccount = useMemo(() => {
      return accounts.find((a) => Number(a.id) === Number(formData.account_id)) || null;
   }, [accounts, formData.account_id]);

   const accountRequiresCC = selectedAccount?.cost_center_requirement === 'REQUIRED';
   const accountAllowsCC = selectedAccount?.cost_center_requirement === 'OPTIONAL';
   const shouldShowCostCenter = Boolean(selectedAccount && (accountRequiresCC || accountAllowsCC));

   const handleAddBatchContacts = (selectedContacts) => {
      setFormData((prev) => {
         const existing = prev.ruts.filter((r) => r.rut && r.rut.trim());
         const existingCleanRuts = new Set(existing.map((r) => cleanRut(r.rut)));

         const newRows = [];
         for (const c of selectedContacts) {
            const cleanC = cleanRut(c.rut);
            if (!existingCleanRuts.has(cleanC)) {
               const fRut = formatRut(c.rut);
               const name = c.name || '';
               newRows.push({
                  rut: fRut,
                  name,
                  displayValue: name ? `${fRut} - ${name}` : fRut,
                  fromDirectory: Boolean(name),
               });
               existingCleanRuts.add(cleanC);
            }
         }

         return {
            ...prev,
            ruts: [...existing, ...newRows].length ? [...existing, ...newRows] : [{ rut: '', name: '', displayValue: '' }],
         };
      });
      toast.success(`Se agregaron ${selectedContacts.length} contactos a la asignación`);
   };

   const loadRules = useCallback(async () => {
      if (!entityId) return;
      setLoading(true);
      setErr(null);
      try {
         const [rulesData, accountsData, costCentersData] = await Promise.all([
            getRules({ entityId }),
            getAccounts({ entityId }),
            getCostCenters({ entityId }).catch(() => []),
         ]);
         setRules(Array.isArray(rulesData) ? rulesData : []);
         setAccounts(Array.isArray(accountsData) ? accountsData : []);
         setCostCenters(Array.isArray(costCentersData) ? costCentersData : []);
      } catch (e) {
         setErr(e.message || 'Error al cargar reglas');
      } finally {
         setLoading(false);
      }
   }, [entityId]);

   useEffect(() => {
      if (ready && entityId) {
         loadRules();
      }
   }, [ready, entityId, loadRules]);

   const addRutRow = () => {
      setFormData(prev => ({ ...prev, ruts: [...prev.ruts, { rut: '', name: '', displayValue: '' }] }));
   };
   
   const removeRutRow = (index) => {
      setFormData(prev => ({ ...prev, ruts: prev.ruts.filter((_, i) => i !== index) }));
   };


   const parseRutAndName = (str) => {
      const val = String(str || '').trim();
      if (!val) return { rut: '', name: '' };

      const separatorIdx = val.indexOf(' - ');
      if (separatorIdx !== -1) {
         const part1 = val.slice(0, separatorIdx).trim();
         const part2 = val.slice(separatorIdx + 3).trim();
         return {
            rut: formatRut(part1),
            name: part2,
         };
      }

      const rutRegex = /^(\d{1,2}(?:\.?\d{3}){2}-?[\dkK]|\d{7,8}-?[\dkK])/i;
      const match = val.match(rutRegex);
      if (match) {
         const rawRut = match[1];
         const rest = val.slice(match[0].length).replace(/^[\s\-_:,]+/, '').trim();
         const fRut = formatRut(rawRut);
         return {
            rut: fRut,
            name: rest,
         };
      }

      const cleanOnly = val.replace(/[^0-9kK]/g, '');
      if (cleanOnly.length >= 7 && cleanOnly.length <= 9) {
         const fRut = formatRut(cleanOnly);
         return {
            rut: fRut,
            name: '',
         };
      }

      return {
         rut: val,
         name: '',
      };
   };

   const handleUnifiedInputChange = async (index, val) => {
      const parsed = parseRutAndName(val);
      
      setFormData((prev) => {
         const newRuts = [...prev.ruts];
         newRuts[index] = {
            ...newRuts[index],
            rut: parsed.rut,
            name: parsed.name,
            displayValue: val,
            fromDirectory: false,
         };
         return { ...prev, ruts: newRuts };
      });

      const clean = String(parsed.rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
      if (clean.length >= 8 && !parsed.name) {
         const existing = rules.find(r => String(r.counterparty_rut || '').replace(/[^0-9kK]/g, '').toUpperCase() === clean && r.counterparty_name);
         if (existing && existing.counterparty_name) {
            setFormData(prev => {
               const newRuts = [...prev.ruts];
               if (!newRuts[index].name) {
                  newRuts[index].name = existing.counterparty_name;
                  newRuts[index].displayValue = `${formatRut(clean)} - ${existing.counterparty_name}`;
                  newRuts[index].fromDirectory = true;
               }
               return { ...prev, ruts: newRuts };
            });
            return;
         }

         const result = await searchCounterpartyName(clean);
         if (result && result.name) {
            setFormData(prev => {
               const newRuts = [...prev.ruts];
               if (!newRuts[index].name) {
                  newRuts[index].name = result.name;
                  newRuts[index].displayValue = `${formatRut(clean)} - ${result.name}`;
                  newRuts[index].fromDirectory = true;
               }
               return { ...prev, ruts: newRuts };
            });
         }
      }
   };

   const handleContactSelect = (index, item) => {
      const cleanNewRut = cleanRut(item.rut);
      const isAlreadyInOtherRow = formData.ruts.some((r, i) => i !== index && cleanRut(r.rut) === cleanNewRut);
      if (isAlreadyInOtherRow) {
         toast.warning('Este contacto ya está agregado a esta regla');
         return;
      }
      const fRut = formatRut(item.rut);
      const name = item.name || '';
      setFormData((prev) => {
         const newRuts = [...prev.ruts];
         newRuts[index] = {
            rut: fRut,
            name,
            displayValue: name ? `${fRut} - ${name}` : fRut,
            fromDirectory: Boolean(name),
         };
         return { ...prev, ruts: newRuts };
      });
   };

   const handleClearContact = (index) => {
      setFormData((prev) => {
         const newRuts = [...prev.ruts];
         newRuts[index] = {
            rut: '',
            name: '',
            displayValue: '',
            fromDirectory: false,
         };
         return { ...prev, ruts: newRuts };
      });
   };

   const handleContactSelectMultiple = (currentIndex, items) => {
      if (!items || items.length === 0) return;

      const existingCleanRuts = new Set(
         formData.ruts
            .map((r, i) => i !== currentIndex ? cleanRut(r.rut) : null)
            .filter(Boolean)
      );

      const filteredItems = items.filter(it => !existingCleanRuts.has(cleanRut(it.rut)));

      if (filteredItems.length === 0) {
         toast.warning('Los contactos seleccionados ya están agregados a esta regla');
         return;
      }

      setFormData((prev) => {
         const newRuts = [...prev.ruts];
         const usedCleanRuts = new Set(
            newRuts
               .map((r, i) => i !== currentIndex ? cleanRut(r.rut) : null)
               .filter(Boolean)
         );

         const first = filteredItems[0];
         const fRut = formatRut(first.rut);
         const firstName = first.name || '';
         newRuts[currentIndex] = {
            rut: fRut,
            name: firstName,
            displayValue: firstName ? `${fRut} - ${firstName}` : fRut,
            fromDirectory: Boolean(firstName),
         };
         usedCleanRuts.add(cleanRut(first.rut));

         for (let i = 1; i < filteredItems.length; i++) {
            const it = filteredItems[i];
            const cleanIt = cleanRut(it.rut);
            if (!usedCleanRuts.has(cleanIt)) {
               const rutF = formatRut(it.rut);
               const itName = it.name || '';
               newRuts.push({
                  rut: rutF,
                  name: itName,
                  displayValue: itName ? `${rutF} - ${itName}` : rutF,
                  fromDirectory: Boolean(itName),
               });
               usedCleanRuts.add(cleanIt);
            }
         }

         return { ...prev, ruts: newRuts };
      });

      const skipped = items.length - filteredItems.length;
      if (skipped > 0) {
         toast.success(`Se agregaron ${filteredItems.length} contactos (${skipped} omitidos por estar repetidos)`);
      } else {
         toast.success(`Se agregaron ${filteredItems.length} contactos a la regla`);
      }
   };

   const handleEditGroup = (group) => {
      setEditingGroup(group);
      const ruts = group.rules.map(r => {
         const fRut = formatRut(r.counterparty_rut || '');
         const name = r.counterparty_name || '';
         return {
            rut: fRut,
            name,
            displayValue: name ? `${fRut} - ${name}` : fRut,
            fromDirectory: Boolean(name),
         };
      });
      setFormData({
         account_id: group.account ? group.account.id : '',
         glosa: group.rules[0]?.glosa || '',
         cost_center: group.rules[0]?.cost_center || '',
         ruts: ruts.length ? ruts : [{ rut: '', name: '', displayValue: '' }],
      });
      setIsCreatingCC(false);
      setNewCCName('');
      setModalOpen(true);
   };

   const handleCreateNewCC = async () => {
      const clean = newCCName.trim();
      if (!clean) return;
      setSavingCC(true);
      try {
         const created = await createCostCenter({ entityId, name: clean });
         const createdName = created?.name || clean;
         setCostCenters((prev) => {
            if (prev.some((c) => (c.name || c).toUpperCase() === createdName.toUpperCase())) return prev;
            return [...prev, created].sort((a, b) => (a.name || a).localeCompare(b.name || b, undefined, { sensitivity: 'base' }));
         });
         setFormData((prev) => ({ ...prev, cost_center: createdName }));
         setIsCreatingCC(false);
         setNewCCName('');
         toast.success(`Centro de costo "${createdName}" creado correctamente`);
      } catch (err) {
         toast.error(err.message || 'Error al crear centro de costo');
      } finally {
         setSavingCC(false);
      }
   };

   const handleSubmit = async (e) => {
      e.preventDefault();
      if (!formData.account_id) {
         toast.error('Debe seleccionar una cuenta contable');
         return;
      }

      const selectedAccount = accounts.find((a) => Number(a.id) === Number(formData.account_id));
      if (selectedAccount?.cost_center_requirement === 'REQUIRED' && !formData.cost_center?.trim()) {
         toast.error(`La cuenta "${selectedAccount.code} - ${selectedAccount.name}" exige seleccionar un Centro de Costo.`);
         return;
      }
      
      const ruts = formData.ruts
         .map(r => {
            let rut = r.rut || '';
            let name = r.name || '';
            const raw = r.displayValue || rut;

            if (!name && raw) {
               const parsed = parseRutAndName(raw);
               if (parsed.rut) rut = parsed.rut;
               if (parsed.name) name = parsed.name;
            }

            const cleanRut = String(rut).replace(/[^0-9kK-]/g, '').trim().toUpperCase();
            return {
               rut: cleanRut,
               name: String(name || '').trim()
            };
         })
         .filter(r => r.rut && r.rut.length >= 8);

      // Deduplicar ruts para no enviar repetidos al backend
      const seenRuts = new Set();
      const uniqueRuts = [];
      for (const r of ruts) {
         const cleanKey = cleanRut(r.rut);
         if (!seenRuts.has(cleanKey)) {
            seenRuts.add(cleanKey);
            uniqueRuts.push(r);
         }
      }

      if (uniqueRuts.length === 0) {
         toast.error('Debe ingresar al menos un RUT válido');
         return;
      }

      const finalCostCenter = (selectedAccount?.cost_center_requirement === 'NONE')
         ? null
         : (formData.cost_center?.trim() || null);

      setSubmitting(true);
      setErr(null);
      try {
         await upsertBulkRules({
            entityId,
            account_id: Number(formData.account_id),
            glosa: formData.glosa,
            cost_center: finalCostCenter,
            ruts: uniqueRuts,
            replace_account: true
         });
         toast.success(`Se guardaron ${uniqueRuts.length} reglas correctamente`);
         setModalOpen(false);
         setEditingGroup(null);
         loadRules();
      } catch (e) {
         setErr(e.message || 'Error al guardar las reglas');
      } finally {
         setSubmitting(false);
      }
   };

   const handleDeleteGroup = async (group) => {
      const accountLabel = group.account ? `${group.account.code} - ${group.account.name}` : 'esta cuenta';
      const count = group.rules?.length || 0;
      const confirmMsg = count === 1
         ? `¿Seguro que deseas eliminar el registro para ${group.rules[0]?.counterparty_rut || 'este contacto'} (${accountLabel})?`
         : `¿Seguro que deseas eliminar el registro de ${accountLabel} con sus ${count} RUTs asociados?`;

      if (!window.confirm(confirmMsg)) return;

      setLoading(true);
      try {
         await Promise.all(group.rules.map((r) => deleteRule(r.id, entityId)));
         toast.success(count === 1 ? 'Registro eliminado correctamente' : `${count} reglas eliminadas correctamente`);
         await loadRules();
      } catch (e) {
         toast.error(e.message || 'Error al eliminar el registro');
      } finally {
         setLoading(false);
      }
   };

   const handleDeleteSingleRule = async (rule) => {
      const label = rule.counterparty_name ? `${rule.counterparty_rut} - ${rule.counterparty_name}` : rule.counterparty_rut;
      if (!window.confirm(`¿Seguro que deseas eliminar la regla para ${label}?`)) return;

      setLoading(true);
      try {
         await deleteRule(rule.id, entityId);
         toast.success('RUT eliminado de la regla correctamente');
         await loadRules();
      } catch (e) {
         toast.error(e.message || 'Error al eliminar la regla');
      } finally {
         setLoading(false);
      }
   };

   const filteredRules = useMemo(() => {
      let result = rules;
      
      if (accountFilter) {
         result = result.filter(r => r.account_id && String(r.account_id) === accountFilter);
      }
      
      if (roleFilter) {
         result = result.filter(r => getRoleFromAccount(r.account) === roleFilter);
      }

      if (search.trim()) {
         const q = search.toLowerCase().trim();
         result = result.filter(
            (r) =>
               (r.counterparty_rut && r.counterparty_rut.toLowerCase().includes(q)) ||
               (r.counterparty_name && r.counterparty_name.toLowerCase().includes(q)) ||
               (r.account && r.account.name && r.account.name.toLowerCase().includes(q)) ||
               (r.account && r.account.code && r.account.code.toLowerCase().includes(q))
         );
      }
      return result;
   }, [rules, search, accountFilter, roleFilter]);

   const groupedRules = useMemo(() => {
      const groups = {};
      for (const rule of filteredRules) {
         const accId = rule.account_id || 'unassigned';
         if (!groups[accId]) {
            groups[accId] = {
               account: rule.account,
               rules: []
            };
         }
         groups[accId].rules.push(rule);
      }
      return Object.values(groups).sort((a, b) => {
         if (!a.account) return 1;
         if (!b.account) return -1;
         const codeA = a.account.code || '';
         const codeB = b.account.code || '';
         return codeA.localeCompare(codeB, undefined, { numeric: true });
      });
   }, [filteredRules]);

   if (!ready) return <EntityRequiredNotice />;

   return (
      <div className="space-y-6 text-[#0A1A3F] font-sans">
         {/* Breadcrumb & Header */}
         <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
               <div className="flex items-center gap-1.5 text-xs text-[#8E9BB5] font-medium mb-1">
                  <span>Contabilidad</span>
                  <span>&gt;</span>
                  <span className="text-[#0A1A3F]">Asociación proveedores</span>
               </div>
               <h1 className="text-3xl font-black font-nunito text-[#0A1A3F] tracking-tight">Reglas de Asignación por RUT</h1>
               <p className="text-xs text-[#55607A] font-normal mt-1">
                  Automatice la imputación contable de documentos asociando RUTs a cuentas específicas.
               </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
               <button
                  onClick={() => setContactsModalOpen(true)}
                  className={btnCtrl}
                  title="Consultar y gestionar el directorio centralizado de contactos"
               >
                  <UserGroupIcon className="w-4 h-4 text-[#1F6BFF]" />
                  <span>Directorio / Contactos</span>
               </button>
               <button
                  onClick={() => setCcManagerOpen(true)}
                  className={btnCtrl}
                  title="Administrar Centros de Costo de la sociedad"
               >
                  <TagIcon className="w-4 h-4 text-[#1F6BFF]" />
                  <span>Centros de Costo</span>
               </button>
               <button
                  onClick={() => {
                     setEditingGroup(null);
                     setFormData({ account_id: '', glosa: '', cost_center: '', ruts: [{ rut: '', name: '', displayValue: '' }] });
                     setIsCreatingCC(false);
                     setNewCCName('');
                     setModalOpen(true);
                  }}
                  className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white font-black text-xs px-5 py-2 transition-colors flex items-center gap-1.5 shadow-sm whitespace-nowrap cursor-pointer"
                  title="Crear nueva regla de asignación"
               >
                  <MasIcon className="w-4 h-4" />
                  <span>Nueva Regla</span>
               </button>
            </div>
         </div>

         {/* Filter Card */}
         <div className="bg-white rounded-2xl border border-[#E2EAFD] p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
               <div className="flex items-center gap-2 text-xs font-bold text-[#0A1A3F]">
                  <FiltroIcon className="w-4 h-4 text-[#1F6BFF]" /> Filtros de búsqueda
               </div>
               <button
                  onClick={clearFilters}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#55607A] hover:text-[#1F6BFF] transition-colors disabled:opacity-50 cursor-pointer"
               >
                  <SincronizarIcon className="w-3.5 h-3.5" /> Limpiar filtros
               </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
               <div className="space-y-1.5 md:col-span-4">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Buscar por RUT o Nombre</label>
                  <div className="relative">
                     <MagnifyingGlassIcon className="w-4 h-4 absolute left-3 top-3 text-[#8E9BB5]" />
                     <input
                        type="text"
                        placeholder="Buscar RUT, nombre, cuenta..."
                        className={`${ctrl} pl-9`}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                     />
                  </div>
               </div>
               <div className="space-y-1.5 md:col-span-4">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Filtrar por Cuenta Contable</label>
                  <AccountSelect
                     accounts={accounts}
                     value={accountFilter}
                     onChange={(val) => setAccountFilter(val)}
                     placeholder="Todas las cuentas"
                     allowClear={true}
                     onAccountCreated={(newAcc) => {
                        setAccounts((prev) => [...prev, newAcc]);
                     }}
                  />
               </div>
               <div className="space-y-1.5 md:col-span-4">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">Rol (Tipo de Entidad)</label>
                  <div className="relative">
                     <select
                        className={`${selectCtrl} pr-8`}
                        value={roleFilter}
                        onChange={(e) => setRoleFilter(e.target.value)}
                     >
                        <option value="">Todos los roles</option>
                        <option value="Cliente">Cliente</option>
                        <option value="Proveedor">Proveedor</option>
                        <option value="Prestador de Servicios (BH)">Prestador de Servicios (BH)</option>
                        <option value="Colaborador (Liq)">Colaborador (Liq)</option>
                        <option value="Otro">Otro</option>
                     </select>
                     <ChevronDownIcon className="w-4 h-4 text-[#8E9BB5] absolute right-3 top-3 pointer-events-none" />
                  </div>
               </div>
            </div>
         </div>

         {/* Resumen Tarjetas */}
         <ResumenReglas rules={rules} onOpenCostCenters={() => setCcManagerOpen(true)} />

         {err && (
            <div className="p-4 bg-[#FEE2E2] text-[#B91C1C] rounded-2xl border border-[#FECACA] text-xs font-semibold">
               Error: {err}
            </div>
         )}

         {/* Rules Table Grouped */}
         <div className={`bg-white rounded-2xl border border-[#E2EAFD] p-6 shadow-xs transition-all ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            <div className="overflow-x-auto">
               <table className="min-w-full text-xs text-left">
                  <thead className="border-b border-[#E2EAFD] text-xs font-bold text-[#55607A]">
                     <tr>
                        <th className="py-3 px-4 w-1/3">Proveedores</th>
                        <th className="py-3 px-4 w-1/4">Glosa</th>
                        <th className="py-3 px-4">Cuentas</th>
                        <th className="py-3 px-4 text-center">Acciones</th>
                     </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFF3FF]">
                     {groupedRules.length === 0 ? (
                        <tr>
                           <td colSpan="4" className="py-12 text-center text-[#8E9BB5]">
                              Sin resultados. Ajusta los filtros o crea nuevas reglas.
                           </td>
                        </tr>
                     ) : (
                        groupedRules.map((group, index) => (
                           <tr key={index} className="hover:bg-[#F8FAFF] transition-colors group/row align-top">
                              <td className="py-3.5 px-4">
                                 <div className={`flex flex-col gap-1 pr-1.5 ${group.rules.length > 10 ? 'max-h-[350px] overflow-y-auto light-scrollbar' : ''}`}>
                                    {group.rules.map((rule) => (
                                       <div
                                          key={rule.id}
                                          className="text-xs text-[#0A1A3F] flex items-center justify-between group/item hover:bg-[#EFF3FF]/70 px-2 py-1 rounded-lg transition"
                                       >
                                          <div className="flex items-center gap-1.5 min-w-0">
                                             <span className="font-mono font-bold whitespace-nowrap">{rule.counterparty_rut}</span>
                                             {rule.counterparty_name ? <span className="text-[#55607A] truncate">- {rule.counterparty_name}</span> : ''}
                                          </div>
                                          {group.rules.length > 1 && (
                                             <button
                                                type="button"
                                                onClick={() => handleDeleteSingleRule(rule)}
                                                className="text-[#8E9BB5] hover:text-[#B91C1C] p-1 rounded-full hover:bg-[#FEE2E2] opacity-0 group-hover/item:opacity-100 transition shrink-0 ml-1 cursor-pointer"
                                                title={`Eliminar asignación de ${rule.counterparty_rut}`}
                                             >
                                                <EliminarIcon className="w-3.5 h-3.5" />
                                             </button>
                                          )}
                                       </div>
                                    ))}
                                 </div>
                              </td>
                              <td className="py-3.5 px-4 text-[#0A1A3F] font-semibold">
                                 {group.rules[0]?.glosa || <span className="italic text-xs text-[#8E9BB5] font-normal">Sin glosa específica</span>}
                                 {group.rules[0]?.cost_center && (
                                    <div className="mt-1.5 text-[10px] text-[#1F6BFF] border border-[#E2EAFD] rounded-full px-2 py-0.5 inline-block bg-[#EFF3FF] font-bold">
                                       CC: {group.rules[0].cost_center}
                                    </div>
                                 )}
                              </td>
                              <td className="py-3.5 px-4 text-[#0A1A3F] font-medium">
                                 {group.account ? (
                                    <span><span className="font-mono font-bold text-[#1F6BFF]">{group.account.code}</span> - {group.account.name}</span>
                                 ) : (
                                    <span className="italic text-xs text-[#8E9BB5]">--</span>
                                 )}
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                 <div className="flex items-center justify-center gap-2">
                                    <button
                                       onClick={() => handleEditGroup(group)}
                                       className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[#1F6BFF] border border-[#E2EAFD] bg-[#EFF3FF] hover:bg-[#E2EAFD] transition text-xs font-bold cursor-pointer"
                                       title="Editar este registro"
                                    >
                                       <EditarIcon className="w-3.5 h-3.5" /> Editar
                                    </button>
                                    <button
                                       onClick={() => handleDeleteGroup(group)}
                                       className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[#B91C1C] border border-[#FECACA] bg-[#FEE2E2]/60 hover:bg-[#FEE2E2] transition text-xs font-bold cursor-pointer"
                                       title="Eliminar este registro"
                                    >
                                       <EliminarIcon className="w-3.5 h-3.5" /> Eliminar
                                    </button>
                                 </div>
                              </td>
                           </tr>
                        ))
                     )}
                  </tbody>
               </table>
            </div>
         </div>

         {/* Create Rule Modal */}
         <Modal isOpen={modalOpen} onClose={() => { setModalOpen(false); setEditingGroup(null); }} title={editingGroup ? "Editar Registro de Asignación" : "Asignación Masiva de RUTs a Cuenta"} maxWidth="max-w-xl">
            <form onSubmit={handleSubmit} className="space-y-4">
               <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A] mb-1">1. Cuenta Contable Destino</label>
                  <AccountSelect
                     accounts={accounts}
                     value={formData.account_id}
                     onChange={(newAccId) => {
                        const chosen = accounts.find(a => Number(a.id) === Number(newAccId));
                        setFormData((prev) => ({
                           ...prev,
                           account_id: newAccId,
                           cost_center: chosen?.cost_center_requirement === 'NONE' ? '' : (prev.cost_center || chosen?.default_cost_center || ''),
                        }));
                     }}
                     onAccountCreated={(newAcc) => {
                        setAccounts((prev) => [...prev, newAcc]);
                     }}
                  />
               </div>

               <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                     <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A]">2. RUTs y Razones Sociales</label>
                     <span className="text-[11px] text-[#8E9BB5]">
                        Escribe el RUT y la Razón Social o selecciona desde Contactos.
                     </span>
                  </div>

                  <div className={`space-y-3 p-1 pr-2 ${formData.ruts.length > 8 ? 'max-h-[440px] overflow-y-auto light-scrollbar' : ''}`}>
                     {formData.ruts.map((r, i) => (
                        <div key={i} className="flex gap-2 items-center">
                           <div className="flex-1">
                              <ContactSelect
                                 entityId={entityId}
                                 placeholder="Escribe RUT y Razón Social (ej: 76.123.456-7 - Empresa SpA)..."
                                 required
                                 className={ctrl}
                                 rut={r.rut}
                                 name={r.name}
                                 isLocked={Boolean(r.rut && r.name)}
                                 alreadySelectedRuts={formData.ruts.map((x, idx) => idx !== i ? x.rut : null).filter(Boolean)}
                                 value={r.displayValue !== undefined ? r.displayValue : (r.rut ? `${formatRut(r.rut)}${r.name ? ' - ' + r.name : ''}` : '')}
                                 onChange={(val) => handleUnifiedInputChange(i, val)}
                                 onSelect={(item) => handleContactSelect(i, item)}
                                 onSelectMultiple={(items) => handleContactSelectMultiple(i, items)}
                                 onClear={() => handleClearContact(i)}
                              />
                           </div>
                           {formData.ruts.length > 1 && (
                              <button
                                 type="button"
                                 onClick={() => removeRutRow(i)}
                                 className="p-2 text-[#8E9BB5] hover:text-[#B91C1C] hover:bg-[#FEE2E2] rounded-full transition shrink-0 cursor-pointer"
                                 title="Eliminar fila"
                              >
                                 <EliminarIcon className="w-4 h-4" />
                              </button>
                           )}
                        </div>
                     ))}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                     <button
                        type="button"
                        onClick={addRutRow}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1F6BFF] bg-[#EFF3FF] hover:bg-[#E2EAFD] px-3.5 py-1.5 rounded-full transition cursor-pointer"
                     >
                        <MasIcon className="w-3.5 h-3.5" /> Agregar otro RUT
                     </button>
                     <button
                        type="button"
                        onClick={() => setBatchPickerOpen(true)}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0A1A3F] border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] px-3.5 py-1.5 rounded-full transition cursor-pointer"
                     >
                        <UserGroupIcon className="w-3.5 h-3.5 text-[#1F6BFF]" /> Selección múltiple de Contactos Registrados
                     </button>
                  </div>
               </div>

               <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A] mb-1">Glosa (Opcional)</label>
                  <input
                     type="text"
                     placeholder="Ej: Insumos Médicos"
                     className={ctrl}
                     value={formData.glosa || ''}
                     onChange={(e) => setFormData({ ...formData, glosa: e.target.value })}
                  />
               </div>

               {shouldShowCostCenter && (
                   <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#55607A] mb-1">
                         Centro de Costo {accountRequiresCC ? <span className="text-[#B91C1C] font-bold">* (Obligatorio)</span> : <span className="text-[#8E9BB5] font-normal">(Opcional)</span>}
                      </label>

                      <CostCenterSelect
                         value={formData.cost_center || ''}
                         onChange={(val) => setFormData({ ...formData, cost_center: val })}
                         entityId={entityId}
                         costCenters={costCenters}
                         onCostCentersChange={setCostCenters}
                         placeholder={accountRequiresCC ? 'Seleccionar Centro de Costo (Obligatorio)...' : 'Seleccionar Centro de Costo (Opcional)...'}
                         required={accountRequiresCC}
                         allowClear={!accountRequiresCC}
                      />
                   </div>
                )}
               <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#E2EAFD]">
                  {editingGroup ? (
                     <button
                        type="button"
                        onClick={() => {
                           handleDeleteGroup(editingGroup);
                           setModalOpen(false);
                           setEditingGroup(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#B91C1C] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-full transition cursor-pointer"
                        title="Eliminar este registro completo"
                     >
                        <EliminarIcon className="w-3.5 h-3.5" /> Eliminar Registro
                     </button>
                  ) : <div />}

                  <div className="flex items-center gap-2.5">
                     <button
                        type="button"
                        onClick={() => {
                           setModalOpen(false);
                           setEditingGroup(null);
                        }}
                        className="rounded-full border border-[#E2EAFD] bg-white hover:bg-[#EEF3FF] text-[#0A1A3F] text-xs font-bold px-4 py-2 transition cursor-pointer"
                     >
                        Cancelar
                     </button>
                     <button
                        type="submit"
                        disabled={submitting}
                        className="rounded-full bg-[#1F6BFF] hover:bg-[#1657D7] text-white text-xs font-black px-5 py-2 shadow-sm transition disabled:opacity-50 cursor-pointer"
                     >
                        {submitting ? 'Guardando...' : 'Guardar Regla'}
                     </button>
                  </div>
               </div>
            </form>
         </Modal>

         {/* Directorio Centralizado de Contactos */}
         <ContactsDirectoryModal
            isOpen={contactsModalOpen}
            onClose={() => setContactsModalOpen(false)}
            entityId={entityId}
            onContactCreated={() => loadRules()}
         />

         {/* Selector Múltiple Rápido de Contactos */}
         <CostCentersModal
            isOpen={ccManagerOpen}
            onClose={() => setCcManagerOpen(false)}
            entityId={entityId}
            costCenters={costCenters}
            onCostCentersChange={setCostCenters}
         />

         <ContactsBatchPickerModal
            isOpen={batchPickerOpen}
            onClose={() => setBatchPickerOpen(false)}
            entityId={entityId}
            onAddContacts={handleAddBatchContacts}
            alreadySelectedRuts={formData.ruts.map((r) => r.rut)}
         />
      </div>
   );
}

