const boom = require('@hapi/boom');
const BankService = require('../services/bank.service');
const ReconcileService = require('../services/reconcile.service');
const asyncHandler = require('../utils/helpers/asyncHandler');
const { logInfo, logWarn, logError } = require('../utils/logger');

// instanciamos los servicios
const service = new BankService();
const reconcile = new ReconcileService();

const downloadMovementsTemplate = asyncHandler(async (_req, res) => {
   const amountColumnsMode = service.normalizeAmountColumnsMode(_req.query?.amountColumnsMode || _req.query?.mode);
   const filename = amountColumnsMode === 'split'
      ? 'plantilla_movimientos_bancarios_abonos_cargos.xlsx'
      : 'plantilla_movimientos_bancarios.xlsx';
   const buffer = service.buildMovementsTemplateBuffer({ amountColumnsMode });

   res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
   res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
   res.setHeader('Cache-Control', 'no-store');

   res.status(200).send(buffer);
});

// controlador para subir excel
const uploadExcel = asyncHandler(async (req, res) => {
   if (!req.file) throw boom.badRequest('file is required');

   const commit = String(req.body.commit || 'false').toLowerCase() === 'true';
   const entityId = Number(req.body?.entityId ?? 0) || null;
   const entityBankAccountId = Number(req.body?.accountId ?? 0) || null;
   const amountColumnsMode = service.normalizeAmountColumnsMode(
      req.body?.amountColumnsMode ||
      (String(req.body?.splitDebitCredit || req.body?.separateDebitCredit || '').toLowerCase() === 'true' ? 'split' : null)
   );

   try {
      const result = await service.importFromExcelBuffer(
         req.file.buffer,
         { commit, entityId, entityBankAccountId, expectMovements: true, amountColumnsMode }
      );

      // log de auditoria: subida de cartola bancaria
      if (commit) {
         logInfo('BANK_EXCEL_UPLOADED', {
            rid: req.rid,
            userId: req.user?.sub,
            entityId,
            accountId: entityBankAccountId,
            filename: req.file.originalname,
            total_rows: result.total_rows,
            valid_rows: result.valid_rows,
            invalid_rows: result.invalid_rows,
            saved_rows: result.saved_rows,
            skipped_rows: result.skipped_rows,
            skipped_details: result.skipped_details
         });
      }

      res.json({
         ...result,
         filename: req.file.originalname,
         filesize: req.file.size
      });
   } catch (err) {
      if (err?.code === 'LIMIT_FILE_SIZE') throw boom.entityTooLarge('archivo demasiado grande (max 10mb)');
      if (err?.code === 'LIMIT_UNEXPECTED_FILE') throw boom.badRequest('campo de archivo inesperado');
      if (commit) {
         logError('BANK_EXCEL_UPLOAD_FAILED', {
            rid: req.rid,
            userId: req.user?.sub,
            entityId,
            accountId: entityBankAccountId,
            filename: req.file.originalname,
            message: err?.message
         });
      }
      throw err;
   }
});

// controlador para listar movimientos bancarios
const listTransactions = asyncHandler(async (req, res) => {
   const {
      entityId,
      accountId,
      tipo = 'Todos',
      fechaIni,
      fechaFin,
      monto,
      descripcion,
      cuenta,
      nro,
      rut,
      folioConciliado,
      soloPendientes,
      limit = '100',
      offset = '0',
      sort = 'issued_at:desc,id:desc'
   } = req.query;

   const parsed = {
      entityId: entityId ? Number(entityId) : null,
      accountId: accountId ? Number(accountId) : null,
      tipo,
      fechaIni: fechaIni || null,
      fechaFin: fechaFin || null,
      monto: monto ?? null,
      descripcion: descripcion ?? null,
      cuenta: cuenta ?? null,
      nro: nro ?? null,
      rut: rut ?? null,
      folioConciliado: folioConciliado ?? null,
      soloPendientes: String(soloPendientes || '').toLowerCase() === '1' || String(soloPendientes || '').toLowerCase() === 'true',
      limit: Math.min(Math.max(Number(limit) || 100, 1), 500),
      offset: Math.max(Number(offset) || 0, 0),
      sort: String(sort)
   };

   const result = await service.listTransactions(parsed);
   res.json(result);
});

