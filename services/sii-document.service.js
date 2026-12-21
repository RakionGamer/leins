"use strict";

const { Op, QueryTypes } = require('sequelize');
const Boom = require('@hapi/boom');
const { models, sequelize } = require('../libs/sequelize');

const ALLOWED_EXPENSE_DOC_TYPES = new Set([33, 39, 1002]);

function documentReconcileAmountSql(alias) {
   return `CASE
      WHEN ${alias}.doc_type_code IN (1001,1002)
       AND COALESCE(${alias}.amount_net,0) > COALESCE(${alias}.amount_tax_no_credit,0)
       AND COALESCE(${alias}.amount_tax_no_credit,0) > 0
         THEN COALESCE(${alias}.amount_net,0) - COALESCE(${alias}.amount_tax_no_credit,0)
      WHEN COALESCE(${alias}.total_amount, 0) = 0
         THEN COALESCE(${alias}.amount_exempt, 0) + COALESCE(${alias}.amount_net, 0) + COALESCE(${alias}.amount_vat, 0)
      ELSE COALESCE(${alias}.total_amount,0)
   END`;
}

function assertExpenseDocType(payload = {}) {
   if (String(payload.operation_type || '').toUpperCase() !== 'EXPENSE') return;

   const raw = payload.doc_type_code;
   if (raw === null || raw === undefined || raw === '') return;

   const parsed = Number(raw);
   if (!Number.isInteger(parsed) || !ALLOWED_EXPENSE_DOC_TYPES.has(parsed)) {
      throw Boom.badRequest('para egresos solo se permite BOLETAS (39), FACTURA (33), BOLETA DE HONORARIOS RECIBIDA (1002) o RECIBO (null)');
   }
}

class SiiDocumentsService {
   constructor() {
   }

   // metodo para registrar un ingreso manual
   async createManual(data) {
      assertExpenseDocType(data);

      const documentData = {
         ...data,
         source: 'MANUAL',
         state_id: data.state_id || 1
      };

      const newDoc = await models.EntitySiiDocument.create(documentData);
      return newDoc;
   }

   // metodo para actualizar un documento existente
   async update(id, changes) {
      const doc = await models.EntitySiiDocument.findByPk(id);
      if (!doc) throw Boom.notFound('documento no encontrado');

      if (doc.source !== 'MANUAL') {
         throw Boom.unauthorized('no esta permitido modificar documentos oficiales del sii');
      }

      assertExpenseDocType(changes);

      await doc.update(changes);
      return doc;
   }

   async getById(id) {
      const doc = await models.EntitySiiDocument.findByPk(id);
      if (!doc) throw Boom.notFound('documento no encontrado');
      return doc;
   }

   // metodo para eliminar
   async delete(id) {
      const doc = await this.getById(id);

      if (doc.source !== 'MANUAL') {
         throw Boom.unauthorized('no esta permitido eliminar documentos oficiales del sii');
      }

      await doc.destroy();
      return { id };
   }

   async linkCreditNote(id, referenceFolio) {
      const doc = await this.getById(id);
      if (doc.doc_type_code !== 61) {
         throw Boom.badRequest('solo se pueden vincular Notas de Crédito (tipo 61)');
      }

      await models.EntitySiiDocument.update(
         { nce_nde_reference: referenceFolio },
         { where: { id } }
      );

      return await this.getById(id);
   }

   // construye where/attributes/order compartidos entre listado paginado y exportacion csv
   _buildListQuery({ entity_id, type, exclude_type, excludeType, q, folio, client, source, operation_type, month, from, to, sort = 'issue_date', order = 'desc', pendingOnly = false, status, reconciliation_status, classification_status, centralization_status }) {
      const where = {};
      const parsedEntityId = Number(entity_id);
      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
         throw Boom.badRequest('entity_id es requerido');
      }
      where.entity_id = parsedEntityId;

