"use strict";

const boom = require("@hapi/boom");
const { Op, QueryTypes } = require("sequelize");
const { sequelize } = require("../libs/sequelize");
const { models } = sequelize;
const AccountingService = require("./accounting.service");
const { ContactTypes, ContactSources } = require("../db/models/entity-contact.model");

const PAYROLL_DOC_TYPES = {
   SLIP: 2001,
   PREVIRED: 2002,
};

const INACTIVE_MARKER = "[INACTIVO]";

const STANDARD_CONCEPTS = [
   // Haberes Imponibles
   { code: "SUELDO_BASE", name: "Sueldo Base", category: "HABER_IMPONIBLE", bucket: "GASTO", defaultAccountCode: "61.04.20" },
   { code: "GRATIFICACION", name: "Gratificación Legal", category: "HABER_IMPONIBLE", bucket: "GASTO", defaultAccountCode: "61.04.20" },
   { code: "HORAS_EXTRAS", name: "Horas Extras", category: "HABER_IMPONIBLE", bucket: "GASTO", defaultAccountCode: "61.04.20" },
   { code: "BONO_IMPONIBLE", name: "Bonos y Comisiones", category: "HABER_IMPONIBLE", bucket: "GASTO", defaultAccountCode: "61.04.20" },
   // Haberes No Imponibles
   { code: "MOVILIZACION", name: "Asignación Movilización", category: "HABER_NO_IMPONIBLE", bucket: "GASTO", defaultAccountCode: "61.04.20" },
   { code: "COLACION", name: "Asignación Colación", category: "HABER_NO_IMPONIBLE", bucket: "GASTO", defaultAccountCode: "61.04.20" },
   { code: "VIATICO", name: "Viáticos / Otros Haberes No Imponibles", category: "HABER_NO_IMPONIBLE", bucket: "GASTO", defaultAccountCode: "61.04.20" },
   // Descuentos Legales (van a Previred 21.12.55)
   { code: "AFP", name: "Cotización AFP", category: "DESCUENTO_LEGAL", bucket: "PREVISIONAL", defaultAccountCode: "21.12.55" },
   { code: "SALUD", name: "Salud (Fonasa / Isapre)", category: "DESCUENTO_LEGAL", bucket: "PREVISIONAL", defaultAccountCode: "21.12.55" },
   { code: "CESANTIA_TRAB", name: "Seguro Cesantía Trabajador (AFC)", category: "DESCUENTO_LEGAL", bucket: "PREVISIONAL", defaultAccountCode: "21.12.55" },
   { code: "APV", name: "APV / Cuenta 2", category: "DESCUENTO_LEGAL", bucket: "PREVISIONAL", defaultAccountCode: "21.12.55" },
   // Impuesto Único (va a 21.13.15)
   { code: "IMPUESTO_UNICO", name: "Impuesto Único 2da Categoría", category: "IMPUESTO_UNICO", bucket: "IMPUESTO_UNICO", defaultAccountCode: "21.13.15" },
   // Otros Descuentos
   { code: "ANTICIPO", name: "Anticipo de Sueldo", category: "OTRO_DESCUENTO", bucket: "ANTICIPO", defaultAccountCode: "11.07.30" },
   { code: "OTRO_DESCUENTO", name: "Otros Descuentos (Préstamos / Varios)", category: "OTRO_DESCUENTO", bucket: "OTRO_DESCUENTO", defaultAccountCode: "11.07.30" },
   // Aportes Patronales (Costo Empresa + Previred 21.12.55)
   { code: "CESANTIA_EMP", name: "Seguro Cesantía Empleador (AFC)", category: "APORTE_PATRONAL", bucket: "PREVISIONAL", defaultAccountCode: "61.04.20" },
   { code: "SIS", name: "Seguro Invalidez y Sobrevivencia (SIS)", category: "APORTE_PATRONAL", bucket: "PREVISIONAL", defaultAccountCode: "61.04.20" },
   { code: "MUTUAL", name: "Mutual / Ley 16.744", category: "APORTE_PATRONAL", bucket: "PREVISIONAL", defaultAccountCode: "61.04.20" },
   { code: "LEY_SANNA", name: "Ley SANNA / Otros Aportes", category: "APORTE_PATRONAL", bucket: "PREVISIONAL", defaultAccountCode: "61.04.20" },
];

const CONCEPT_BY_CODE = new Map(STANDARD_CONCEPTS.map((c) => [c.code, c]));
let docTypesEnsured = false;

function normalizeRut(raw) {
   if (!raw) return "";
   const cleaned = String(raw).replace(/[^0-9kK]/g, "").toUpperCase();
   if (cleaned.length < 2) return String(raw).trim().toUpperCase();
   return `${cleaned.slice(0, -1)}-${cleaned.slice(-1)}`;
}

function getLastDayOfMonth(year, month) {
   const d = new Date(Date.UTC(Number(year), Number(month), 0));
   return d.toISOString().slice(0, 10);
}