// controlador para eliminar un movimiento bancario individual
const deleteTransaction = asyncHandler(async (req, res) => {
   const entityId = Number(req.query?.entityId || req.body?.entityId || req.entityId || 0);
   const id = Number(req.params.id);

   if (!Number.isInteger(entityId) || entityId <= 0) {
      throw boom.badRequest('entityId requerido');
   }
   if (!Number.isInteger(id) || id <= 0) {
      throw boom.badRequest('id de movimiento invalido');
   }

   const out = await service.deleteTransaction({ entityId, id });

   logInfo('BANK_TRANSACTION_DELETED', {
      rid: req.rid,
      userId: req.user?.sub,
      entityId,
      transactionId: id
   });

   res.json(out);
});

// controlador para listar cuentas bancarias de la entidad
const listBankAccounts = asyncHandler(async (req, res) => {
   const entityId = Number(req.query?.entityId || req.body?.entityId || req.entityId || 0);
   if (!Number.isInteger(entityId) || entityId <= 0) {
      throw boom.badRequest('entityId requerido');
   }

   const out = await service.listBankAccounts({ entityId });
   res.json(out);
});

// controlador para crear cuenta bancaria
const createBankAccount = asyncHandler(async (req, res) => {
   const { entityId, bankName, accountNumber, currency, initialBalance, initialBalanceDate } = req.body || {};
   const parsedEntityId = Number(entityId || req.entityId || 0);

   if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
      throw boom.badRequest('entityId requerido');
   }

   const out = await service.createBankAccount({
      entityId: parsedEntityId,
      bankName,
      accountNumber,
      currency,
      initialBalance,
      initialBalanceDate
   });

   logInfo('BANK_ACCOUNT_CREATED', {
      rid: req.rid,
      userId: req.user?.sub,
      entityId: parsedEntityId,
      accountId: out?.row?.id
   });

   res.status(201).json(out);
});

// controlador para actualizar cuenta bancaria
const updateBankAccount = asyncHandler(async (req, res) => {
   const { entityId, bankName, accountNumber, currency, initialBalance, initialBalanceDate } = req.body || {};
   const parsedEntityId = Number(entityId || req.entityId || 0);
   const accountId = Number(req.params.id);

   if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
      throw boom.badRequest('entityId requerido');
   }
   if (!Number.isInteger(accountId) || accountId <= 0) {
      throw boom.badRequest('id de cuenta invalido');
   }

   const out = await service.updateBankAccount({
      entityId: parsedEntityId,
      accountId,
      bankName,
      accountNumber,
      currency,
      initialBalance,
      initialBalanceDate
   });

   logInfo('BANK_ACCOUNT_UPDATED', {
      rid: req.rid,
      userId: req.user?.sub,
      entityId: parsedEntityId,
      accountId
   });

   res.json(out);
});

// controlador para eliminar cuenta bancaria
const deleteBankAccount = asyncHandler(async (req, res) => {
   const entityId = Number(req.query?.entityId || req.body?.entityId || req.entityId || 0);
   const accountId = Number(req.params.id);

   if (!Number.isInteger(entityId) || entityId <= 0) {
      throw boom.badRequest('entityId requerido');
   }
   if (!Number.isInteger(accountId) || accountId <= 0) {
      throw boom.badRequest('id de cuenta invalido');
   }

   const out = await service.deleteBankAccount({ entityId, accountId });

   logInfo('BANK_ACCOUNT_DELETED', {
      rid: req.rid,
      userId: req.user?.sub,
      entityId,
      accountId
   });

   res.json(out);
});

// controlador para revelar numero de cuenta (accion auditada)
const revealBankAccountNumber = asyncHandler(async (req, res) => {
   const entityId = Number(req.body?.entityId || req.query?.entityId || req.entityId || 0);
   const accountId = Number(req.params.id);

   if (!Number.isInteger(entityId) || entityId <= 0) {
      throw boom.badRequest('entityId requerido');
   }
   if (!Number.isInteger(accountId) || accountId <= 0) {
      throw boom.badRequest('id de cuenta invalido');
   }

   const out = await service.revealBankAccountNumber({ entityId, accountId });

   logInfo('BANK_ACCOUNT_NUMBER_REVEALED', {
      rid: req.rid,
      userId: req.user?.sub,
      entityId,
      accountId
   });

   res.json(out);
});