      // logica de retrocompatibilidad: 
      // los datos antiguos en bd tienen operation_type nulo.
      if (operation_type) {
         const op = String(operation_type).toUpperCase();
         if (!where[Op.and]) where[Op.and] = [];

         if (op === 'INCOME') {
            where[Op.and].push({
               [Op.or]: [
                  { operationType: 'INCOME' },
                  { operationType: 'income' },
                  { operationType: 'VENTA' },
                  { operationType: 'VENTAS' },
                  { operationType: 'venta' },
                  { operationType: 'ventas' },
                  { operationType: null, doc_type_code: [39, 41, 48, 1001] },
                  {
                     operationType: null,
                     doc_type_code: [33, 34, 61],
                     received_date: null,
                     purchase_type: null,
                  },
               ]
            });
         } else if (op === 'EXPENSE') {
            where[Op.and].push({
               [Op.or]: [
                  { operationType: 'EXPENSE' },
                  { operationType: 'expense' },
                  { operationType: 'COMPRA' },
                  { operationType: 'COMPRAS' },
                  { operationType: 'compra' },
                  { operationType: 'compras' },
                  { operationType: null, doc_type_code: 1002 },
                  {
                     operationType: null,
                     doc_type_code: [33, 34, 61],
                     [Op.or]: [
                        { received_date: { [Op.ne]: null } },
                        { purchase_type: { [Op.ne]: null } },
                     ],
                  },
                  { operationType: null, doc_type_code: null }
               ]
            });
         }
      }

      if (type) {
         if (type === 'null') {
            where.doc_type_code = null;
         } else if (String(type).includes(',')) {
            const codes = String(type).split(',').map((s) => Number(s.trim())).filter(Number.isInteger);
            where.doc_type_code = { [Op.in]: codes };
         } else {
            where.doc_type_code = Number(type);
         }
      }

      const rawExclude = exclude_type || excludeType;
      if (rawExclude) {
         const excludeCodes = String(rawExclude).split(',').map((s) => Number(s.trim())).filter(Number.isInteger);
         if (excludeCodes.length > 0) {
            if (where.doc_type_code && typeof where.doc_type_code === 'object') {
               where.doc_type_code = {
                  ...where.doc_type_code,
                  [Op.notIn]: excludeCodes,
               };
            } else if (where.doc_type_code != null) {
               if (excludeCodes.includes(Number(where.doc_type_code))) {
                  where.doc_type_code = -1; // force no match
               }
            } else {
               where.doc_type_code = {
                  [Op.or]: [
                     { [Op.notIn]: excludeCodes },
                     { [Op.is]: null }
                  ]
               };
            }
         }
      }

      const query = String(q || '').trim();
      if (query) {
         if (!where[Op.and]) where[Op.and] = [];
         const like = `%${query}%`;
         const queryNum = Number(query);
         const folioConditions = [
            sequelize.where(sequelize.literal('CAST(`EntitySiiDocument`.`folio` AS CHAR)'), { [Op.like]: like }),
            sequelize.where(sequelize.literal('CAST(`EntitySiiDocument`.`nce_nde_reference` AS CHAR)'), { [Op.like]: like }),
         ];
         if (Number.isInteger(queryNum)) {
            folioConditions.push({ folio: queryNum });
         }
         where[Op.and].push({
            [Op.or]: [
               ...folioConditions,
               { counterparty_rut: { [Op.like]: like } },
               { counterparty_name: { [Op.like]: like } },
            ],
         });
      }

      const folioQuery = String(folio || '').trim();
      if (folioQuery) {
         if (!where[Op.and]) where[Op.and] = [];
         const folioNum = Number(folioQuery);
         const conds = [
            sequelize.where(sequelize.literal('CAST(`EntitySiiDocument`.`folio` AS CHAR)'), {
               [Op.like]: `%${folioQuery}%`,
            }),
            sequelize.where(sequelize.literal('CAST(`EntitySiiDocument`.`nce_nde_reference` AS CHAR)'), {
               [Op.like]: `%${folioQuery}%`,
            }),
         ];
         if (Number.isInteger(folioNum)) {
            conds.push({ folio: folioNum });
         }
         where[Op.and].push(conds.length > 1 ? { [Op.or]: conds } : conds[0]);
      }

      const clientQuery = String(client || '').trim();
      if (clientQuery) {
         if (!where[Op.and]) where[Op.and] = [];
         const like = `%${clientQuery}%`;
         where[Op.and].push({
            [Op.or]: [
               { counterparty_rut: { [Op.like]: like } },
               { counterparty_name: { [Op.like]: like } },
            ],
         });
      }

      if (source) {
         const s = String(source).toUpperCase();
         if (s === 'SII') {
            where.source = { [Op.or]: ['SII', null] };
         } else {
            where.source = s;
         }
      }