function getPreviredDueDate(year, month) {
   const nextMonth = Number(month) === 12 ? 1 : Number(month) + 1;
   const nextYear = Number(month) === 12 ? Number(year) + 1 : Number(year);
   return `${nextYear}-${String(nextMonth).padStart(2, "0")}-13`;
}

function parseEmployeeRow(contact) {
   const rawNotes = String(contact.notes || "");
   const isActive = !rawNotes.includes(INACTIVE_MARKER);
   const cleanNotes = rawNotes.replace(INACTIVE_MARKER, "").trim();
   return {
      id: contact.id,
      entity_id: contact.entity_id,
      rut: contact.rut,
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      address: contact.address,
      is_active: isActive,
      notes: cleanNotes,
      created_at: contact.created_at,
      updated_at: contact.updated_at,
   };
}

class PayrollService {
   async ensurePayrollDocumentTypes() {
      if (docTypesEnsured) return;
      try {
         await models.SiiDocumentType.findOrCreate({
            where: { code: PAYROLL_DOC_TYPES.SLIP },
            defaults: {
               code: PAYROLL_DOC_TYPES.SLIP,
               slug: "remuneracion",
               name: "Liquidación de Sueldo",
            },
         });
         await models.SiiDocumentType.findOrCreate({
            where: { code: PAYROLL_DOC_TYPES.PREVIRED },
            defaults: {
               code: PAYROLL_DOC_TYPES.PREVIRED,
               slug: "previred",
               name: "Cotizaciones Previsionales (Previred)",
            },
         });
         docTypesEnsured = true;
      } catch (err) {
         // Si ya existen por concurrencia, continuar sin bloquear
         docTypesEnsured = true;
      }
   }

   getConceptsCatalog() {
      return STANDARD_CONCEPTS;
   }

   // =========================================================================
   // --- Empleados (reutilizando entity_contacts type = 'TRABAJADOR') ---
   // =========================================================================
   async listEmployees(entityId, { q, activeOnly } = {}) {
      const where = {
         entity_id: entityId,
         type: ContactTypes.TRABAJADOR,
      };
      if (q && String(q).trim()) {
         const term = `%${String(q).trim()}%`;
         where[Op.or] = [
            { name: { [Op.like]: term } },
            { rut: { [Op.like]: term } },
            { email: { [Op.like]: term } },
         ];
      }
      const rows = await models.EntityContact.findAll({
         where,
         order: [["name", "ASC"]],
      });
      const mapped = rows.map(parseEmployeeRow);
      if (activeOnly === true || activeOnly === "true") {
         return mapped.filter((e) => e.is_active);
      }
      return mapped;
   }

   async createEmployee(entityId, payload) {
      const rut = normalizeRut(payload.rut);
      if (!rut) throw boom.badRequest("RUT es requerido");

      const existing = await models.EntityContact.findOne({
         where: { entity_id: entityId, rut },
      });

      const notesVal = [
         payload.is_active === false ? INACTIVE_MARKER : "",
         payload.notes ? String(payload.notes).trim() : "",
      ]
         .filter(Boolean)
         .join(" ")
         .trim() || null;

      if (existing) {
         if (existing.type === ContactTypes.TRABAJADOR) {
            throw boom.conflict(`Ya existe un trabajador con el RUT ${rut}`);
         }
         // Si existía como otro tipo, promover o actualizar a TRABAJADOR
         await existing.update({
            name: payload.name.trim(),
            type: ContactTypes.TRABAJADOR,
            email: payload.email?.trim() || existing.email,
            phone: payload.phone?.trim() || existing.phone,
            address: payload.address?.trim() || existing.address,
            notes: notesVal ?? existing.notes,
         });
         return parseEmployeeRow(existing);
      }

      const created = await models.EntityContact.create({
         entity_id: entityId,
         rut,
         name: payload.name.trim(),
         type: ContactTypes.TRABAJADOR,
         email: payload.email?.trim() || null,
         phone: payload.phone?.trim() || null,
         address: payload.address?.trim() || null,
         source: ContactSources.MANUAL,
         notes: notesVal,
      });

      return parseEmployeeRow(created);
   }

   async updateEmployee(entityId, contactId, payload) {
      const contact = await models.EntityContact.findOne({
         where: { id: contactId, entity_id: entityId, type: ContactTypes.TRABAJADOR },
      });
      if (!contact) throw boom.notFound("Trabajador no encontrado");

      const current = parseEmployeeRow(contact);
      const nextActive = payload.is_active !== undefined ? Boolean(payload.is_active) : current.is_active;
      const nextNotesText = payload.notes !== undefined ? String(payload.notes || "").trim() : current.notes;
      const finalNotes = [nextActive ? "" : INACTIVE_MARKER, nextNotesText].filter(Boolean).join(" ").trim() || null;

      const updates = {
         notes: finalNotes,
      };
      if (payload.name !== undefined) updates.name = payload.name.trim();
      if (payload.rut !== undefined) updates.rut = normalizeRut(payload.rut);
      if (payload.email !== undefined) updates.email = payload.email?.trim() || null;
      if (payload.phone !== undefined) updates.phone = payload.phone?.trim() || null;
      if (payload.address !== undefined) updates.address = payload.address?.trim() || null;

      await contact.update(updates);
      return parseEmployeeRow(contact);
   }