// controlador para auto busqueda de conciliacion
const autoFindReconcile = asyncHandler(async (req, res) => {
   const q = req.query || {};

   const entityId = Number(q.entityId);
   const bank_transaction_id = Number(q.bank_transaction_id);
   const limit = Number.isFinite(Number(q.limit)) ? Math.min(Math.max(Number(q.limit), 1), 50) : 10;
   const rut = (q.rut || null) ? String(q.rut).trim() : null;

   if (!Number.isInteger(entityId) || entityId <= 0) {
      throw boom.badRequest('entityid is required and must be a positive integer');
   }
   if (!Number.isInteger(bank_transaction_id) || bank_transaction_id <= 0) {
      throw boom.badRequest('bank_transaction_id is required and must be a positive integer');
   }

   const out = await service.autoFindDocument({
      entityId,
      bank_transaction_id,
      rut,
      limit,
   });

   res.status(200).json(out);
});

// controlador para obtener sugerencias de conciliacion
const getSuggestions = asyncHandler(async (req, res) => {
   const {
      entityId,
      accountId,
      type,
      dateFrom,
      dateTo,
      daysWindow = '45',
      limit,
      offset,
      page,
      pageSize,
      search
   } = req.query;

   const parsedPageSize = Number.isFinite(Number(pageSize))
      ? Math.min(Math.max(Number(pageSize), 1), 200)
      : null;

   const parsedLimit = Number.isFinite(Number(limit))
      ? Math.min(Math.max(Number(limit), 1), 200)
      : (parsedPageSize || 50);

   const parsedPage = Number.isFinite(Number(page))
      ? Math.max(Number(page), 1)
      : null;

   const parsedOffset = Number.isFinite(Number(offset))
      ? Math.max(Number(offset), 0)
      : (parsedPage ? (parsedPage - 1) * parsedLimit : 0);

   const out = await reconcile.suggestions({
      entityId: Number(entityId),
      accountId: accountId ? Number(accountId) : null,
      type: type || null,
      dateFrom: dateFrom || null,
      dateTo: dateTo || null,
      daysWindow: Number(daysWindow),
      limit: parsedLimit,
      offset: parsedOffset,
      search: search || null,
   });

   res.json(out);
});

// controlador para obtener sugerencias de conciliacion (endpoint rapido, sin conteo completo)
const getSuggestionsFast = asyncHandler(async (req, res) => {
   const {
      entityId,
      accountId,
      type,
      dateFrom,
      dateTo,
      daysWindow = '45',
      limit,
      offset,
      page,
      pageSize,
      search
   } = req.query;

   const parsedPageSize = Number.isFinite(Number(pageSize))
      ? Math.min(Math.max(Number(pageSize), 1), 200)
      : null;

   const parsedLimit = Number.isFinite(Number(limit))
      ? Math.min(Math.max(Number(limit), 1), 200)
      : (parsedPageSize || 50);

   const parsedPage = Number.isFinite(Number(page))
      ? Math.max(Number(page), 1)
      : null;

   const parsedOffset = Number.isFinite(Number(offset))
      ? Math.max(Number(offset), 0)
      : (parsedPage ? (parsedPage - 1) * parsedLimit : 0);

   const out = await reconcile.suggestions({
      entityId: Number(entityId),
      accountId: accountId ? Number(accountId) : null,
      type: type || null,
      dateFrom: dateFrom || null,
      dateTo: dateTo || null,
      daysWindow: Number(daysWindow),
      limit: parsedLimit,
      offset: parsedOffset,
      search: search || null,
      includeTotal: false,
      withHasMore: true,
   });

   res.json(out);
});

// controlador para contar sugerencias de conciliacion
const countSuggestions = asyncHandler(async (req, res) => {
   const {
      entityId,
      accountId,
      type,
      dateFrom,
      dateTo,
      daysWindow = '45',
      search,
      cap
   } = req.query;

   const parsed = {
      entityId: Number(entityId),
      accountId: accountId ? Number(accountId) : null,
      type: type || null,
      dateFrom: dateFrom || null,
      dateTo: dateTo || null,
      daysWindow: Number(daysWindow),
      search: search || null,
   };

   const parsedCap = Number.isFinite(Number(cap))
      ? Math.min(Math.max(Number(cap), 1), 500)
      : null;

   if (parsedCap != null) {
      const out = await reconcile.countSuggestionsCapped({
         ...parsed,
         cap: parsedCap
      });
      return res.json({
         ok: true,
         total: Number(out.total || 0),
         is_capped: Boolean(out.isCapped),
         cap: Number(out.cap || parsedCap)
      });
   }

   const total = await reconcile.countSuggestions(parsed);
   res.json({ ok: true, total: Number(total || 0), is_capped: false });
});