      const toYMD = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const parseYMD = (s) => {
         const [y, m, d] = String(s).split('-').map(Number);
         if (!y || !m || !d) return null;
         return { y, m, d };
      };

      const setRange = (startStr, endStr) => {
         if (!where[Op.and]) where[Op.and] = [];
         const op = String(operation_type || '').toUpperCase();
         const dateFields = op === 'EXPENSE'
            ? [
               sequelize.literal('DATE(`EntitySiiDocument`.`issue_date`)'),
               sequelize.literal('DATE(`EntitySiiDocument`.`received_date`)'),
            ]
            : [sequelize.literal('DATE(`EntitySiiDocument`.`issue_date`)')];

         const makeDateCondition = (dateField) => {
            if (startStr && endStr && startStr === endStr) {
               return sequelize.where(dateField, startStr);
            }

            const range = {};
            if (startStr) range[Op.gte] = startStr;
            if (endStr) range[Op.lte] = endStr;
            return sequelize.where(dateField, range);
         };

         if (!startStr && !endStr) return;

         const conditions = dateFields.map(makeDateCondition);
         if (startStr && endStr && startStr === endStr) {
            where[Op.and].push(conditions.length > 1 ? { [Op.or]: conditions } : conditions[0]);
            return;
         }

         where[Op.and].push(conditions.length > 1 ? { [Op.or]: conditions } : conditions[0]);
      };

      if (month) {
         const mm = parseYMD(`${month}-01`);
         if (!mm) throw Boom.badRequest('parametro "month" invalido; esperado yyyy-mm');
         const start = toYMD(mm.y, mm.m, 1);
         const monthEnd = new Date(Date.UTC(mm.y, mm.m, 0));
         const end = toYMD(monthEnd.getUTCFullYear(), monthEnd.getUTCMonth() + 1, monthEnd.getUTCDate());
         setRange(start, end);
      } else if (from || to) {
         const f = from ? parseYMD(from) : null;
         const t = to ? parseYMD(to) : null;
         if (from && !f) throw Boom.badRequest('parametro "from" invalido; esperado yyyy-mm-dd');
         if (to && !t) throw Boom.badRequest('parametro "to" invalido; esperado yyyy-mm-dd');

         const startStr = f ? toYMD(f.y, f.m, f.d) : null;
         const endStr = t ? toYMD(t.y, t.m, t.d) : null;

         if (startStr && endStr && startStr > endStr) {
            throw Boom.badRequest('rango de fechas invalido: "from" debe ser menor o igual que "to"');
         }
         setRange(startStr, endStr);
      }

      const sortMap = {
         issue_date: 'issue_date',
         folio: 'folio',
         total_amount: 'total_amount',
         doc_type_code: 'doc_type_code',
         counterparty_rut: 'counterparty_rut',
         counterparty_name: 'counterparty_name',
         amount_net: 'amount_net',
         amount_tax_no_credit: 'amount_tax_no_credit',
         created_at: 'created_at',
         updated_at: 'updated_at',
      };
      const sortCol = sortMap[sort] || 'issue_date';
      const dir = String(order).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

      const baseAlias = models.EntitySiiDocument.name || 'EntitySiiDocument';
      const baseQuoted = `\`${baseAlias}\``;
      const appliedSumSQL =
         `(SELECT COALESCE(SUM(btd.amount_applied),0)
         FROM bank_transaction_documents btd
         WHERE btd.entity_sii_document_id = ${baseQuoted}.id)`;
      const creditNotesSumSQL = 
         `(SELECT COALESCE(SUM(ABS(cn.total_amount)),0)
         FROM entity_sii_documents cn
         WHERE cn.entity_id = ${baseQuoted}.entity_id
           AND cn.doc_type_code = 61
           AND cn.counterparty_rut = ${baseQuoted}.counterparty_rut
           AND CAST(cn.nce_nde_reference AS UNSIGNED) = CAST(${baseQuoted}.folio AS UNSIGNED))`;
      const reconcileAmountSQL = documentReconcileAmountSql(baseQuoted);
      const remainingSQL = `((${reconcileAmountSQL}) - ${appliedSumSQL} - ${creditNotesSumSQL})`;
      const totalAmountSQL = `COALESCE(${baseQuoted}.total_amount, 0)`;