   async bulkUpsertEmployees(entityId, employees = []) {
      const normalizedMap = new Map();
      for (const row of employees) {
         const rut = normalizeRut(row.rut);
         if (!rut) throw boom.badRequest("Todos los trabajadores deben tener un RUT válido");
         normalizedMap.set(rut, { ...row, rut });
      }

      const uniqueRows = Array.from(normalizedMap.values());
      const ruts = uniqueRows.map((r) => r.rut);

      return await sequelize.transaction(async (t) => {
         const existingContacts = await models.EntityContact.findAll({
            where: { entity_id: entityId, rut: { [Op.in]: ruts } },
            transaction: t,
         });
         const byRut = new Map(existingContacts.map((c) => [c.rut, c]));

         let created = 0;
         let updated = 0;
         const items = [];

         for (const row of uniqueRows) {
            const existing = byRut.get(row.rut);
            if (existing) {
               const current = parseEmployeeRow(existing);
               const nextActive = row.is_active !== undefined ? Boolean(row.is_active) : current.is_active;
               const nextNotesText = row.notes !== undefined
                  ? String(row.notes || "").trim()
                  : current.notes;
               const finalNotes = [nextActive ? "" : INACTIVE_MARKER, nextNotesText]
                  .filter(Boolean)
                  .join(" ")
                  .trim() || null;

               await existing.update({
                  name: row.name.trim(),
                  type: ContactTypes.TRABAJADOR,
                  email: row.email !== undefined ? (row.email?.trim() || null) : existing.email,
                  phone: row.phone !== undefined ? (row.phone?.trim() || null) : existing.phone,
                  address: row.address !== undefined ? (row.address?.trim() || null) : existing.address,
                  notes: finalNotes,
               }, { transaction: t });

               updated++;
               items.push(parseEmployeeRow(existing));
            } else {
               const notesVal = [
                  row.is_active === false ? INACTIVE_MARKER : "",
                  row.notes ? String(row.notes).trim() : "",
               ]
                  .filter(Boolean)
                  .join(" ")
                  .trim() || null;

               const createdContact = await models.EntityContact.create({
                  entity_id: entityId,
                  rut: row.rut,
                  name: row.name.trim(),
                  type: ContactTypes.TRABAJADOR,
                  email: row.email?.trim() || null,
                  phone: row.phone?.trim() || null,
                  address: row.address?.trim() || null,
                  source: ContactSources.MANUAL,
                  notes: notesVal,
               }, { transaction: t });

               created++;
               items.push(parseEmployeeRow(createdContact));
            }
         }

         return {
            created,
            updated,
            totalProcessed: uniqueRows.length,
            items,
         };
      });
   }

   async deleteEmployee(entityId, contactId) {
      const contact = await models.EntityContact.findOne({
         where: { id: contactId, entity_id: entityId, type: ContactTypes.TRABAJADOR },
      });
      if (!contact) throw boom.notFound("Trabajador no encontrado");

      const hasSlips = await models.EntitySiiDocument.count({
         where: {
            entity_id: entityId,
            doc_type_code: PAYROLL_DOC_TYPES.SLIP,
            counterparty_rut: contact.rut,
         },
      });
      if (hasSlips > 0) {
         throw boom.badRequest("No se puede eliminar un trabajador con liquidaciones registradas. Puedes desactivarlo.");
      }

      await contact.destroy();
      return { ok: true };
   }

   // =========================================================================
   // --- Liquidaciones de Sueldo y Previred Automático ---
   // =========================================================================
   #computeDirectChipaxTotals(payload) {
      const round = (n) => Math.round((Number(n) || 0) * 100) / 100;
      const liquidoAPagar = round(payload.liquido_a_recibir);
      const afp = round(payload.afp);
      const salud = round(payload.salud);
      const cesantiaTrab = round(payload.cesantia_trabajador);
      const impuestoUnico = round(payload.impuesto_unico);
      const cesantiaEmp = round(payload.cesantia_empleador);
      const sis = round(payload.sis);
      const mutual = round(payload.mutual);

      const totalDescuentosLegales = round(afp + salud + cesantiaTrab);
      const totalAportesPatronales = round(cesantiaEmp + sis + mutual);
      const totalHaberes = round(liquidoAPagar + totalDescuentosLegales + impuestoUnico);
      const totalLeyesSociales = round(totalDescuentosLegales + totalAportesPatronales);
      const costoEmpresa = round(totalHaberes + totalAportesPatronales);

      if (costoEmpresa <= 0) {
         throw boom.badRequest("Ingresa un Líquido a Recibir o montos válidos mayores a $0.");
      }