// controlador para conciliar de forma manual un documento
const reconcileTransaction = asyncHandler(async (req, res) => {
   const { entityId, bank_transaction_id, document_id, amount } = req.body || {};

   if (!entityId) throw boom.badRequest("entityid requerido");
   if (!bank_transaction_id) throw boom.badRequest("bank_transaction_id requerido");
   if (!document_id) throw boom.badRequest("document_id requerido");
   if (amount != null && !(Number(amount) > 0)) throw boom.badRequest("amount debe ser numero positivo");

   const out = await service.reconcile({
      entityId: Number(entityId),
      bank_transaction_id: Number(bank_transaction_id),
      document_id: Number(document_id),
      amount: amount != null ? Number(amount) : null,
   });

   // log de auditoria: conciliacion manual
   logInfo('BANK_TRANSACTION_RECONCILED', {
      rid: req.rid,
      userId: req.user?.sub,
      entityId,
      bank_transaction_id,
      document_id
   });

   res.json(out);
});

// controlador para conciliar directamente como egreso / gasto sin soporte tributado
const reconcileDirectExpense = asyncHandler(async (req, res) => {
   const { entityId, bank_transaction_id, account_id, counterparty_rut, counterparty_name, concept, expense_type, cost_center, amount } = req.body || {};

   if (!entityId) throw boom.badRequest("entityId es requerido");
   if (!bank_transaction_id) throw boom.badRequest("bank_transaction_id es requerido");
   if (!account_id) throw boom.badRequest("account_id es requerido");

   const out = await service.reconcileDirectExpense({
      entityId: Number(entityId),
      bank_transaction_id: Number(bank_transaction_id),
      account_id: Number(account_id),
      counterparty_rut: counterparty_rut || null,
      counterparty_name: counterparty_name || null,
      concept: concept || null,
      expense_type: expense_type || 'GASTO',
      cost_center: cost_center || null,
      amount: amount != null ? Number(amount) : null,
   });

   logInfo('BANK_TRANSACTION_DIRECT_EXPENSE_RECONCILED', {
      rid: req.rid,
      userId: req.user?.sub,
      entityId,
      bank_transaction_id,
      accountId: account_id,
      amount: out.applied?.amount_applied
   });

   res.json(out);
});

const searchBankReconcileCandidates = asyncHandler(async (req, res) => {
   const { entityId, bank_transaction_id, q, limit = '50' } = req.query || {};

   if (!entityId) throw boom.badRequest("entityid requerido");
   if (!bank_transaction_id) throw boom.badRequest("bank_transaction_id requerido");

   const out = await service.searchBankCounterparts({
      entityId: Number(entityId),
      bank_transaction_id: Number(bank_transaction_id),
      q: q || null,
      limit: Math.min(Math.max(Number(limit) || 50, 1), 100),
   });

   res.json(out);
});

const searchDocumentReconcileCandidates = asyncHandler(async (req, res) => {
   const { entityId, document_id, operation_type, q, limit = '20' } = req.query || {};

   if (!entityId) throw boom.badRequest("entityId requerido");
   if (!document_id) throw boom.badRequest("document_id requerido");

   const out = await service.searchBankCandidatesForDocument({
      entityId: Number(entityId),
      document_id: Number(document_id),
      operation_type: operation_type || null,
      q: q || null,
      limit: Math.min(Math.max(Number(limit) || 20, 1), 50),
   });

   res.json(out);
});