      const classificationRuleSubquery = `COALESCE(${baseQuoted}.accounting_account_id, (SELECT ar.account_id FROM accounting_counterparty_rules ar WHERE ar.entity_id = ${baseQuoted}.entity_id AND UPPER(ar.counterparty_rut) = UPPER(${baseQuoted}.counterparty_rut) LIMIT 1))`;

      const reconStatus = String(reconciliation_status || status || '').toLowerCase();
      if (reconStatus === 'paid' || reconStatus === 'reconciled') {
         if (!where[Op.and]) where[Op.and] = [];
         where[Op.and].push(
            sequelize.where(sequelize.literal(remainingSQL), { [Op.lte]: 0 }),
            { doc_type_code: { [Op.ne]: 61 } }
         );
      } else if (reconStatus === 'pending' || reconStatus === 'unreconciled') {
         if (!where[Op.and]) where[Op.and] = [];
         where[Op.and].push(
            sequelize.where(sequelize.literal(remainingSQL), { [Op.gt]: 0 }),
            { doc_type_code: { [Op.ne]: 61 } }
         );
      } else if (pendingOnly) {
         if (!where[Op.and]) where[Op.and] = [];
         where[Op.and].push(
            sequelize.where(sequelize.literal(remainingSQL), { [Op.gt]: 0 })
         );
         if (!type) {
            where[Op.and].push({
               [Op.or]: [
                  { doc_type_code: { [Op.notIn]: [56, 61] } },
                  { doc_type_code: null }
               ]
            });
         }
      }

      const classStatus = String(classification_status || '').toLowerCase();
      if (classStatus === 'classified') {
         if (!where[Op.and]) where[Op.and] = [];
         where[Op.and].push(
            sequelize.where(sequelize.literal(classificationRuleSubquery), { [Op.ne]: null })
         );
      } else if (classStatus === 'unclassified') {
         if (!where[Op.and]) where[Op.and] = [];
         where[Op.and].push(
            sequelize.where(sequelize.literal(classificationRuleSubquery), { [Op.is]: null })
         );
      }

      const centralStatus = String(centralization_status || '').toLowerCase();
      if (centralStatus === 'pending') {
         if (!where[Op.and]) where[Op.and] = [];
         where[Op.and].push({
            [Op.or]: [
               sequelize.where(sequelize.literal(remainingSQL), { [Op.gt]: 0 }),
               sequelize.where(sequelize.literal(classificationRuleSubquery), { [Op.is]: null })
            ]
         });
      } else if (centralStatus === 'centralized') {
         if (!where[Op.and]) where[Op.and] = [];
         where[Op.and].push(
            sequelize.where(sequelize.literal(remainingSQL), { [Op.lte]: 0 }),
            sequelize.where(sequelize.literal(classificationRuleSubquery), { [Op.ne]: null })
         );
      }


      const attributes = [
         'id', 'entity_id', 'doc_type_code', 'counterparty_rut', 'counterparty_name', 'folio',
         'issue_date', 'due_date', 'amount_net', 'amount_vat', 'amount_exempt',
         'amount_tax_no_credit', 'created_at', 'updated_at', 'source', 'operation_type', 'nce_nde_reference',
         'accounting_account_id',
         [sequelize.literal(totalAmountSQL), 'total_amount'],
         [sequelize.literal(remainingSQL), 'remaining_amount'],
         [sequelize.literal(creditNotesSumSQL), 'credit_notes_applied'],
      ];

      const orderClause = sort === 'remaining_amount'
         ? [[sequelize.literal(remainingSQL), dir], ['id', dir]]
         : [[sortCol, dir], ['id', dir]];