      const items = [];
      if (totalHaberes > 0) {
         items.push({ concept_code: "SUELDO_BASE", label: "Remuneraciones (Sueldo Bruto)", category: "HABER_IMPONIBLE", bucket: "GASTO", amount: totalHaberes });
      }
      if (cesantiaEmp > 0) {
         items.push({ concept_code: "CESANTIA_EMP", label: "Cesantía Empleador (AP)", category: "APORTE_PATRONAL", bucket: "PREVISIONAL", amount: cesantiaEmp });
      }
      if (sis > 0) {
         items.push({ concept_code: "SIS", label: "Seguro Invalidez SIS (AP)", category: "APORTE_PATRONAL", bucket: "PREVISIONAL", amount: sis });
      }
      if (mutual > 0) {
         items.push({ concept_code: "MUTUAL", label: "Mutual (AP)", category: "APORTE_PATRONAL", bucket: "PREVISIONAL", amount: mutual });
      }

      return {
         items,
         totalHaberesImponibles: totalHaberes,
         totalHaberesNoImponibles: 0,
         totalHaberes,
         totalDescuentosLegales,
         totalImpuestoUnico: impuestoUnico,
         totalAnticipos: 0,
         totalOtrosDescuentos: 0,
         totalAportesPatronales,
         totalLeyesSociales,
         liquidoAPagar,
         costoEmpresa,
      };
   }

   #computeSlipTotals(items = []) {
      let totalHaberesImponibles = 0;
      let totalHaberesNoImponibles = 0;
      let totalDescuentosLegales = 0;
      let totalImpuestoUnico = 0;
      let totalAnticipos = 0;
      let totalOtrosDescuentos = 0;
      let totalAportesPatronales = 0;

      const normalizedItems = [];

      for (const raw of items) {
         const amount = Math.round((Number(raw.amount) || 0) * 100) / 100;
         if (amount <= 0) continue;

         const catalog = raw.concept_code ? CONCEPT_BY_CODE.get(raw.concept_code) : null;
         const category = raw.category || catalog?.category;
         const label = (raw.label || catalog?.name || raw.concept_code || "Ítem Remuneración").trim();
         const bucket = raw.bucket || catalog?.bucket || "GASTO";

         if (!category) {
            throw boom.badRequest(`Categoría inválida o faltante para el ítem "${label}"`);
         }

         if (category === "HABER_IMPONIBLE") totalHaberesImponibles += amount;
         else if (category === "HABER_NO_IMPONIBLE") totalHaberesNoImponibles += amount;
         else if (category === "DESCUENTO_LEGAL") totalDescuentosLegales += amount;
         else if (category === "IMPUESTO_UNICO") totalImpuestoUnico += amount;
         else if (category === "OTRO_DESCUENTO") {
            if (bucket === "ANTICIPO" || raw.concept_code === "ANTICIPO") {
               totalAnticipos += amount;
            } else {
               totalOtrosDescuentos += amount;
            }
         } else if (category === "APORTE_PATRONAL") totalAportesPatronales += amount;

         normalizedItems.push({
            concept_code: raw.concept_code || null,
            label,
            category,
            bucket,
            amount,
            account_id: raw.account_id ? Number(raw.account_id) : null,
            cost_center: raw.cost_center ? String(raw.cost_center).trim() : null,
         });
      }

      const round = (n) => Math.round(n * 100) / 100;
      const totalHaberes = round(totalHaberesImponibles + totalHaberesNoImponibles);
      const totalDescuentos = round(totalDescuentosLegales + totalImpuestoUnico + totalAnticipos + totalOtrosDescuentos);
      const liquidoAPagar = round(totalHaberes - totalDescuentos);
      const totalLeyesSociales = round(totalDescuentosLegales + totalAportesPatronales);
      const costoEmpresa = round(totalHaberes + totalAportesPatronales);

      if (costoEmpresa <= 0) {
         throw boom.badRequest("La liquidación debe tener al menos un haber mayor a $0.");
      }
      if (liquidoAPagar < 0) {
         throw boom.badRequest(`El líquido a pagar no puede ser negativo ($${liquidoAPagar}). Revisa los descuentos.`);
      }

      return {
         items: normalizedItems,
         totalHaberesImponibles: round(totalHaberesImponibles),
         totalHaberesNoImponibles: round(totalHaberesNoImponibles),
         totalHaberes,
         totalDescuentosLegales: round(totalDescuentosLegales),
         totalImpuestoUnico: round(totalImpuestoUnico),
         totalAnticipos: round(totalAnticipos),
         totalOtrosDescuentos: round(totalOtrosDescuentos),
         totalAportesPatronales: round(totalAportesPatronales),
         totalLeyesSociales,
         liquidoAPagar,
         costoEmpresa,
      };
   }

   async #syncPreviredDocument(entityId, periodYear, periodMonth, transaction) {
      const sumRows = await sequelize.query(
         `SELECT COALESCE(SUM(amount_tax_no_credit), 0) AS total_previred
          FROM entity_sii_documents
          WHERE entity_id = :entityId
            AND doc_type_code = :slipCode
            AND period_year = :periodYear
            AND period_month = :periodMonth`,
         {
            replacements: {
               entityId,
               slipCode: PAYROLL_DOC_TYPES.SLIP,
               periodYear: Number(periodYear),
               periodMonth: Number(periodMonth),
            },
            type: QueryTypes.SELECT,
            transaction,
         }
      );

      const totalPrevired = Math.round(Number(sumRows[0]?.total_previred || 0) * 100) / 100;
      const externalKey = `PREVIRED_${entityId}_${periodYear}_${periodMonth}`;
      const folio = Number(`${periodYear}${String(periodMonth).padStart(2, "0")}`);

      const existing = await models.EntitySiiDocument.findOne({
         where: {
            entity_id: entityId,
            doc_type_code: PAYROLL_DOC_TYPES.PREVIRED,
            external_key: externalKey,
         },
         transaction,
      });

      if (existing) {
         const [paidRow] = await sequelize.query(
            `SELECT COALESCE(SUM(amount_applied), 0) AS paid FROM bank_transaction_documents WHERE entity_sii_document_id = :docId`,
            { replacements: { docId: existing.id }, type: QueryTypes.SELECT, transaction }
         );
         const paid = Number(paidRow?.paid || 0);

         if (totalPrevired <= 0) {
            if (paid > 0) {
               throw boom.badRequest("No se puede dejar Previred en $0 porque ya tiene pagos bancarios conciliados en este período.");
            }
            await existing.destroy({ transaction });
            return null;
         }
         if (totalPrevired < paid) {
            throw boom.badRequest(`El monto de Previred ($${totalPrevired}) no puede ser menor a lo ya pagado en banco ($${paid}).`);
         }
         await existing.update(
            {
               total_amount: totalPrevired,
               amount_net: totalPrevired,
            },
            { transaction }
         );
         return existing;
      }

      if (totalPrevired <= 0) return null;

      return models.EntitySiiDocument.create(
         {
            entity_id: entityId,
            doc_type_code: PAYROLL_DOC_TYPES.PREVIRED,
            counterparty_rut: "PREVIRED",
            counterparty_name: `Previred Leyes Sociales ${String(periodMonth).padStart(2, "0")}/${periodYear}`,
            source: "MANUAL",
            external_key: externalKey,
            folio,
            issue_date: getLastDayOfMonth(periodYear, periodMonth),
            due_date: getPreviredDueDate(periodYear, periodMonth),
            period_year: Number(periodYear),
            period_month: Number(periodMonth),
            state_id: 1,
            operationType: "EXPENSE",
            total_amount: totalPrevired,
            amount_net: totalPrevired,
            amount_vat: 0,
            amount_exempt: totalPrevired,
         },
         { transaction }
      );
   }

   async createSlip(entityId, payload) {
      await this.ensurePayrollDocumentTypes();

      const employee = await models.EntityContact.findOne({
         where: { id: payload.employee_contact_id, entity_id: entityId, type: ContactTypes.TRABAJADOR },
      });
      if (!employee) throw boom.notFound("Trabajador no encontrado en esta entidad");

      const periodYear = Number(payload.period_year);
      const periodMonth = Number(payload.period_month);
      const issueDate = payload.issue_date || getLastDayOfMonth(periodYear, periodMonth);
      const defaultCostCenter = payload.cost_center ? String(payload.cost_center).trim() : null;

      const calc = payload.items && payload.items.length > 0
         ? this.#computeSlipTotals(payload.items)
         : this.#computeDirectChipaxTotals(payload);

      const accountingService = new AccountingService();
      await accountingService.ensureDefaultPlan(entityId);
      const allAccounts = await models.AccountingAccount.findAll({ where: { entity_id: entityId } });
      const accountById = new Map(allAccounts.map((a) => [a.id, a]));
      const accountByCode = new Map(allAccounts.map((a) => [a.code, a]));

      const defaultExpenseAcc =
         (payload.expense_account_id && accountById.get(Number(payload.expense_account_id))) ||
         accountByCode.get("61.04.20") ||
         allAccounts.find((a) => a.type === "GASTOS" && !a.is_title && a.is_active);
      const remunPorPagarAcc = accountByCode.get("21.12.10") || allAccounts.find((a) => a.name.toLowerCase().includes("remuneraciones por pagar"));
      const previredPorPagarAcc = accountByCode.get("21.12.55") || allAccounts.find((a) => a.name.toLowerCase().includes("cotizaciones previsionales"));
      const impUnicoAcc = accountByCode.get("21.13.15") || allAccounts.find((a) => a.name.toLowerCase().includes("impuesto unico"));
      const anticipoAcc = accountByCode.get("11.07.30") || allAccounts.find((a) => a.name.toLowerCase().includes("anticipo remuneraciones"));

      if (!defaultExpenseAcc || !remunPorPagarAcc) {
         throw boom.badRequest("Faltan cuentas contables base de Remuneraciones (61.04.20 o 21.12.10) en el Plan de Cuentas.");
      }

      const folio = Number(`${periodYear}${String(periodMonth).padStart(2, "0")}`);
      const externalKey = `PAYROLL_${entityId}_${periodYear}_${periodMonth}_${employee.rut}`;

      const dup = await models.EntitySiiDocument.findOne({
         where: {
            entity_id: entityId,
            doc_type_code: PAYROLL_DOC_TYPES.SLIP,
            counterparty_rut: employee.rut,
            period_year: periodYear,
            period_month: periodMonth,
         },
      });
      if (dup) {
         throw boom.conflict(`Ya existe una liquidación para ${employee.name} en el período ${String(periodMonth).padStart(2, "0")}/${periodYear}.`);
      }

      const t = await sequelize.transaction();
      try {
         const doc = await models.EntitySiiDocument.create(
            {
               entity_id: entityId,
               doc_type_code: PAYROLL_DOC_TYPES.SLIP,
               counterparty_rut: employee.rut,
               counterparty_name: employee.name,
               source: "MANUAL",
               external_key: externalKey,
               folio,
               issue_date: issueDate,
               period_year: periodYear,
               period_month: periodMonth,
               state_id: 1,
               operationType: "EXPENSE",
               total_amount: calc.liquidoAPagar,
               amount_net: calc.costoEmpresa,
               amount_vat: 0,
               amount_exempt: calc.totalAnticipos + calc.totalOtrosDescuentos,
               amount_tax_no_credit: calc.totalLeyesSociales,
               other_tax_value: calc.totalImpuestoUnico,
               accounting_account_id: defaultExpenseAcc.id,
               nce_nde_reference: defaultCostCenter,
            },
            { transaction: t }
         );

         // Armar asiento contable de devengo (Resultado al Debe vs Pasivos al Haber)
         const entryItems = [];
         const periodoStr = `${String(periodMonth).padStart(2, "0")}/${periodYear}`;

         // 1. DEBE: Haberes + Aportes Patronales (Costo Empresa)
         for (const it of calc.items) {
            if (["HABER_IMPONIBLE", "HABER_NO_IMPONIBLE", "APORTE_PATRONAL"].includes(it.category)) {
               const targetAcc = (it.account_id && accountById.get(it.account_id)) || defaultExpenseAcc;
               entryItems.push({
                  account_id: targetAcc.id,
                  description: `${it.label} (${periodoStr})`,
                  debit: it.amount,
                  credit: 0,
                  counterparty_rut: employee.rut,
                  counterparty_name: employee.name,
                  cost_center: it.cost_center || defaultCostCenter,
               });
            }
         }

         // 2. HABER: Líquido a Pagar -> 21.12.10 Remuneraciones Por Pagar (Sub-auxiliar por RUT)
         if (calc.liquidoAPagar > 0) {
            entryItems.push({
               account_id: remunPorPagarAcc.id,
               description: `Líquido a Pagar ${periodoStr} - ${employee.name}`,
               debit: 0,
               credit: calc.liquidoAPagar,
               counterparty_rut: employee.rut,
               counterparty_name: employee.name,
               cost_center: defaultCostCenter,
            });
         }

         // 3. HABER: Leyes Sociales -> 21.12.55 Cotizaciones Previsionales Por pagar
         if (calc.totalLeyesSociales > 0) {
            if (!previredPorPagarAcc) {
               throw boom.badRequest("No se encontró la cuenta 21.12.55 Cotizaciones Previsionales Por pagar.");
            }
            entryItems.push({
               account_id: previredPorPagarAcc.id,
               description: `Leyes Sociales Previred ${periodoStr} - ${employee.name}`,
               debit: 0,
               credit: calc.totalLeyesSociales,
               counterparty_rut: employee.rut,
               counterparty_name: employee.name,
               cost_center: defaultCostCenter,
            });
         }

         // 4. HABER: Impuesto Único -> 21.13.15 Impuesto Unico Trabajadores
         if (calc.totalImpuestoUnico > 0) {
            if (!impUnicoAcc) {
               throw boom.badRequest("No se encontró la cuenta 21.13.15 Impuesto Unico Trabajadores.");
            }
            entryItems.push({
               account_id: impUnicoAcc.id,
               description: `Impuesto Único ${periodoStr} - ${employee.name}`,
               debit: 0,
               credit: calc.totalImpuestoUnico,
               counterparty_rut: employee.rut,
               counterparty_name: employee.name,
               cost_center: defaultCostCenter,
            });
         }

         // 5. HABER: Anticipos -> 11.07.30 Anticipo Remuneraciones
         if (calc.totalAnticipos > 0) {
            const acc = anticipoAcc || remunPorPagarAcc;
            entryItems.push({
               account_id: acc.id,
               description: `Descuento Anticipo ${periodoStr} - ${employee.name}`,
               debit: 0,
               credit: calc.totalAnticipos,
               counterparty_rut: employee.rut,
               counterparty_name: employee.name,
               cost_center: defaultCostCenter,
            });
         }

         // 6. HABER: Otros descuentos
         if (calc.totalOtrosDescuentos > 0) {
            for (const it of calc.items) {
               if (it.category === "OTRO_DESCUENTO" && it.bucket !== "ANTICIPO" && it.concept_code !== "ANTICIPO") {
                  const acc = (it.account_id && accountById.get(it.account_id)) || anticipoAcc || remunPorPagarAcc;
                  entryItems.push({
                     account_id: acc.id,
                     description: `${it.label} (${periodoStr})`,
                     debit: 0,
                     credit: it.amount,
                     counterparty_rut: employee.rut,
                     counterparty_name: employee.name,
                     cost_center: it.cost_center || defaultCostCenter,
                  });
               }
            }
         }

         await accountingService.createEntry(entityId, {
            entry_date: issueDate,
            concept: `Liquidación de Sueldo ${periodoStr} - ${employee.name}`,
            source_type: "OTHER",
            source_id: doc.id,
            items: entryItems,
            transaction: t,
         });

         await this.#syncPreviredDocument(entityId, periodYear, periodMonth, t);

         await t.commit();
         return this.getSlipById(entityId, doc.id);
      } catch (err) {
         await t.rollback();
         throw err;
      }
   }

   async listSlips(entityId, { period_year, period_month, employee_rut, status, q, include_previred = "true" } = {}) {
      await this.ensurePayrollDocumentTypes();

      const codes = include_previred === "false" ? [PAYROLL_DOC_TYPES.SLIP] : [PAYROLL_DOC_TYPES.SLIP, PAYROLL_DOC_TYPES.PREVIRED];
      const filters = ["d.entity_id = :entityId", "d.doc_type_code IN (:codes)"];
      const replacements = { entityId, codes };

      if (period_year) {
         filters.push("d.period_year = :periodYear");
         replacements.periodYear = Number(period_year);
      }
      if (period_month) {
         filters.push("d.period_month = :periodMonth");
         replacements.periodMonth = Number(period_month);
      }
      if (employee_rut) {
         filters.push("d.counterparty_rut = :employeeRut");
         replacements.employeeRut = normalizeRut(employee_rut);
      }
      if (q && String(q).trim()) {
         filters.push("(d.counterparty_name LIKE :q OR d.counterparty_rut LIKE :q)");
         replacements.q = `%${String(q).trim()}%`;
      }

      const sql = `
         SELECT
            d.*,
            aa.code AS expense_account_code,
            aa.name AS expense_account_name,
            COALESCE(p.paid_amount, 0) AS paid_amount,
            GREATEST(d.total_amount - COALESCE(p.paid_amount, 0), 0) AS remaining_amount
         FROM entity_sii_documents d
         LEFT JOIN accounting_accounts aa ON aa.id = d.accounting_account_id
         LEFT JOIN (
            SELECT entity_sii_document_id, SUM(amount_applied) AS paid_amount
            FROM bank_transaction_documents
            GROUP BY entity_sii_document_id
         ) p ON p.entity_sii_document_id = d.id
         WHERE ${filters.join(" AND ")}
         ORDER BY d.period_year DESC, d.period_month DESC, d.doc_type_code ASC, d.counterparty_name ASC
      `;

      const rows = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

      const mapped = rows.map((r) => {
         const totalAmount = Number(r.total_amount || 0);
         const paidAmount = Number(r.paid_amount || 0);
         const remainingAmount = Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100);
         const paymentStatus = remainingAmount <= 0.01 ? "PAID" : paidAmount > 0 ? "PARTIAL" : "PENDING";
         return {
            id: r.id,
            entity_id: r.entity_id,
            doc_type_code: Number(r.doc_type_code),
            is_previred: Number(r.doc_type_code) === PAYROLL_DOC_TYPES.PREVIRED,
            counterparty_rut: r.counterparty_rut,
            counterparty_name: r.counterparty_name,
            folio: r.folio,
            issue_date: r.issue_date,
            due_date: r.due_date,
            period_year: r.period_year,
            period_month: r.period_month,
            cost_center: r.nce_nde_reference || null,
            expense_account_id: r.accounting_account_id || null,
            expense_account_code: r.expense_account_code || null,
            expense_account_name: r.expense_account_name || null,
            liquido_a_pagar: totalAmount,
            costo_empresa: Number(r.amount_net || totalAmount),
            leyes_sociales: Number(r.amount_tax_no_credit || 0),
            impuesto_unico: Number(r.other_tax_value || 0),
            otros_descuentos: Number(r.amount_exempt || 0),
            paid_amount: paidAmount,
            remaining_amount: remainingAmount,
            payment_status: paymentStatus,
         };
      });

      const filtered = status
         ? mapped.filter((r) => r.payment_status === String(status).toUpperCase())
         : mapped;

      const slipsOnly = filtered.filter((r) => !r.is_previred);
      const kpis = {
         count: slipsOnly.length,
         total_costo_empresa: slipsOnly.reduce((s, r) => s + r.costo_empresa, 0),
         total_liquido: slipsOnly.reduce((s, r) => s + r.liquido_a_pagar, 0),
         total_leyes_sociales: slipsOnly.reduce((s, r) => s + r.leyes_sociales, 0),
         total_pagado: slipsOnly.reduce((s, r) => s + r.paid_amount, 0),
         total_pendiente: slipsOnly.reduce((s, r) => s + r.remaining_amount, 0),
      };

      return { items: filtered, kpis };
   }

   async getSlipById(entityId, docId) {
      const doc = await models.EntitySiiDocument.findOne({
         where: {
            id: docId,
            entity_id: entityId,
            doc_type_code: { [Op.in]: [PAYROLL_DOC_TYPES.SLIP, PAYROLL_DOC_TYPES.PREVIRED] },
         },
      });
      if (!doc) throw boom.notFound("Liquidación no encontrada");

      const [paidRow] = await sequelize.query(
         `SELECT COALESCE(SUM(amount_applied), 0) AS paid FROM bank_transaction_documents WHERE entity_sii_document_id = :docId`,
         { replacements: { docId: doc.id }, type: QueryTypes.SELECT }
      );
      const paidAmount = Number(paidRow?.paid || 0);
      const totalAmount = Number(doc.total_amount || 0);

      const entry = await models.AccountingEntry.findOne({
         where: { entity_id: entityId, source_type: "OTHER", source_id: doc.id, status: "POSTED" },
         include: [
            {
               model: models.AccountingEntryItem,
               as: "items",
               include: [{ model: models.AccountingAccount, as: "account", attributes: ["id", "code", "name", "type"] }],
            },
         ],
      });

      const reconciliations = await sequelize.query(
         `SELECT btd.id, btd.amount_applied, bt.id AS bank_transaction_id, bt.issued_at, bt.description, bt.amount AS tx_amount,
                 eba.bank_name, eba.account_number
          FROM bank_transaction_documents btd
          JOIN entity_bank_transactions bt ON bt.id = btd.entity_bank_transaction_id
          LEFT JOIN entity_bank_accounts eba ON eba.id = bt.entity_bank_account_id
          WHERE btd.entity_sii_document_id = :docId
          ORDER BY bt.issued_at DESC`,
         { replacements: { docId: doc.id }, type: QueryTypes.SELECT }
      );

      return {
         id: doc.id,
         doc_type_code: doc.doc_type_code,
         counterparty_rut: doc.counterparty_rut,
         counterparty_name: doc.counterparty_name,
         folio: doc.folio,
         issue_date: doc.issue_date,
         period_year: doc.period_year,
         period_month: doc.period_month,
         cost_center: doc.nce_nde_reference || null,
         liquido_a_pagar: totalAmount,
         costo_empresa: Number(doc.amount_net || totalAmount),
         leyes_sociales: Number(doc.amount_tax_no_credit || 0),
         impuesto_unico: Number(doc.other_tax_value || 0),
         otros_descuentos: Number(doc.amount_exempt || 0),
         paid_amount: paidAmount,
         remaining_amount: Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100),
         accounting_entry: entry || null,
         reconciliations,
      };
   }

   async getEmployeeLedger(entityId, contactId) {
      const contact = await models.EntityContact.findOne({
         where: { id: contactId, entity_id: entityId, type: ContactTypes.TRABAJADOR },
      });
      if (!contact) throw boom.notFound("Trabajador no encontrado");

      const { items } = await this.listSlips(entityId, {
         employee_rut: contact.rut,
         include_previred: "false",
      });

      const summary = {
         total_costo_empresa: items.reduce((s, r) => s + r.costo_empresa, 0),
         total_devengado_liquido: items.reduce((s, r) => s + r.liquido_a_pagar, 0),
         total_pagado: items.reduce((s, r) => s + r.paid_amount, 0),
         saldo_pendiente: items.reduce((s, r) => s + r.remaining_amount, 0),
      };

      return {
         employee: parseEmployeeRow(contact),
         summary,
         slips: items,
      };
   }

   async deleteSlip(entityId, docId) {
      const doc = await models.EntitySiiDocument.findOne({
         where: { id: docId, entity_id: entityId, doc_type_code: PAYROLL_DOC_TYPES.SLIP },
      });
      if (!doc) throw boom.notFound("Liquidación no encontrada");

      const reconCount = await models.BankTransactionDocument.count({
         where: { entity_sii_document_id: doc.id },
      });
      if (reconCount > 0) {
         throw boom.badRequest("No se puede eliminar una liquidación que ya tiene pagos bancarios conciliados. Desconcilia primero.");
      }

      const t = await sequelize.transaction();
      try {
         await models.AccountingEntry.update(
            { status: "ANNULLED" },
            {
               where: { entity_id: entityId, source_type: "OTHER", source_id: doc.id, status: "POSTED" },
               transaction: t,
            }
         );
         const { period_year, period_month } = doc;
         await doc.destroy({ transaction: t });

         if (period_year && period_month) {
            await this.#syncPreviredDocument(entityId, period_year, period_month, t);
         }

         await t.commit();
         return { ok: true };
      } catch (err) {
         await t.rollback();
         throw err;
      }
   }
}

module.exports = PayrollService;