const reconcileBankTransaction = asyncHandler(async (req, res) => {
   const { entityId, bank_transaction_id, target_bank_transaction_id, amount } = req.body || {};

   if (!entityId) throw boom.badRequest("entityid requerido");
   if (!bank_transaction_id) throw boom.badRequest("bank_transaction_id requerido");
   if (!target_bank_transaction_id) throw boom.badRequest("target_bank_transaction_id requerido");
   if (amount != null && !(Number(amount) > 0)) throw boom.badRequest("amount debe ser numero positivo");

   const out = await service.reconcileBankTransaction({
      entityId: Number(entityId),
      bank_transaction_id: Number(bank_transaction_id),
      target_bank_transaction_id: Number(target_bank_transaction_id),
      amount: amount != null ? Number(amount) : null,
   });

   logInfo('BANK_TRANSACTION_MATCH_RECONCILED', {
      rid: req.rid,
      userId: req.user?.sub,
      entityId,
      bank_transaction_id,
      target_bank_transaction_id
   });

   res.json(out);
});

// controlador para conciliar de forma masiva
const bulkReconcile = asyncHandler(async (req, res) => {
   const { entityId, pairs = [], method } = req.body || {};

   if (!entityId || !Array.isArray(pairs) || pairs.length === 0) {
      throw boom.badRequest("entityid and non-empty pairs[] are required");
   }

   const out = await service.reconcileBulk({
      entityId: Number(entityId),
      pairs,
      method: method || 'bulk',
   });

   // log de auditoria: conciliacion masiva
   logInfo('BANK_BULK_RECONCILED', {
      rid: req.rid,
      userId: req.user?.sub,
      entityId,
      totalPairs: pairs.length
   });

   res.json(out);
});

// controlador para deshacer una conciliacion
const unreconcileTransaction = asyncHandler(async (req, res) => {
   const id = Number(req.params.id);
   const { entityId, kind } = req.query;

   if (!entityId || !id) throw boom.badRequest("entityid and id are required");

   const out = await service.unreconcile({
      id,
      entityId: Number(entityId),
      kind: kind === 'bank_transaction' ? 'bank_transaction' : 'document',
   });

   // log de auditoria: desconciliacion
   logInfo('BANK_TRANSACTION_UNRECONCILED', {
      rid: req.rid,
      userId: req.user?.sub,
      entityId,
      reconcileId: id
   });

   res.json(out);
});

// controlador para listar las conciliaciones realizadas
const listReconciliations = asyncHandler(async (req, res) => {
   const { entityId, bank_transaction_id, document_id, limit = '50', offset = '0' } = req.query || {};

   if (!entityId) throw boom.badRequest("entityid is required");

   const out = await service.listReconciliations({
      entityId: Number(entityId),
      bank_transaction_id: bank_transaction_id ? Number(bank_transaction_id) : null,
      document_id: document_id ? Number(document_id) : null,
      limit: Math.min(Math.max(Number(limit) || 50, 1), 200),
      offset: Math.max(Number(offset) || 0, 0),
   });

   res.json(out);
});

// ==========================================
// CONTROLADORES EMISSO CONNECT
// ==========================================

const isBankConnection = (c) => {
   if (!c) return false;
   const system = String(c.sistema || '').toLowerCase().trim();
   const name = String(c.nombre || '').toLowerCase().trim();

   // Exclusión estricta de sistemas tributarios, previsionales u otros no bancarios (SII, Previred, TGR, etc.)
   const nonBankPrefixes = ['sii', 'previred', 'tgr', 'dt', 'direccion_trabajo', 'cmf'];
   if (nonBankPrefixes.some(nb => system === nb || system.startsWith(nb + '_') || system.startsWith(nb + '-'))) {
      return false;
   }
   if (name === 'sii' || name.startsWith('sii ') || name.includes('impuestos internos') || name.includes('previred')) {
      return false;
   }

   // Validación positiva: alcance bancario o sistema reconocido
   const alcances = Array.isArray(c.alcances) ? c.alcances.map(a => String(a).toLowerCase()) : [];
   const hasBankScope = alcances.some(a => ['saldos', 'movimientos', 'cartolas', 'cuentas'].includes(a));
   if (hasBankScope) return true;

   const bankKeywords = [
      'bch', 'santander', 'bci', 'banco', 'scotia', 'itau', 'bice', 'security',
      'falabella', 'internacional', 'consorcio', 'coopeuch', 'ripley', 'estado'
   ];
   return bankKeywords.some(kw => system.includes(kw) || name.includes(kw));
};