      return {
         where,
         attributes,
         order: orderClause,
         include: [
            { model: models.Entity, as: 'entity', attributes: ['legal_name', 'tax_id'] },
            { model: models.SiiDocumentType, as: 'docType', attributes: ['code', 'slug', 'name'] },
            ...(models.AccountingAccount ? [{ model: models.AccountingAccount, as: 'accountingAccount', attributes: ['id', 'code', 'name', 'type'], required: false }] : []),
         ],
      };
   }

   _mapListRow(r, rule) {
      const remaining = Number(r.get?.('remaining_amount') ?? r.total_amount ?? 0);
      const isReconciled = r.doc_type_code === 61 || remaining <= 0;
      const docAccountId = r.accounting_account_id ?? r.get?.('accounting_account_id');
      const docAccount = r.accountingAccount || r.get?.('accountingAccount') || r.accounting_account;
      const isException = Boolean(docAccountId && docAccount);
      const effectiveAccount = isException ? docAccount : rule?.account;
      const isClassified = Boolean(effectiveAccount && effectiveAccount.id);
      const isCentralized = isReconciled && isClassified;

      return {
         id: r.id,
         entity_id: r.entity_id,
         legal_name: r.entity?.legal_name || null,
         tax_id: r.entity?.tax_id || null,
         doc_type_code: r.doc_type_code,
         doc_type_slug: r.docType?.slug ?? null,
         doc_type_name: r.docType?.name ?? null,
         counterparty_rut: r.counterparty_rut ?? null,
         counterparty_name: r.counterparty_name ?? null,
         folio: r.folio,
         issue_date: r.issue_date,
         due_date: r.due_date,
         total_amount: r.total_amount,
         amount_net: r.amount_net,
         amount_vat: r.amount_vat,
         amount_exempt: r.amount_exempt,
         amount_tax_no_credit: r.amount_tax_no_credit,
         remaining_amount: remaining,
         credit_notes_applied: Number(r.get?.('credit_notes_applied') || 0),
         source: r.source,
         operation_type: r.operation_type ?? r.operationType ?? null,
         nce_nde_reference: r.nce_nde_reference ?? null,
         created_at: r.created_at,
         updated_at: r.updated_at,
         is_reconciled: isReconciled,
         reconciliation_status: isReconciled ? 'reconciled' : 'unreconciled',
         accounting_account_id: r.accounting_account_id || null,
         is_classified: isClassified,
         is_exception: isException,
         classification_status: isClassified ? 'classified' : 'unclassified',
         accounting_account: effectiveAccount ? {
            id: effectiveAccount.id,
            code: effectiveAccount.code,
            name: effectiveAccount.name,
            type: effectiveAccount.type
         } : null,
         is_centralized: isCentralized,
         centralization_status: isCentralized ? 'centralized' : 'pending'
      };
   }

   // listado paginado
   async list(payload) {
      const { page = 1, limit = 50 } = payload;
      const query = this._buildListQuery(payload);

      const pageNum = Math.max(1, Number(page) || 1);
      const pageSize = Math.max(1, Math.min(200, Number(limit) || 50));
      const offset = (pageNum - 1) * pageSize;

      const { rows, count } = await models.EntitySiiDocument.findAndCountAll({
         ...query,
         limit: pageSize,
         offset,
         distinct: true,
      });

      const entityIdToUse = payload.entity_id || payload.entityId;
      let ruleMap = new Map();
      if (entityIdToUse) {
         const cleanRut = (s) => String(s || '').replace(/[^0-9kK]/g, '').toUpperCase();
         const rules = await models.AccountingRule.findAll({
            where: {
               entity_id: entityIdToUse,
            },
            include: [{
               model: models.AccountingAccount,
               as: 'account',
               attributes: ['id', 'code', 'name', 'type']
            }]
         });
         rules.forEach(rule => {
            const rawKey = String(rule.counterparty_rut || '').trim().toUpperCase();
            const cleanKey = cleanRut(rule.counterparty_rut);
            if (rawKey) ruleMap.set(rawKey, rule);
            if (cleanKey) ruleMap.set(cleanKey, rule);
         });
      }

      const getRuleForDoc = (r) => {
         const rawKey = String(r.counterparty_rut || '').trim().toUpperCase();
         const cleanKey = String(r.counterparty_rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
         return ruleMap.get(rawKey) || ruleMap.get(cleanKey) || null;
      };

      return { total: count, page: pageNum, pageSize, items: rows.map((r) => this._mapListRow(r, getRuleForDoc(r))) };
   }

   // exportacion sin paginar, para descarga csv (con tope de seguridad)
   async exportAll(payload) {
      const EXPORT_LIMIT = 20000;
      const query = this._buildListQuery(payload);

      const rows = await models.EntitySiiDocument.findAll({
         ...query,
         limit: EXPORT_LIMIT,
         subQuery: false,
      });

      const entityIdToUse = payload.entity_id || payload.entityId;
      let ruleMap = new Map();
      if (entityIdToUse) {
         const cleanRut = (s) => String(s || '').replace(/[^0-9kK]/g, '').toUpperCase();
         const rules = await models.AccountingRule.findAll({
            where: {
               entity_id: entityIdToUse,
            },
            include: [{
               model: models.AccountingAccount,
               as: 'account',
               attributes: ['id', 'code', 'name', 'type']
            }]
         });
         rules.forEach(rule => {
            const rawKey = String(rule.counterparty_rut || '').trim().toUpperCase();
            const cleanKey = cleanRut(rule.counterparty_rut);
            if (rawKey) ruleMap.set(rawKey, rule);
            if (cleanKey) ruleMap.set(cleanKey, rule);
         });
      }

      const getRuleForDoc = (r) => {
         const rawKey = String(r.counterparty_rut || '').trim().toUpperCase();
         const cleanKey = String(r.counterparty_rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
         return ruleMap.get(rawKey) || ruleMap.get(cleanKey) || null;
      };

      return rows.map((r) => this._mapListRow(r, getRuleForDoc(r)));
   }

   async dailySalesGroups({ entity_id, from, to }) {
      const parsedEntityId = Number(entity_id);
      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
         throw Boom.badRequest('entity_id es requerido');
      }

      if (!from || !to) {
         throw Boom.badRequest('from y to son requeridos');
      }

      const reconcileAmountSQL = documentReconcileAmountSql("d");
      const rows = await sequelize.query(
         `
      SELECT
         d.id,
         d.doc_type_code,
         d.folio,
         d.issue_date,
         d.counterparty_rut,
         d.counterparty_name,
         (
            COALESCE(d.total_amount, 0) -
            COALESCE((
               SELECT SUM(cn.total_amount)
               FROM entity_sii_documents cn
               WHERE cn.entity_id = d.entity_id
                 AND cn.doc_type_code = 61
                 AND cn.counterparty_rut = d.counterparty_rut
                 AND cn.nce_nde_reference = CAST(d.folio AS CHAR)
            ), 0)
         ) AS total_amount,
         (
            (${reconcileAmountSQL}) -
            COALESCE((
               SELECT SUM(btd.amount_applied)
               FROM bank_transaction_documents btd
               WHERE btd.entity_sii_document_id = d.id
            ), 0) -
            COALESCE((
               SELECT SUM(cn.total_amount)
               FROM entity_sii_documents cn
               WHERE cn.entity_id = d.entity_id
                 AND cn.doc_type_code = 61
                 AND cn.counterparty_rut = d.counterparty_rut
                 AND cn.nce_nde_reference = CAST(d.folio AS CHAR)
            ), 0)
         ) AS remaining_amount
      FROM entity_sii_documents d
      WHERE d.entity_id = :entityId
        AND d.doc_type_code IN (33, 34, 39, 41, 48, 1001)
        AND d.issue_date >= :from
        AND d.issue_date < DATE_ADD(:to, INTERVAL 1 DAY)
        AND (
           d.operation_type = 'INCOME'
           OR (
              d.operation_type IS NULL
              AND d.doc_type_code IN (39, 41, 48, 1001)
           )
           OR (
              d.operation_type IS NULL
              AND d.doc_type_code IN (33, 34)
              AND d.received_date IS NULL
              AND d.purchase_type IS NULL
           )
        )
      HAVING remaining_amount > 0
      ORDER BY d.issue_date ASC, d.doc_type_code ASC, d.folio ASC
      `,
         {
            type: QueryTypes.SELECT,
            replacements: {
               entityId: parsedEntityId,
               from,
               to,
            },
         }
      );

      const grouped = new Map();

      for (const row of rows) {
         const date = String(row.issue_date).slice(0, 10);
         const pending = Number(row.remaining_amount || 0);
         if (!(pending > 0)) continue;

         const current = grouped.get(date) || {
            key: date,
            date,
            documents_count: 0,
            total_amount: 0,
            docs: [],
         };

         current.documents_count += 1;
         current.total_amount += pending;
         current.docs.push({
            id: Number(row.id),
            doc_type_code: Number(row.doc_type_code),
            folio: row.folio,
            issue_date: row.issue_date,
            counterparty_rut: row.counterparty_rut,
            counterparty_name: row.counterparty_name,
            total_amount: Number(row.total_amount || 0),
            remaining_amount: pending,
         });

         grouped.set(date, current);
      }

      return Array.from(grouped.values()).map((group) => ({
         ...group,
         total_amount: Math.round(group.total_amount),
      }));
   }
}

module.exports = SiiDocumentsService;