const listEmissoConnections = asyncHandler(async (req, res) => {
   const entityId = Number(req.query?.entityId || req.entityId || 0);
   const EmissoService = require('../services/emisso.service');
   const { models } = require('../libs/sequelize');
   const { Op } = require('sequelize');
   const emisso = new EmissoService();

   try {
      const entity = entityId ? await models.Entity.findByPk(entityId, { attributes: ['id', 'tax_id', 'legal_name'] }) : null;
      const entityRut = entity?.tax_id || '';
      const entityRutClean = entityRut ? String(entityRut).replace(/[^0-9kK]/g, '').toUpperCase() : '';

      const data = await emisso.getConnectionsStatus();
      const rawConnections = Array.isArray(data) ? data : (data?.conexiones || []);

      // Cuentas de ESTA entidad vinculadas a Emisso
      const accounts = entityId ? await models.EntityBankAccount.findAll({
         where: { entity_id: entityId },
         attributes: ['id', 'emisso_connection_id', 'bank_name', 'account_number', 'last_synced_at']
      }) : [];
      const linkedIds = new Set(accounts.map(a => a.emisso_connection_id).filter(Boolean));

      // Conexiones vinculadas a OTRAS entidades en Leins (nunca deben verse entre empresas)
      const otherAccounts = entityId ? await models.EntityBankAccount.findAll({
         where: {
            entity_id: { [Op.ne]: entityId },
            emisso_connection_id: { [Op.ne]: null }
         },
         attributes: ['emisso_connection_id']
      }) : [];
      const otherLinkedIds = new Set(otherAccounts.map(a => a.emisso_connection_id).filter(Boolean));

      // Filtro estricto de aislamiento multi-tenant y tipo de conexion:
      // 1. Descartar conexiones no bancarias (SII, Previred, TGR, etc.)
      // 2. Descartar conexiones que ya pertenecen a otra entidad en Leins
      // 3. Si trae empresaRut desde Emisso, debe coincidir exactamente con el RUT de la entidad activa
      // 4. Si ya esta vinculada a esta entidad, se incluye
      const filteredConnections = rawConnections.filter(c => {
         // Bloquear estrictamente si no es un banco
         if (!isBankConnection(c)) return false;

         // Bloquear si ya pertenece a otra empresa en la base de datos
         if (otherLinkedIds.has(c.id)) return false;

         // Permitir si ya esta vinculada a esta entidad
         if (linkedIds.has(c.id)) return true;

         // Comparar RUT de la empresa en Emisso con el RUT de la entidad
         if (c.empresaRut && entityRutClean) {
            const connRutClean = String(c.empresaRut).replace(/[^0-9kK]/g, '').toUpperCase();
            return connRutClean === entityRutClean;
         }

         return false;
      });

      const connections = filteredConnections.map(c => ({
         id: c.id,
         system: c.sistema,
         name: c.nombre || (c.sistema === 'bch_empresas' ? 'Banco de Chile' : c.sistema),
         status: c.estado,
         isLinked: linkedIds.has(c.id),
         cadence: c.cadencia,
         lastVerified: c.verificadaEn,
         empresaRut: c.empresaRut,
         linkedAccounts: accounts.filter(a => a.emisso_connection_id === c.id)
      }));

      res.json({ ok: true, connections, entityRut: entity?.tax_id || null });
   } catch (err) {
      logError('EMISSO_LIST_CONNECTIONS_ERROR', { error: err.message });
      res.status(500).json({ ok: false, message: err.message, connections: [] });
   }
});

const discoverAndLinkEmissoAccounts = asyncHandler(async (req, res) => {
   const entityId = Number(req.body?.entityId || req.query?.entityId || req.entityId || 0);
   const { connectionId, system } = req.body || {};

   if (!entityId) throw boom.badRequest('entityId es requerido');
   if (!connectionId) throw boom.badRequest('connectionId es requerido');

   const out = await service.discoverAndLinkAccounts({
      entityId,
      connectionId: String(connectionId).trim(),
      system: system || 'bch_empresas',
   });

   res.json(out);
});

const syncEmissoAccount = asyncHandler(async (req, res) => {
   const entityId = Number(req.body?.entityId || req.query?.entityId || req.entityId || 0);
   const bankAccountId = Number(req.params.id);
   const { periods, fromPeriod, toPeriod } = req.body || {};

   if (!entityId) throw boom.badRequest('entityId es requerido');
   if (!bankAccountId) throw boom.badRequest('bankAccountId es requerido');

   const out = await service.syncFromEmisso({
      entityId,
      bankAccountId,
      periods,
      fromPeriod,
      toPeriod,
      trackManualQuota: true,
   });

   res.json(out);
});

const createEmissoConnectLink = asyncHandler(async (req, res) => {
   const entityId = Number(req.body?.entityId || req.query?.entityId || req.entityId || 0);
   const { system = 'bch_empresas', redirectUrl } = req.body || {};

   if (!entityId) throw boom.badRequest('entityId es requerido');

   const { models } = require('../libs/sequelize');
   const entity = await models.Entity.findByPk(entityId, { attributes: ['id', 'tax_id'] });

   const EmissoService = require('../services/emisso.service');
   const emisso = new EmissoService();

   const out = await emisso.createConnectionLink({
      system,
      rut: entity?.tax_id || null,
      redirectUrl,
   });

   res.json(out);
});

const NON_BANK_EMISSO_CONNECTORS = new Set([
   'sii',
   'previred',
   'tgr',
   'dt',
   'direccion_trabajo',
   'mercadopublico',
   'pjud',
   'gmail',
   'outlook',
   'x',
   'linkedin',
   'instagram',
   'meta_ads',
   'shopify',
   'notta',
   'core',
   'echo',
   'indicadores',
]);

const EMISSO_WEBHOOK_DEDUP_TTL_MS = 24 * 60 * 60 * 1000;
const EMISSO_WEBHOOK_DEDUP_MAX_SIZE = 2000;
const processedEmissoWebhookIds = new Map();

function hasProcessedEmissoWebhookId(webhookId, now = Date.now()) {
   if (!webhookId) return false;
   const expiresAt = processedEmissoWebhookIds.get(webhookId);
   if (!expiresAt) return false;
   if (expiresAt <= now) {
      processedEmissoWebhookIds.delete(webhookId);
      return false;
   }
   return true;
}

function markEmissoWebhookIdProcessed(webhookId, now = Date.now()) {
   if (!webhookId) return;
   for (const [key, exp] of processedEmissoWebhookIds.entries()) {
      if (exp <= now) {
         processedEmissoWebhookIds.delete(key);
      } else {
         break;
      }
   }
   processedEmissoWebhookIds.set(webhookId, now + EMISSO_WEBHOOK_DEDUP_TTL_MS);
   while (processedEmissoWebhookIds.size > EMISSO_WEBHOOK_DEDUP_MAX_SIZE) {
      const oldestKey = processedEmissoWebhookIds.keys().next().value;
      if (!oldestKey) break;
      processedEmissoWebhookIds.delete(oldestKey);
   }
}

// Receptor del webhook de Emisso Connect (cuando termina la sincronizacion automatica o a pedido)
const handleEmissoWebhook = asyncHandler(async (req, res) => {
   const { models } = require('../libs/sequelize');
   const webhookId = req.emissoWebhook?.id || req.get('webhook-id') || null;
   const eventData = req.body || {};
   const eventType = String(
      eventData.type || eventData.event || eventData.tipo || eventData.action || ''
   ).trim();

   const connectionObj = eventData.data?.connection || eventData.connection || null;
   const connectionId = (
      connectionObj?.id ||
      eventData.data?.connection_id ||
      eventData.data?.connectionId ||
      eventData.data?.conexionId ||
      eventData.connection_id ||
      eventData.connectionId ||
      eventData.conexionId ||
      null
   );
   const connector = String(
      connectionObj?.connector || eventData.data?.connector || eventData.connector || ''
   ).toLowerCase().trim() || null;

   const rawPeriodo = eventData.data?.periodo || eventData.periodo || null;
   const periodo = (typeof rawPeriodo === 'string' && /^\d{4}-\d{2}$/.test(rawPeriodo.trim()))
      ? rawPeriodo.trim()
      : null;
   const jobId = eventData.data?.job_id || eventData.data?.jobId || eventData.job_id || null;
   const trigger = eventData.data?.trigger || null;

   logInfo('EMISSO_WEBHOOK_RECEIVED', {
      webhookId,
      event: eventType || null,
      connectionId,
      connector,
      periodo,
      jobId,
      trigger,
   });

   if (eventType === 'webhook.test' || (eventData.data?.test === true && !connectionId)) {
      return res.status(200).json({
         ok: true,
         status: 'test_received',
         event: eventType || 'webhook.test',
         endpointId: eventData.data?.endpoint_id || null,
      });
   }

   if (eventType === 'sync.failed') {
      logWarn('EMISSO_WEBHOOK_SYNC_FAILED', {
         webhookId,
         jobId,
         connectionId,
         connector,
         periodo,
         lastError: eventData.data?.last_error || null,
         trigger,
      });
      return res.status(200).json({
         ok: true,
         status: 'acknowledged_sync_failed',
         event: eventType,
         connectionId,
      });
   }

   if (eventType !== 'sync.succeeded' && eventType !== 'sync.partial') {
      return res.status(200).json({
         ok: true,
         status: 'ignored_event_type',
         event: eventType || null,
      });
   }

   if (connector && NON_BANK_EMISSO_CONNECTORS.has(connector)) {
      return res.status(200).json({
         ok: true,
         status: 'ignored_non_bank_connector',
         connector,
      });
   }

   const rawAlcances = Array.isArray(eventData.data?.alcances)
      ? eventData.data.alcances
      : (Array.isArray(eventData.data?.outcomes)
         ? eventData.data.outcomes.map((o) => o?.alcance).filter(Boolean)
         : []);

   if (rawAlcances.length > 0) {
      const hasMovementsScope = rawAlcances.some((alcance) => {
         const lower = String(alcance || '').toLowerCase();
         return (
            lower.includes('movimiento') ||
            lower.includes('transferencia') ||
            lower.includes('pago') ||
            lower.includes('retiro') ||
            lower.includes('egreso')
         );
      });
      if (!hasMovementsScope) {
         return res.status(200).json({
            ok: true,
            status: 'ignored_no_movimientos_scope',
            alcances: rawAlcances,
         });
      }
   }

   if (hasProcessedEmissoWebhookId(webhookId)) {
      logInfo('EMISSO_WEBHOOK_DUPLICATE_IGNORED', { webhookId, connectionId, periodo });
      return res.status(200).json({
         ok: true,
         status: 'duplicate_ignored',
         webhookId,
      });
   }

   if (!connectionId) {
      return res.status(200).json({ ok: true, status: 'ignored_missing_connection_id' });
   }

   // Busca cuentas asociadas a este connectionId
   const accounts = await models.EntityBankAccount.findAll({
      where: { emisso_connection_id: connectionId },
   });

   if (!accounts.length) {
      logWarn('EMISSO_WEBHOOK_NO_MATCHING_ACCOUNT', { webhookId, connectionId, connector });
      return res.status(200).json({ ok: true, status: 'no_matching_account' });
   }

   markEmissoWebhookIdProcessed(webhookId);

   const syncPeriods = periodo ? [periodo] : undefined;

   // Dispara la lectura desde cache de Emisso y persistencia en segundo plano (sin consumo de cuota manual ni nuevo login al banco)
   void (async () => {
      for (const acc of accounts) {
         try {
            await service.syncFromEmisso({
               entityId: acc.entity_id,
               bankAccountId: acc.id,
               ...(syncPeriods ? { periods: syncPeriods } : {}),
               trackManualQuota: false,
               skipPortalSync: true,
            });
         } catch (err) {
            logError('EMISSO_WEBHOOK_BACKGROUND_SYNC_ERROR', {
               webhookId,
               connectionId,
               bankAccountId: acc.id,
               periodo,
               error: err.message,
            });
         }
      }
   })();

   return res.status(200).json({
      ok: true,
      status: 'queued',
      event: eventType,
      connectionId,
      periodo,
      accountsQueued: accounts.length,
   });
});

module.exports = {
   downloadMovementsTemplate,
   uploadExcel,
   deleteTransaction,
   listBankAccounts,
   createBankAccount,
   updateBankAccount,
   deleteBankAccount,
   revealBankAccountNumber,
   listTransactions,
   autoFindReconcile,
   getSuggestions,
   getSuggestionsFast,
   countSuggestions,
   reconcileTransaction,
   reconcileDirectExpense,
   searchBankReconcileCandidates,
   searchDocumentReconcileCandidates,
   reconcileBankTransaction,
   bulkReconcile,
   unreconcileTransaction,
   listReconciliations,
   discoverAndLinkEmissoAccounts,
   listEmissoConnections,
   syncEmissoAccount,
   createEmissoConnectLink,
   handleEmissoWebhook,
};
