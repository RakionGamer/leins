// services/bank.service.js
const xlsx = require('xlsx');
const boom = require('@hapi/boom');
const crypto = require('crypto');
const { models, sequelize } = require('../libs/sequelize');
const { QueryTypes, Transaction, Op } = require("sequelize");
const { config } = require('../config/config');
const { logInfo, logWarn, logError } = require('../utils/logger');
const EmissoService = require('./emisso.service');

class BankService {
   static getMonthlySyncLimit() {
      const raw = Number(process.env.EMISSO_MONTHLY_SYNC_LIMIT);
      return Number.isInteger(raw) && raw > 0 ? raw : 100;
   }

   static getCurrentSyncPeriod(now = new Date()) {
      const tz = config.tz || 'America/Santiago';
      try {
         const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
         }).formatToParts(now);
         const year = parts.find((p) => p.type === 'year')?.value;
         const month = parts.find((p) => p.type === 'month')?.value;
         if (year && month) return `${year}-${month}`;
      } catch {
         // fallback al reloj local si TZ es invalido
      }

      const fallbackDate = now instanceof Date ? now : new Date();
      return `${fallbackDate.getFullYear()}-${String(fallbackDate.getMonth() + 1).padStart(2, '0')}`;
   }

   static #normalizeRut(value) {
      return String(value || "").toUpperCase().replace(/[^0-9K]/g, "");
   }

   static #rutParts(value) {
      const clean = BankService.#normalizeRut(value);
      if (clean.length < 2) return null;

      const body = clean.slice(0, -1).replace(/^0+/, "");
      const dv = clean.slice(-1);
      const normalizedBody = body || "0";

      return {
         body: normalizedBody,
         full: `${normalizedBody}${dv}`,
      };
   }

   static #documentReconcileAmountSql(alias) {
      return `CASE
         WHEN ${alias}.doc_type_code IN (1001,1002)
          AND COALESCE(${alias}.amount_net,0) > COALESCE(${alias}.amount_tax_no_credit,0)
          AND COALESCE(${alias}.amount_tax_no_credit,0) > 0
            THEN COALESCE(${alias}.amount_net,0) - COALESCE(${alias}.amount_tax_no_credit,0)
         ELSE COALESCE(${alias}.total_amount,0)
      END`;
   }

   static #creditNotesSumSql(alias) {
      return `COALESCE((
         SELECT SUM(cn.total_amount)
         FROM entity_sii_documents cn
         WHERE cn.entity_id = ${alias}.entity_id
           AND cn.doc_type_code = 61
           AND cn.counterparty_rut = ${alias}.counterparty_rut
           AND cn.nce_nde_reference = CAST(${alias}.folio AS CHAR)
      ), 0)`;
   }

   static #bankDocumentAppliedSumSql(alias) {
      return `(SELECT COALESCE(SUM(btd.amount_applied),0)
        FROM bank_transaction_documents btd
       WHERE btd.entity_bank_transaction_id = ${alias}.id)`;
   }

   static #bankPeerAppliedSumSql(alias) {
      return `(SELECT COALESCE(SUM(btm.amount_applied),0)
        FROM bank_transaction_matches btm
       WHERE btm.source_bank_transaction_id = ${alias}.id
          OR btm.target_bank_transaction_id = ${alias}.id)`;
   }

   static #bankAppliedSumSql(alias) {
      return `(${BankService.#bankDocumentAppliedSumSql(alias)} + ${BankService.#bankPeerAppliedSumSql(alias)})`;
   }

   static #bankRemainingSql(alias) {
      return `(${alias}.amount - ${BankService.#bankAppliedSumSql(alias)})`;
   }

   static #bankAccountInitialBalanceSql(alias) {
      return `(SELECT ba.initial_balance FROM entity_bank_accounts ba WHERE ba.id = ${alias}.entity_bank_account_id)`;
   }

   static #bankAccountInitialBalanceDateSql(alias) {
      return `(SELECT ba.initial_balance_date FROM entity_bank_accounts ba WHERE ba.id = ${alias}.entity_bank_account_id)`;
   }

   // saldo corriente de la cuenta: saldo inicial + acumulado de abonos/cargos hasta este movimiento,
   // en el mismo orden en que quedaron guardados (fecha y, en caso de empate, id de carga)
   static #bankRunningBalanceSql(alias) {
      const initialBalance = BankService.#bankAccountInitialBalanceSql(alias);
      const initialBalanceDate = BankService.#bankAccountInitialBalanceDateSql(alias);

      return `(
         CASE
            WHEN ${initialBalanceDate} IS NOT NULL AND ${alias}.issued_at < ${initialBalanceDate} THEN ${alias}.balance
            ELSE COALESCE(${initialBalance}, 0) + COALESCE((
               SELECT SUM(CASE WHEN t2.type = 'income' THEN t2.amount ELSE -t2.amount END)
               FROM entity_bank_transactions t2
               WHERE t2.entity_bank_account_id = ${alias}.entity_bank_account_id
                 AND (${initialBalanceDate} IS NULL OR t2.issued_at >= ${initialBalanceDate})
                 AND (
                    t2.issued_at < ${alias}.issued_at
                    OR (t2.issued_at = ${alias}.issued_at AND t2.id <= ${alias}.id)
                 )
            ), 0)
         END
      )`;
   }

   normalizeAmountColumnsMode(value) {
      const mode = String(value || '').trim().toLowerCase();
      if (['split', 'separate', 'abonos_cargos', 'abonos-cargos', 'separate_debit_credit'].includes(mode)) return 'split';
      return 'standard';
   }

   buildMovementsTemplateBuffer({ amountColumnsMode = 'standard' } = {}) {
      const mode = this.normalizeAmountColumnsMode(amountColumnsMode);
      const isSplit = mode === 'split';
      const header = isSplit
         ? ['Fecha', 'Descripcion', 'Abonos', 'Cargos', 'Saldo', 'No Documento', 'Sucursal']
         : ['Fecha', 'Descripcion', 'Monto', 'Saldo', 'No Documento', 'Sucursal'];

      const sampleRows = isSplit
         ? [
            ['01/03/2026', 'Abono cliente factura 1024', 250000, null, 1230000, '001024', 'Web'],
            ['02/03/2026', 'Transferencia a proveedor ACME', null, 125000, 1105000, '0001234567', 'Casa Matriz'],
         ]
         : [
            ['01/03/2026', 'Transferencia a proveedor ACME', -125000, 980000, '0001234567', 'Casa Matriz'],
            ['02/03/2026', 'Abono cliente factura 1024', 250000, 1230000, '001024', 'Web'],
         ];

      const wsMovements = xlsx.utils.aoa_to_sheet([header, ...sampleRows]);
      wsMovements['!cols'] = (isSplit ? [
         { wch: 14 },
         { wch: 44 },
         { wch: 14 },
         { wch: 14 },
         { wch: 14 },
         { wch: 16 },
         { wch: 20 },
      ] : [
         { wch: 14 },
         { wch: 44 },
         { wch: 14 },
         { wch: 14 },
         { wch: 16 },
         { wch: 20 },
      ]);

      const wsGuide = xlsx.utils.aoa_to_sheet([
         ['Campo', 'Obligatorio', 'Formato', 'Descripcion'],
         ['Fecha', 'Si', 'DD/MM/YYYY o DD-MM-YYYY', 'Fecha del movimiento bancario'],
         ['Descripcion', 'Si', 'Texto', 'Descripcion del movimiento'],
         ...(isSplit
            ? [
               ['Abonos', 'Si', 'Numero positivo', 'Monto de entrada. Debe venir vacio si la fila es cargo'],
               ['Cargos', 'Si', 'Numero positivo', 'Monto de salida. Debe venir vacio si la fila es abono'],
            ]
            : [
               ['Monto', 'Si', 'Numero con signo', 'Usa negativo para cargo y positivo para abono'],
            ]),
         ['Saldo', 'No', 'Numero', 'Saldo disponible despues del movimiento'],
         ['No Documento', 'No', 'Texto', 'Referencia interna del banco'],
         ['Sucursal', 'No', 'Texto', 'Sucursal o canal del movimiento'],
         ['Regla', '-', '-', 'No agregues filas de resumen como saldo inicial/final'],
      ]);
      wsGuide['!cols'] = [
         { wch: 18 },
         { wch: 12 },
         { wch: 30 },
         { wch: 54 },
      ];

      const wb = xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(wb, wsMovements, 'Movimientos');
      xlsx.utils.book_append_sheet(wb, wsGuide, 'Guia');

      return xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
   }

   // importa bancos o movimientos desde buffer de Excel
   async importFromExcelBuffer(buffer, { commit = false, entityId, entityBankAccountId, expectMovements = false, amountColumnsMode = 'standard' } = {}) {
      const wb = this.#readWorkbook(buffer);
      const { sheetName, rows, _mode, headerRowIdx } = this.#sheetToRows(wb, { amountColumnsMode });
      const movementModes = new Set(['template_movs', 'template_movs_split']);

      // fila base para _rowNumber (opcional)
      const startRowExcel = (headerRowIdx >= 0 ? headerRowIdx + 2 : 2);

      if (movementModes.has(_mode)) {
         // seleccionar mapeador según modo
         const mapper = {
            template_movs: (r) => this.#mapTemplateRow(r),
            template_movs_split: (r) => this.#mapSplitTemplateRow(r),
         }[_mode];

         const mapped = rows.map((r, i) => ({ ...mapper(r), _rowNumber: startRowExcel + i }));
         const { valid, invalid } = this.#splitValidMovements(mapped);

         let saved = 0, skipped = [];
         if (commit) {
            if (!entityId || !entityBankAccountId) throw boom.badRequest('faltan entityId o entityBankAccountId para persistir');
            const parsedEntityId = Number(entityId);
            const parsedEntityBankAccountId = Number(entityBankAccountId);

            if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
               throw boom.badRequest('entityId invalido para persistir movimientos');
            }
            if (!Number.isInteger(parsedEntityBankAccountId) || parsedEntityBankAccountId <= 0) {
               throw boom.badRequest('accountId invalido para persistir movimientos');
            }

            await this.#assertBankAccountOwnership({
               entityId: parsedEntityId,
               entityBankAccountId: parsedEntityBankAccountId
            });

            const res = await this.#persistValidMovements(valid, {
               entityId: parsedEntityId,
               entityBankAccountId: parsedEntityBankAccountId,
               collectSkipped: true
            });
            saved = res.saved; skipped = res.skipped || [];
         }

         return {
            ok: true,
            mode: 'movements',
            bank_mode: _mode,                // <- indica banco detectado
            sheet: sheetName,
            total_rows: rows.length,
            valid_rows: valid.length,
            invalid_rows: invalid.length,
            committed: commit,
            saved_rows: saved,
            skipped_rows: commit ? (valid.length - saved) : 0,
            skipped_details: skipped.slice(0, 50),
            preview_valid: valid.slice(0, 5),
            preview_invalid: invalid.slice(0, 5),
            columns_detected: Object.keys(rows[0] || {})
         };
      }

      throw boom.badRequest(
         'formato de movimientos no reconocido. usa columnas: fecha, descripcion, monto, saldo, no documento, sucursal; o fecha, descripcion, abonos, cargos, saldo, no documento, sucursal'
      );
   }

   async #assertBankAccountOwnership({ entityId, entityBankAccountId }) {
      const account = await models.EntityBankAccount.findOne({
         attributes: ['id', 'entity_id'],
         where: {
            id: entityBankAccountId,
            entity_id: entityId
         }
      });

      if (!account) {
         throw boom.badRequest('la cuenta bancaria no pertenece a la entidad indicada');
      }
   }


   // funciones privadas
   #readWorkbook(buffer) {
      try {
         const wb = xlsx.read(buffer, { type: 'buffer' });
         if (!wb.SheetNames?.length) throw boom.badRequest('El archivo Excel no contiene hojas.');
         return wb;
      } catch (e) {
         if (e.isBoom) throw e;
         logError('BANK_EXCEL_READ_FAILED', { message: e.message, stack: e.stack });
         throw boom.badRequest('Archivo Excel inválido o corrupto.');
      }
   }

   // persiste movimientos bancarios válidos
   async #persistValidMovements(valid, { entityId, entityBankAccountId, collectSkipped = false } = {}) {
      if (!valid.length) return { saved: 0, skipped: [] };

      let saved = 0;
      const skipped = [];
      const localBatchCounts = {};

      await sequelize.transaction(async (t) => {
         for (const m of valid) {
            const type = (m.amount ?? 0) < 0 ? 'expense' : 'income';
            const amountAbs = Math.abs(Number(m.amount ?? 0));
            const issuedAt = new Date(`${m.movementDate}T00:00:00.000Z`);
            const description = m.detail || null;
            const balance = (m.balance != null) ? Number(m.balance) : null; // <- normaliza saldo
            const documentRef = m.documentRef || null;
            const branch = m.branch || null;

            const baseWhere = {
               entity_id: entityId,
               entity_bank_account_id: entityBankAccountId,
               issued_at: issuedAt,
               type,
               amount: amountAbs,
               description,
            };

            if (documentRef) {
               baseWhere.document_ref = { [Op.or]: [documentRef, null] };
            }
            if (balance != null) {
               baseWhere.balance = { [Op.or]: [balance, null] };
            }

            const batchKey = `${issuedAt.getTime()}_${type}_${amountAbs}_${description}_${documentRef || 'null'}_${balance != null ? balance : 'null'}`;
            localBatchCounts[batchKey] = (localBatchCounts[batchKey] || 0) + 1;
            const currentOccurrence = localBatchCounts[batchKey];

            const existingRows = await models.EntityBankTransaction.findAll({
               where: baseWhere,
               order: [['id', 'ASC']],
               transaction: t
            });

            const dbCount = existingRows.length;
            let exists = null;
            let enrichedExisting = false;

            if (dbCount >= currentOccurrence) {
               exists = existingRows[currentOccurrence - 1];
               if (exists && (documentRef || branch || balance != null)) {
                  const updates = {};
                  if (documentRef && !exists.document_ref) updates.document_ref = documentRef;
                  if (branch && !exists.branch) updates.branch = branch;
                  if (balance != null && exists.balance == null) updates.balance = balance;
                  if (Object.keys(updates).length) {
                     await exists.update(updates, { transaction: t });
                     enrichedExisting = true;
                  }
               }
            }

            const oppositeType = type === 'income' ? 'expense' : 'income';
            let oppositeExists = null;

            if (!exists) {
               const existingOppositeRows = await models.EntityBankTransaction.findAll({
                  where: { ...baseWhere, type: oppositeType },
                  order: [['id', 'ASC']],
                  transaction: t
               });
               if (existingOppositeRows.length >= currentOccurrence) {
                  oppositeExists = existingOppositeRows[currentOccurrence - 1];
               }
            }

            if (oppositeExists) {
               logWarn('BANK_TX_ROW_DECISION', {
                  rowNumber: m._rowNumber, decision: 'skipped-opposite', baseWhere, currentOccurrence,
                  conflictExistingType: oppositeType, conflictExistingId: oppositeExists.id
               });
               if (collectSkipped) {
                  skipped.push({
                     rowNumber: m._rowNumber,
                     date: m.movementDate,
                     type,
                     amount: amountAbs,
                     balance,
                     description,
                     documentRef,
                     branch,
                     conflictExistingType: oppositeType,
                     conflictExistingId: oppositeExists.id,
                     skippedReason: 'posible duplicado con tipo opuesto'
                  });
               }
               continue;
            }

            if (exists) {
               logWarn('BANK_TX_ROW_DECISION', {
                  rowNumber: m._rowNumber, decision: 'skipped-exists', baseWhere, currentOccurrence,
                  existingId: exists.id, enrichedExisting
               });
               if (collectSkipped) {
                  skipped.push({
                     rowNumber: m._rowNumber,
                     date: m.movementDate,
                     type,
                     amount: amountAbs,
                     balance,              // <- muestra saldo en el detalle
                     description,
                     documentRef,
                     branch,
                     enrichedExisting
                  });
               }
               continue;
            }

            const createdRow = await models.EntityBankTransaction.create({
               entity_id: entityId,
               entity_bank_account_id: entityBankAccountId,
               type,
               amount: amountAbs,
               description,
               issued_at: issuedAt,
               balance,                // <- guarda saldo
               document_ref: documentRef,
               branch,
               sii_document_id: null,
            }, { transaction: t });

            logInfo('BANK_TX_ROW_DECISION', { rowNumber: m._rowNumber, decision: 'created', createdId: createdRow.id });

            saved++;
         }
      });

      return { saved, skipped };
   }

   // analiza fechas en formato DD/MM/YYYY o DD-MM-YYYY
   static #parseDDMMYYYY(input) {
      if (input instanceof Date && !isNaN(input)) {
         return input.toISOString().slice(0, 10);
      }
      // fecha nativa de excel leida con raw:true (numero de serie, ej. 46276)
      if (typeof input === 'number' && Number.isFinite(input)) {
         const dc = xlsx.SSF.parse_date_code(input);
         if (dc) return `${dc.y}-${String(dc.m).padStart(2, '0')}-${String(dc.d).padStart(2, '0')}`;
         return null;
      }
      const s = String(input || '').trim();
      const monthNames = {
         ene: '01',
         enero: '01',
         feb: '02',
         febrero: '02',
         mar: '03',
         marzo: '03',
         abr: '04',
         abril: '04',
         may: '05',
         mayo: '05',
         jun: '06',
         junio: '06',
         jul: '07',
         julio: '07',
         ago: '08',
         agosto: '08',
         sep: '09',
         sept: '09',
         septiembre: '09',
         oct: '10',
         octubre: '10',
         nov: '11',
         noviembre: '11',
         dic: '12',
         diciembre: '12',
      };

      const m = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(s);
      if (m) {
         const [_, dd, mm, yyyy] = m;
         const dateText = `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
         const d = new Date(dateText);
         return isNaN(d) ? null : d.toISOString().slice(0, 10);
      }

      const shortNumeric = /^(\d{1,2})[\/\-](\d{1,2})$/.exec(s);
      if (shortNumeric) {
         const [_, dd, mm] = shortNumeric;
         const yyyy = new Date().getFullYear();
         const dateText = `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
         const d = new Date(dateText);
         return isNaN(d) ? null : d.toISOString().slice(0, 10);
      }

      const monthText = /^(\d{1,2})[\/\-\s]([^0-9\/\-\s]+)(?:[\/\-\s](\d{2,4}))?$/.exec(s);
      if (monthText) {
         const [, dd, rawMonth, rawYear] = monthText;
         const monthKey = BankService.#normKey(rawMonth).replace(/\./g, '');
         const mm = monthNames[monthKey];
         const yyyy = rawYear
            ? (String(rawYear).length === 2 ? `20${rawYear}` : String(rawYear))
            : String(new Date().getFullYear());
         if (mm) {
            const dateText = `${yyyy}-${mm}-${String(dd).padStart(2, '0')}`;
            const d = new Date(dateText);
            return isNaN(d) ? null : d.toISOString().slice(0, 10);
         }
      }

      const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
      if (iso) {
         const [_, yyyy, mm, dd] = iso;
         const d = new Date(`${yyyy}-${mm}-${dd}`);
         return isNaN(d) ? null : d.toISOString().slice(0, 10);
      }

      return null;
   }

   // analiza montos numéricos en formatos comunes
   static #parseAmount(str) {
      if (str == null) return null;
      let s = String(str).trim().replace(/\s+/g, '');
      s = s.replace(/[^\d\.\,\-]/g, ''); // deja dígitos, ., , y -
      const hasDot = s.includes('.');
      const hasComma = s.includes(',');
      if (hasDot && hasComma) {
         const lastDot = s.lastIndexOf('.');
         const lastComma = s.lastIndexOf(',');
         if (lastComma > lastDot) {
            s = s.replace(/\./g, '').replace(',', '.'); // 317.533,25 -> 317533.25
         } else {
            s = s.replace(/,/g, ''); // 317,533.25 -> 317533.25
         }
      } else if (hasComma && !hasDot) {
         const commaCount = (s.match(/,/g) || []).length;
         if (commaCount === 1 && /,\d{1,2}$/.test(s)) s = s.replace(',', '.'); // 1,23 -> 1.23
         else s = s.replace(/,/g, ''); // 15,000 -> 15000
      } else if (hasDot && !hasComma) {
         const dotCount = (s.match(/\./g) || []).length;
         if (dotCount > 1 || /\.\d{3}$/.test(s)) s = s.replace(/\./g, ''); // 50.273 -> 50273
      }
      const n = parseFloat(s);
      return Number.isFinite(n) ? n : null;
   }

   // separa válidos e inválidos según reglas de negocio para movimientos
   #splitValidMovements(items) {
      const valid = [];
      const invalid = [];
      const isSummary = (txt = '') => /saldo\s+(inicial|final)/i.test(txt);

      for (const it of items) {
         if (it.detail && isSummary(it.detail)) {
            logWarn('BANK_EXCEL_ROW_SKIPPED_SUMMARY', { rowNumber: it._rowNumber, detail: it.detail });
            continue; // descarta filas de resumen
         }

         const reasons = [];
         if (it._amountError) reasons.push(it._amountError);
         if (!it.movementDate) reasons.push('fecha inválida o ausente');
         if (!it.detail) reasons.push('descripcion requerida');
         if (!Number.isFinite(Number(it.amount))) reasons.push('monto inválido');
         if (Number(it.amount) === 0) reasons.push('monto no puede ser 0');

         if (reasons.length) {
            logWarn('BANK_EXCEL_ROW_INVALID', { rowNumber: it._rowNumber, reasons, raw: it._raw });
            invalid.push({ ...it, _errors: reasons });
         } else {
            valid.push(it);
         }
      }
      return { valid, invalid };
   }

   // Helper para hacer lookup tolerante (ya tienes versión similar)
   static #isWeekendShift(d1, d2) {
      if (!d1 || !d2) return false;
      const date1 = new Date(d1);
      const date2 = new Date(d2);
      const diffDays = Math.abs(date1.getTime() - date2.getTime()) / (24 * 60 * 60 * 1000);
      if (diffDays === 0) return true;
      // Desfase de hasta 1 dia habil por corte bancario nocturno / horario no habil
      if (diffDays <= 1.5) return true;
      if (diffDays > 3.5) return false;
      const day1 = date1.getUTCDay();
      const day2 = date2.getUTCDay();
      const isWeekend1 = day1 === 0 || day1 === 6 || day1 === 5;
      const isWeekend2 = day2 === 0 || day2 === 6 || day2 === 5;
      const isMonOrTue1 = day1 === 1 || day1 === 2;
      const isMonOrTue2 = day2 === 1 || day2 === 2;
      return (isWeekend1 && isMonOrTue2) || (isWeekend2 && isMonOrTue1);
   }

   static #pickFromRow(rowObj, ...cands) {
      const normMap = {};
      for (const k of Object.keys(rowObj)) normMap[BankService.#normKey(k)] = k;
      for (const c of cands) {
         const nk = BankService.#normKey(c);
         if (nk in normMap) return rowObj[normMap[nk]];
      }
      return null;
   }

   static #hasCellValue(value) {
      return value != null && String(value).trim() !== '';
   }

   static #normalizeDocumentRef(value) {
      const text = String(value || '').trim();
      if (!text) return null;
      if (/^0+$/.test(text.replace(/\D/g, ''))) return null;
      return text;
   }

   // === Plantilla LEINS: formato estandar para cualquier banco ===
   #mapTemplateRow(r) {
      const rawDate = BankService.#pickFromRow(r, 'Fecha');
      const rawDesc = BankService.#pickFromRow(r, 'Descripcion', 'Descripción');
      const rawMonto = BankService.#pickFromRow(r, 'Monto', 'Importe');
      const rawSaldo = BankService.#pickFromRow(r, 'Saldo');
      const rawDoc = BankService.#pickFromRow(r, 'No Documento', 'N Documento', 'Nro Documento', 'Numero Documento', 'Documento');
      const rawSuc = BankService.#pickFromRow(r, 'Sucursal');

      let amount = BankService.#parseAmount(rawMonto);
      let amountError = null;

      if (!BankService.#hasCellValue(rawMonto)) {
         amountError = 'monto requerido';
      } else if (!Number.isFinite(amount)) {
         amountError = 'monto invalido en columna monto';
      }

      const kind = Number.isFinite(amount) ? (amount < 0 ? 'C' : 'A') : null;

      return {
         movementDate: BankService.#parseDDMMYYYY(rawDate),
         detail: rawDesc ? String(rawDesc).trim() : null,
         amount,
         balance: BankService.#parseAmount(rawSaldo),
         documentRef: BankService.#normalizeDocumentRef(rawDoc),
         branch: rawSuc ? String(rawSuc).trim() : null,
         kind,
         _amountError: amountError,
         _raw: r,
      };
   }

   #mapSplitTemplateRow(r) {
      const rawDate = BankService.#pickFromRow(r, 'Fecha');
      const rawDesc = BankService.#pickFromRow(r, 'Descripcion', 'DescripciÃ³n');
      const rawAbonos = BankService.#pickFromRow(r, 'Abonos', 'Abono', 'Haber', 'Depositos', 'Deposito');
      const rawCargos = BankService.#pickFromRow(r, 'Cargos', 'Cargo', 'Debe', 'Retiros', 'Retiro');
      const rawSaldo = BankService.#pickFromRow(r, 'Saldo');
      const rawDoc = BankService.#pickFromRow(r, 'No Documento', 'N Documento', 'Nro Documento', 'Numero Documento', 'Documento');
      const rawSuc = BankService.#pickFromRow(r, 'Sucursal');

      const hasAbono = BankService.#hasCellValue(rawAbonos);
      const hasCargo = BankService.#hasCellValue(rawCargos);
      const abono = hasAbono ? BankService.#parseAmount(rawAbonos) : null;
      const cargo = hasCargo ? BankService.#parseAmount(rawCargos) : null;
      const amountErrors = [];

      if (!hasAbono && !hasCargo) {
         amountErrors.push('monto requerido en abonos o cargos');
      }
      if (hasAbono && !Number.isFinite(abono)) {
         amountErrors.push('monto invalido en columna abonos');
      }
      if (hasCargo && !Number.isFinite(cargo)) {
         amountErrors.push('monto invalido en columna cargos');
      }

      const abonoAbs = Number.isFinite(abono) ? Math.abs(abono) : 0;
      const cargoAbs = Number.isFinite(cargo) ? Math.abs(cargo) : 0;
      if (abonoAbs > 0 && cargoAbs > 0) {
         amountErrors.push('usa solo abonos o cargos por fila');
      }

      let amount = null;
      if (!amountErrors.length) {
         if (abonoAbs > 0) amount = abonoAbs;
         if (cargoAbs > 0) amount = -cargoAbs;
      }

      const kind = Number.isFinite(amount) ? (amount < 0 ? 'C' : 'A') : null;

      return {
         movementDate: BankService.#parseDDMMYYYY(rawDate),
         detail: rawDesc ? String(rawDesc).trim() : null,
         amount,
         balance: BankService.#parseAmount(rawSaldo),
         documentRef: BankService.#normalizeDocumentRef(rawDoc),
         branch: rawSuc ? String(rawSuc).trim() : null,
         kind,
         _amountError: amountErrors.length ? amountErrors.join('; ') : null,
         _raw: r,
      };
   }

   static #normKey(s) {
      return String(s || '')
         .normalize('NFD')                 // separa acentos
         .replace(/[\u0300-\u036f]/g, '') // quita acentos
         .toLowerCase()
         .replace(/\s+/g, ' ')            // colapsa espacios
         .replace(/[^a-z0-9°/ ]/g, '')    // conserva letras/numeros, º/ y espacio
         .trim();
   }

   // ayudante: convertir header row (array de strings) a un set normalizado
   static #normHeaderRow(arr = []) {
      return new Set(arr.map(k => BankService.#normKey(k)));
   }

   static #detectTemplate(headerSet) {
      const hasFecha = headerSet.has('fecha');
      const hasDesc = headerSet.has('descripcion') || Array.from(headerSet).some(k => k.startsWith('descripcion'));
      const hasMonto = headerSet.has('monto') || headerSet.has('importe');
      const ok = hasFecha && hasDesc && hasMonto;
      return { matched: ok, mode: 'template_movs', needsArray: true };
   }

   static #detectSplitTemplate(headerSet) {
      const hasFecha = headerSet.has('fecha');
      const hasDesc = headerSet.has('descripcion') || Array.from(headerSet).some(k => k.startsWith('descripcion'));
      const hasAbonos = headerSet.has('abonos') || headerSet.has('abono') || headerSet.has('haber') || headerSet.has('depositos') || headerSet.has('deposito');
      const hasCargos = headerSet.has('cargos') || headerSet.has('cargo') || headerSet.has('debe') || headerSet.has('retiros') || headerSet.has('retiro');
      const ok = hasFecha && hasDesc && hasAbonos && hasCargos;
      return { matched: ok, mode: 'template_movs_split', needsArray: true };
   }

   // Registro de detectores en orden de prioridad
   static #BANK_DETECTORS = [
      BankService.#detectSplitTemplate,
      BankService.#detectTemplate,
   ];

   // extrae filas de la primera hoja del workbook
   #sheetToRows(wb, { amountColumnsMode = 'standard' } = {}) {
      const sheetName = wb.SheetNames[0];
      const ws = wb.Sheets[sheetName];
      const mode = this.normalizeAmountColumnsMode(amountColumnsMode);
      const detectors = mode === 'split'
         ? [BankService.#detectSplitTemplate, BankService.#detectTemplate]
         : BankService.#BANK_DETECTORS;

      // Leer como matriz para inspeccionar headers reales
      // raw:true evita que SheetJS formatee montos/fechas segun el numFmt de la celda
      // (con raw:false, una fecha nativa de excel se devuelve como texto ya formateado,
      // p.ej. "9/11/26", que #parseDDMMYYYY no reconoce por el año de 2 digitos)
      const rows2D = xlsx.utils.sheet_to_json(ws, { header: 1, defval: null, blankrows: false, raw: true });
      if (!rows2D.length) throw boom.badRequest('el excel no contiene hojas');

      // Encuentra la fila que luce como encabezado (más robusto: busca palabras clave)
      let headerRowIdx = -1;
      for (let i = 0; i < Math.min(rows2D.length, 30); i++) {
         const row = rows2D[i] || [];
         const set = BankService.#normHeaderRow(row);
         // prueba cada detector
         for (const det of detectors) {
            const res = det(set);
            if (res.matched) {
               headerRowIdx = i;
               // construye objetos usando esa fila como header
               const header = rows2D[headerRowIdx];
               const dataRows = rows2D.slice(headerRowIdx + 1);
               const rows = dataRows
                  .filter(r => Array.isArray(r) && r.some(v => v !== null && String(v).trim() !== ''))
                  .map(r => {
                     const obj = {};
                     for (let j = 0; j < header.length; j++) obj[header[j]] = r[j] ?? null;
                     return obj;
                  });
               return { sheetName, rows, _mode: res.mode, headerRowIdx };
            }
         }
      }

      // fallback: modo genérico (tu flujo "banks" anterior)
      const rows = xlsx.utils.sheet_to_json(ws, {
         defval: null, blankrows: false, raw: false, dateNF: 'yyyy-mm-dd',
      });
      return { sheetName, rows, _mode: 'object', headerRowIdx: -1 };
   }

   static #buildAccountCryptoKey() {
      const raw = String(config.mysqlAesKey || '').trim();
      if (!raw) throw boom.badImplementation('clave de cifrado no configurada');
      return crypto.createHash('sha256').update(raw).digest();
   }

   static #encryptAccountNumber(plain) {
      const key = BankService.#buildAccountCryptoKey();
      const cipher = crypto.createCipheriv('aes-256-ecb', key, null);
      cipher.setAutoPadding(true);
      return Buffer.concat([
         cipher.update(String(plain), 'utf8'),
         cipher.final()
      ]).toString('base64');
   }

   static #decryptAccountNumberFromStorage(stored) {
      const raw = String(stored || '').trim();
      if (!raw) return '';
      if (!raw.startsWith('v1:')) return raw;

      const parts = raw.split(':');
      if (parts.length < 3 || !parts[1]) return '';

      try {
         const key = BankService.#buildAccountCryptoKey();
         const decipher = crypto.createDecipheriv('aes-256-ecb', key, null);
         decipher.setAutoPadding(true);
         return Buffer.concat([
            decipher.update(Buffer.from(parts[1], 'base64')),
            decipher.final()
         ]).toString('utf8').trim();
      } catch {
         return '';
      }
   }

   static #extractLast4FromStorage(stored) {
      const raw = String(stored || '').trim();
      if (!raw) return '';
      if (!raw.startsWith('v1:')) return raw.slice(-4);
      const parts = raw.split(':');
      return parts[2] || '';
   }

   static #maskAccountNumber(plain) {
      const s = String(plain || '').trim();
      if (!s) return '';
      const hiddenLen = Math.max(0, s.length - 4);
      return `${'*'.repeat(hiddenLen)}${s.slice(-4)}`;
   }

   static #formatAccountNumberForStorage(plain) {
      const clean = String(plain || '').trim();
      if (!clean) throw boom.badRequest('accountNumber es requerido');
      if (clean.length < 4) throw boom.badRequest('accountNumber debe tener al menos 4 caracteres');
      if (clean.length > 31) throw boom.badRequest('accountNumber excede largo maximo (31)');

      const encrypted = BankService.#encryptAccountNumber(clean);
      const packed = `v1:${encrypted}:${clean.slice(-4)}`;
      if (packed.length > 64) {
         throw boom.badRequest('accountNumber demasiado largo para almacenamiento seguro');
      }
      return packed;
   }

   static #normalizeCurrency(input) {
      const raw = String(input || 'CLP').trim().toUpperCase();
      const mapped = raw === 'DOLAR' ? 'USD' : raw;
      if (!['CLP', 'USD'].includes(mapped)) {
         throw boom.badRequest('currency permitido: CLP o DOLAR');
      }
      return mapped;
   }

   static #normalizeBankAccountPayload({ bankName, accountNumber, currency, requireAccountNumber = true } = {}) {
      const bankNameNorm = String(bankName || '').trim();
      const accountNumberNorm = String(accountNumber || '').trim();
      const currencyNorm = BankService.#normalizeCurrency(currency);

      if (!bankNameNorm) throw boom.badRequest('bankName es requerido');
      if (bankNameNorm.length > 120) throw boom.badRequest('bankName excede largo maximo (120)');

      if (requireAccountNumber && !accountNumberNorm) throw boom.badRequest('accountNumber es requerido');

      return {
         bank_name: bankNameNorm,
         account_number_plain: accountNumberNorm || null,
         currency: currencyNorm
      };
   }

   static #mapBankAccountRow(account) {
      const accountPlain = BankService.#decryptAccountNumberFromStorage(account.account_number);
      const last4 = accountPlain
         ? accountPlain.slice(-4)
         : BankService.#extractLast4FromStorage(account.account_number);
      const masked = accountPlain
         ? BankService.#maskAccountNumber(accountPlain)
         : (last4 ? `****${last4}` : '');
      const currencyLabel = account.currency === 'USD' ? 'DOLAR' : account.currency;

      return {
         id: account.id,
         entity_id: account.entity_id,
         bank_name: account.bank_name,
         account_number: masked,
         account_last4: last4 || null,
         currency: account.currency,
         currency_label: currencyLabel,
         label: [account.bank_name, masked, currencyLabel].filter(Boolean).join(' - '),
         initial_balance: account.initial_balance != null ? Number(account.initial_balance) : 0,
         initial_balance_date: account.initial_balance_date || null,
         emisso_connection_id: account.emisso_connection_id || null,
         emisso_system: account.emisso_system || null,
         last_synced_at: account.last_synced_at || null,
         sync_status: account.sync_status || 'idle',
         created_at: account.createdAt || null,
         updated_at: account.updatedAt || null,
      };
   }

   // valida y normaliza saldo inicial + fecha de referencia para el calculo de saldo corriente
   static #normalizeInitialBalancePayload({ initialBalance, initialBalanceDate }) {
      const result = {};

      if (initialBalance !== undefined) {
         const parsed = initialBalance === null || initialBalance === '' ? 0 : Number(initialBalance);
         if (!Number.isFinite(parsed)) throw boom.badRequest('initialBalance debe ser un numero');
         result.initial_balance = parsed;
      }

      if (initialBalanceDate !== undefined) {
         if (initialBalanceDate === null || initialBalanceDate === '') {
            result.initial_balance_date = null;
         } else if (!/^\d{4}-\d{2}-\d{2}$/.test(String(initialBalanceDate))) {
            throw boom.badRequest('initialBalanceDate invalida; esperado yyyy-mm-dd');
         } else {
            result.initial_balance_date = initialBalanceDate;
         }
      }

      return result;
   }

   async getManualSyncQuota({ entityId, period = null } = {}) {
      const parsedEntityId = Number(entityId);
      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
         throw boom.badRequest('entityId invalido');
      }

      const targetPeriod = /^\d{4}-\d{2}$/.test(String(period || ''))
         ? String(period)
         : BankService.getCurrentSyncPeriod();
      const limit = BankService.getMonthlySyncLimit();

      const rows = await sequelize.query(`
         SELECT manual_sync_count
         FROM entity_bank_sync_usage
         WHERE entity_id = :entityId
           AND period = :period
         LIMIT 1
      `, {
         type: QueryTypes.SELECT,
         replacements: { entityId: parsedEntityId, period: targetPeriod }
      });

      const used = Math.max(0, Number(rows[0]?.manual_sync_count || 0));
      return {
         used,
         limit,
         remaining: Math.max(0, limit - used),
         period: targetPeriod,
      };
   }

   async consumeManualSyncQuota({ entityId, bankAccountId = null, period = null } = {}) {
      const parsedEntityId = Number(entityId);
      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
         throw boom.badRequest('entityId invalido');
      }

      const parsedAccountId = Number.isInteger(Number(bankAccountId)) && Number(bankAccountId) > 0
         ? Number(bankAccountId)
         : null;
      const targetPeriod = /^\d{4}-\d{2}$/.test(String(period || ''))
         ? String(period)
         : BankService.getCurrentSyncPeriod();
      const limit = BankService.getMonthlySyncLimit();

      await sequelize.query(`
         INSERT IGNORE INTO entity_bank_sync_usage (
            entity_id,
            period,
            manual_sync_count,
            created_at,
            updated_at
         ) VALUES (
            :entityId,
            :period,
            0,
            NOW(),
            NOW()
         )
      `, {
         replacements: {
            entityId: parsedEntityId,
            period: targetPeriod,
         }
      });

      const [updateResult, updateMeta] = await sequelize.query(`
         UPDATE entity_bank_sync_usage
         SET manual_sync_count = manual_sync_count + 1,
             last_manual_sync_at = NOW(),
             last_sync_account_id = :bankAccountId,
             updated_at = NOW()
         WHERE entity_id = :entityId
           AND period = :period
           AND manual_sync_count < :limit
      `, {
         type: QueryTypes.UPDATE,
         replacements: {
            entityId: parsedEntityId,
            period: targetPeriod,
            bankAccountId: parsedAccountId,
            limit,
         }
      });

      const affectedRows = Number(
         typeof updateMeta === 'number'
            ? updateMeta
            : updateMeta?.affectedRows ?? updateResult?.affectedRows ?? updateResult ?? 0
      );

      if (affectedRows === 0) {
         const quota = await this.getManualSyncQuota({
            entityId: parsedEntityId,
            period: targetPeriod,
         });
         throw boom.tooManyRequests(
            `Has alcanzado el límite mensual de sincronizaciones manuales (${quota.used}/${quota.limit}) para este mes. La sincronización automática cada 4 horas sigue activa.`,
            {
               emisso_sync_quota: quota,
               code: 'EMISSO_MONTHLY_LIMIT_REACHED',
            }
         );
      }

      return this.getManualSyncQuota({
         entityId: parsedEntityId,
         period: targetPeriod,
      });
   }

   async listBankAccounts({ entityId } = {}) {
      const parsedEntityId = Number(entityId);
      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
         throw boom.badRequest('entityId invalido');
      }

      const [rows, emissoSyncQuota] = await Promise.all([
         models.EntityBankAccount.findAll({
            where: { entity_id: parsedEntityId },
            attributes: ['id', 'entity_id', 'bank_name', 'account_number', 'currency', 'initial_balance', 'initial_balance_date', 'emisso_connection_id', 'emisso_system', 'last_synced_at', 'sync_status', 'createdAt', 'updatedAt'],
            order: [['bank_name', 'ASC'], ['id', 'ASC']]
         }),
         this.getManualSyncQuota({ entityId: parsedEntityId }),
      ]);

      const mapped = rows.map((r) => BankService.#mapBankAccountRow(r));
      return {
         ok: true,
         total: mapped.length,
         rows: mapped,
         emisso_sync_quota: emissoSyncQuota,
      };
   }

   async createBankAccount({ entityId, bankName, accountNumber, currency, initialBalance, initialBalanceDate } = {}) {
      const parsedEntityId = Number(entityId);
      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
         throw boom.badRequest('entityId invalido');
      }

      const payload = BankService.#normalizeBankAccountPayload({
         bankName,
         accountNumber,
         currency,
         requireAccountNumber: true
      });
      const accountNumberStored = BankService.#formatAccountNumberForStorage(payload.account_number_plain);
      const initialBalancePayload = BankService.#normalizeInitialBalancePayload({ initialBalance, initialBalanceDate });

      const duplicate = await models.EntityBankAccount.findOne({
         attributes: ['id'],
         where: {
            entity_id: parsedEntityId,
            bank_name: payload.bank_name,
            account_number: accountNumberStored,
            currency: payload.currency
         }
      });
      if (duplicate) {
         throw boom.conflict('ya existe una cuenta bancaria con ese banco, numero y moneda');
      }

      const created = await models.EntityBankAccount.create({
         entity_id: parsedEntityId,
         bank_name: payload.bank_name,
         account_number: accountNumberStored,
         currency: payload.currency,
         ...initialBalancePayload
      });

      return {
         ok: true,
         row: BankService.#mapBankAccountRow(created)
      };
   }

   async updateBankAccount({ entityId, accountId, bankName, accountNumber, currency, initialBalance, initialBalanceDate } = {}) {
      const parsedEntityId = Number(entityId);
      const parsedAccountId = Number(accountId);

      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
         throw boom.badRequest('entityId invalido');
      }
      if (!Number.isInteger(parsedAccountId) || parsedAccountId <= 0) {
         throw boom.badRequest('accountId invalido');
      }

      const payload = BankService.#normalizeBankAccountPayload({
         bankName,
         accountNumber,
         currency,
         requireAccountNumber: false
      });
      const initialBalancePayload = BankService.#normalizeInitialBalancePayload({ initialBalance, initialBalanceDate });

      const account = await models.EntityBankAccount.findOne({
         where: {
            id: parsedAccountId,
            entity_id: parsedEntityId
         }
      });
      if (!account) throw boom.notFound('cuenta bancaria no encontrada para la entidad');

      const currentPlain = BankService.#decryptAccountNumberFromStorage(account.account_number);
      const resolvedPlain = payload.account_number_plain || currentPlain;
      if (!resolvedPlain) throw boom.badRequest('no se pudo resolver accountNumber actual');
      const accountNumberStored = BankService.#formatAccountNumberForStorage(resolvedPlain);

      const duplicate = await models.EntityBankAccount.findOne({
         attributes: ['id'],
         where: {
            id: { [Op.ne]: parsedAccountId },
            entity_id: parsedEntityId,
            bank_name: payload.bank_name,
            account_number: accountNumberStored,
            currency: payload.currency
         }
      });
      if (duplicate) {
         throw boom.conflict('ya existe otra cuenta bancaria con ese banco, numero y moneda');
      }

      await account.update({
         bank_name: payload.bank_name,
         account_number: accountNumberStored,
         currency: payload.currency,
         ...initialBalancePayload
      });

      return {
         ok: true,
         row: BankService.#mapBankAccountRow(account)
      };
   }

   async deleteBankAccount({ entityId, accountId } = {}) {
      const parsedEntityId = Number(entityId);
      const parsedAccountId = Number(accountId);

      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
         throw boom.badRequest('entityId invalido');
      }
      if (!Number.isInteger(parsedAccountId) || parsedAccountId <= 0) {
         throw boom.badRequest('accountId invalido');
      }

      const account = await models.EntityBankAccount.findOne({
         where: {
            id: parsedAccountId,
            entity_id: parsedEntityId
         }
      });
      if (!account) throw boom.notFound('cuenta bancaria no encontrada para la entidad');

      const txCount = await models.EntityBankTransaction.count({
         where: {
            entity_id: parsedEntityId,
            entity_bank_account_id: parsedAccountId
         }
      });
      if (txCount > 0) {
         throw boom.conflict('no se puede eliminar la cuenta porque tiene movimientos asociados');
      }

      await account.destroy();

      return {
         ok: true,
         removed: parsedAccountId
      };
   }

   // elimina un movimiento bancario individual (solo si no esta conciliado)
   async deleteTransaction({ entityId, id } = {}) {
      const parsedEntityId = Number(entityId);
      const parsedId = Number(id);

      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
         throw boom.badRequest('entityId invalido');
      }
      if (!Number.isInteger(parsedId) || parsedId <= 0) {
         throw boom.badRequest('id de movimiento invalido');
      }

      const tx = await models.EntityBankTransaction.findOne({
         where: { id: parsedId, entity_id: parsedEntityId }
      });
      if (!tx) throw boom.notFound('movimiento bancario no encontrado para la entidad');

      const [docLinkCount, matchLinkCount] = await Promise.all([
         models.BankTransactionDocument.count({ where: { entity_bank_transaction_id: parsedId } }),
         models.BankTransactionMatch.count({
            where: {
               [Op.or]: [
                  { source_bank_transaction_id: parsedId },
                  { target_bank_transaction_id: parsedId }
               ]
            }
         })
      ]);

      if (docLinkCount > 0 || matchLinkCount > 0) {
         throw boom.conflict('el movimiento esta conciliado, debes deshacer la conciliacion antes de eliminarlo');
      }

      await tx.destroy();

      return { ok: true, removed: parsedId };
   }

   async revealBankAccountNumber({ entityId, accountId } = {}) {
      const parsedEntityId = Number(entityId);
      const parsedAccountId = Number(accountId);

      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) {
         throw boom.badRequest('entityId invalido');
      }
      if (!Number.isInteger(parsedAccountId) || parsedAccountId <= 0) {
         throw boom.badRequest('accountId invalido');
      }

      const account = await models.EntityBankAccount.findOne({
         attributes: ['id', 'entity_id', 'bank_name', 'account_number', 'currency', 'createdAt', 'updatedAt'],
         where: {
            id: parsedAccountId,
            entity_id: parsedEntityId
         }
      });
      if (!account) throw boom.notFound('cuenta bancaria no encontrada para la entidad');

      const full = BankService.#decryptAccountNumberFromStorage(account.account_number);
      if (!full) throw boom.badImplementation('no fue posible desencriptar el numero de cuenta');

      return {
         ok: true,
         row: {
            ...BankService.#mapBankAccountRow(account),
            account_number_full: full
         }
      };
   }

   // lista movimientos bancarios con filtros para el frontend
   async listTransactions({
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
      soloPendientes = false,
      limit = 100,
      offset = 0,
      sort = 'issued_at:desc,id:desc'
   } = {}) {
      const { models, sequelize } = require('../libs/sequelize');
      const { Op } = require('sequelize');

      const where = {};

      // 1) filtros base por entidad y cuenta
      if (entityId) where.entity_id = entityId;
      if (accountId) where.entity_bank_account_id = accountId;

      // 2) tipo (income/expense)
      if (tipo === 'Abonos') where.type = 'income';
      if (tipo === 'Cargos') where.type = 'expense';

      // 3) rango de fechas (issued_at)
      if (fechaIni || fechaFin) {
         where.issued_at = {};
         if (fechaIni) where.issued_at[Op.gte] = new Date(`${fechaIni}T00:00:00.000Z`);
         if (fechaFin) where.issued_at[Op.lte] = new Date(`${fechaFin}T23:59:59.999Z`);
      }

      // 4) monto exacto (en BD amount es positivo; el signo lo da 'type')
      if (monto != null && monto !== '') {
         const n = Number(String(monto).replace(/\./g, '').replace(',', '.'));
         if (Number.isFinite(n)) {
            where.amount = Math.abs(n);
         }
      }

      // 5) filtros por descripción (LIKE) combinables
      const descLikes = [];
      if (descripcion) descLikes.push({ description: { [Op.like]: `%${descripcion}%` } });
      if (rut) descLikes.push({ description: { [Op.like]: `%${rut}%` } });
      if (nro) descLikes.push({ description: { [Op.like]: `${nro}%` } }); // prefijo típico de N° op

      if (descLikes.length === 1) {
         Object.assign(where, descLikes[0]);
      } else if (descLikes.length > 1) {
         where[Op.and] = (where[Op.and] || []).concat(descLikes);
      }

      // filtro por folio conciliado
      if (folioConciliado) {
         const folioClean = String(folioConciliado).trim();
         const baseAlias = models.EntityBankTransaction.name || 'EntityBankTransaction';
         const existsSql = `(EXISTS (
            SELECT 1 FROM bank_transaction_documents btd
            JOIN entity_sii_documents esd ON btd.entity_sii_document_id = esd.id
            WHERE btd.entity_bank_transaction_id = \`${baseAlias}\`.id
            AND esd.folio = ${sequelize.escape(folioClean)}
         ))`;
         (where[Op.and] = where[Op.and] || []).push(
            sequelize.where(sequelize.literal(existsSql), true)
         );
      }

      // 6) ordenamiento (permite múltiples "campo:dir" separados por coma)
      let order = [['issued_at', 'DESC'], ['id', 'DESC']];
      if (sort) {
         const parts = String(sort).split(',').map(s => s.trim()).filter(Boolean);
         const allowed = new Set(['issued_at', 'amount', 'id', 'balance']);
         const parsed = [];
         for (const p of parts) {
            const [col, dirRaw] = p.split(':');
            const dir = (String(dirRaw || 'desc').toUpperCase() === 'ASC') ? 'ASC' : 'DESC';
            if (allowed.has(col)) parsed.push([col, dir]);
         }
         if (parsed.length) order = parsed;
      }

      const baseAlias = models.EntityBankTransaction.name || 'EntityBankTransaction';
      const baseQuoted = `\`${baseAlias}\``; // MySQL quoting

      // Suma aplicada contra el movimiento (tabla de asociación many-to-many)
      const appliedSumSQL = BankService.#bankAppliedSumSql(baseQuoted);
      const remainingSQL = BankService.#bankRemainingSql(baseQuoted);
      const runningBalanceSQL = BankService.#bankRunningBalanceSql(baseQuoted);

      // Filtro "solo pendientes"
      if (soloPendientes) {
         (where[Op.and] = where[Op.and] || []).push(
            sequelize.where(sequelize.literal(remainingSQL), { [Op.gt]: 0 })
         );
      }

      const includeBankAccount = {
         model: models.EntityBankAccount,
         as: 'bank_account',
         attributes: ['id', 'bank_name', 'account_number', 'currency']
      };

      if (cuenta && String(cuenta).trim()) {
         const q = String(cuenta).trim();
         includeBankAccount.where = {
            [Op.or]: [
               { bank_name: { [Op.like]: `%${q}%` } },
               { account_number: { [Op.like]: `%:${q}%` } },
               { account_number: { [Op.like]: `%${q}%` } }
            ]
         };
         includeBankAccount.required = true;
      }

      // 7) consulta y mapeo
      const { rows, count } = await models.EntityBankTransaction.findAndCountAll({
         where,
         limit,
         offset,
         order,
         distinct: true, // evita duplicados en el count cuando hay include
         attributes: {
            include: [
               [sequelize.literal(appliedSumSQL), 'applied_sum'],
               [sequelize.literal(remainingSQL), 'remaining_amount'],
               [sequelize.literal(runningBalanceSQL), 'running_balance']
            ]
         },
         include: [includeBankAccount]
      });

      // helper: intenta extraer un "documento" al inicio de la descripcion (p.ej. "0270747809 Transf...")
      const extractDoc = (s) => {
         const m = String(s || '').trim().match(/^([0-9A-Z]{8,12})\b/);
         return m ? BankService.#normalizeDocumentRef(m[1]) : null;
      };

      const mapped = rows.map((r) => {
         const sign = r.type === 'expense' ? -1 : 1; // expense = cargo, income = abono
         const remaining = typeof r.get === 'function'
            ? Number(r.get('remaining_amount') ?? 0)
            : Number(r.remaining_amount ?? 0);
         const runningBalanceRaw = typeof r.get === 'function'
            ? r.get('running_balance')
            : r.running_balance;
         const runningBalance = runningBalanceRaw != null ? Number(runningBalanceRaw) : (r.balance != null ? Number(r.balance) : null);
         return {
            _id: `tx-${r.id}`,
            source: 'bank',
            fecha: r.issued_at?.toISOString?.().slice(0, 10) || null,
            cuenta_corriente: (() => {
               const a = r.bank_account || {};
               if (a.alias) return a.alias;
               const plain = BankService.#decryptAccountNumberFromStorage(a.account_number);
               const masked = plain
                  ? BankService.#maskAccountNumber(plain)
                  : (() => {
                     const last4 = BankService.#extractLast4FromStorage(a.account_number);
                     return last4 ? `****${last4}` : '';
                  })();
               const currencyLabel = a.currency === 'USD' ? 'DOLAR' : a.currency;
               const parts = [a.bank_name, masked, currencyLabel].filter(Boolean);
               return parts.length ? parts.join(' - ') : (r.entity_bank_account_id ?? null);
            })(),

            documento: BankService.#normalizeDocumentRef(r.document_ref) || extractDoc(r.description),
            descripcion: r.description || '',
            monto: sign * Number(r.amount || 0),
            balance: runningBalance,
            sucursal: r.branch || null,
            raw: {
               id: r.id,
               entity_id: r.entity_id,
               entity_bank_account_id: r.entity_bank_account_id,
               type: r.type,
               amount: Number(r.amount || 0),
               balance: runningBalance,
               document_ref: BankService.#normalizeDocumentRef(r.document_ref),
               branch: r.branch || null,
               issued_at: r.issued_at,
               sii_document_id: r.sii_document_id,
               applied_sum: Number(r.get?.('applied_sum') ?? 0),
               remaining_amount: remaining,
            }
         };
      });

      return {
         ok: true,
         total: count,
         limit,
         offset,
         rows: mapped
      };
   }

   async reconcile({ entityId, bank_transaction_id, document_id, amount = null }) {

      if (!entityId) throw boom.badRequest("entityId is required");
      if (!bank_transaction_id) throw boom.badRequest("bank_transaction_id is required");
      if (!document_id) throw boom.badRequest("document_id is required");
      if (amount != null && !(Number(amount) > 0)) throw boom.badRequest("El monto debe ser un número positivo");

      return await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (t) => {
         return await this.#reconcileWithTx({ entityId, bank_transaction_id, document_id, amount, method: 'manual', t });
      });

   }

   async reconcileDirectExpense({ entityId, bank_transaction_id, account_id, counterparty_rut = null, counterparty_name = null, concept = null, expense_type = 'GASTO', cost_center = null, amount = null }) {
      const parsedEntityId = Number(entityId);
      const parsedBankTxId = Number(bank_transaction_id);
      const parsedAccountId = Number(account_id);

      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) throw boom.badRequest("entityId es requerido");
      if (!Number.isInteger(parsedBankTxId) || parsedBankTxId <= 0) throw boom.badRequest("bank_transaction_id es requerido");
      if (!Number.isInteger(parsedAccountId) || parsedAccountId <= 0) throw boom.badRequest("account_id (cuenta contable) es requerido");

      return await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (t) => {
         // 1) Verificar cuenta contable
         const accountingAccount = await models.AccountingAccount.findOne({
            where: { id: parsedAccountId, entity_id: parsedEntityId },
            transaction: t,
         });
         if (!accountingAccount) throw boom.badRequest("Cuenta contable no encontrada para la entidad");
         if (accountingAccount.is_title) throw boom.badRequest("No se puede imputar a una cuenta título");

         // 2) Bloquear y validar movimiento bancario
         const bankTx = await models.EntityBankTransaction.findOne({
            where: { id: parsedBankTxId, entity_id: parsedEntityId },
            attributes: ["id", "entity_id", "entity_bank_account_id", "type", "amount", "issued_at", "description"],
            transaction: t,
            lock: t.LOCK.UPDATE,
         });
         if (!bankTx) throw boom.notFound("Movimiento bancario no encontrado para la entidad");
         if (bankTx.type !== 'expense') throw boom.badRequest("Solo se pueden conciliar como egreso los movimientos bancarios de tipo cargo");

         // 3) Calcular saldo disponible del movimiento bancario
         const bankRemainingSql = BankService.#bankRemainingSql("bt");
         const [agg] = await sequelize.query(
            `
            SELECT bt.amount AS bank_amount, ${bankRemainingSql} AS bank_remaining
            FROM entity_bank_transactions bt
            WHERE bt.id = :bankTxId AND bt.entity_id = :entityId
            GROUP BY bt.id
            `,
            { type: QueryTypes.SELECT, transaction: t, replacements: { bankTxId: bankTx.id, entityId: parsedEntityId } }
         );

         const bankRemaining = Number(agg?.bank_remaining ?? 0);
         if (bankRemaining <= 0) throw boom.conflict("El movimiento bancario no tiene saldo disponible para conciliar");

         const toApply = amount != null ? Number(amount) : bankRemaining;
         if (!Number.isFinite(toApply) || toApply <= 0) throw boom.badRequest("Monto a aplicar inválido");
         if (toApply > bankRemaining + 1e-6) throw boom.conflict("El monto excede el saldo disponible del movimiento bancario");

         const cleanRut = counterparty_rut ? String(counterparty_rut).trim().toUpperCase() : null;
         const cleanName = counterparty_name ? String(counterparty_name).trim() : (concept || bankTx.description || 'Gasto Directo');
         const issueDate = bankTx.issued_at
            ? (String(bankTx.issued_at.toISOString ? bankTx.issued_at.toISOString() : bankTx.issued_at).slice(0, 10))
            : new Date().toISOString().slice(0, 10);

         // 4) Crear documento de gasto manual en entity_sii_documents
         const newDoc = await models.EntitySiiDocument.create(
            {
               entity_id: parsedEntityId,
               operation_type: 'EXPENSE',
               source: 'MANUAL',
               doc_type_code: null, // Representa recibo / comprobante de gasto sin DTE
               folio: null,
               issue_date: issueDate,
               due_date: null,
               counterparty_rut: cleanRut,
               counterparty_name: cleanName,
               total_amount: toApply,
               amount_net: toApply,
               amount_vat: 0,
               amount_exempt: toApply,
               state_id: 1,
            },
            { transaction: t }
         );

         // 5) Enlazar conciliación bancaria
         const link = await models.BankTransactionDocument.create(
            {
               entity_bank_transaction_id: bankTx.id,
               entity_sii_document_id: newDoc.id,
               amount_applied: toApply,
            },
            { transaction: t }
         );

         // 6) Si hay RUT, guardar regla contable para recordar la cuenta asignada
         if (cleanRut) {
            try {
               await models.AccountingRule.upsert(
                  {
                     entity_id: parsedEntityId,
                     counterparty_rut: cleanRut,
                     counterparty_name: cleanName,
                     account_id: accountingAccount.id,
                     cost_center: cost_center || null,
                  },
                  { transaction: t }
               );
            } catch (_) {}
         }

         // 7) Generación automática de Asiento Contable
         let createdEntry = null;
         try {
            const AccountingService = require('./accounting.service');
            const accountingService = new AccountingService();
            await accountingService.ensureDefaultPlan(parsedEntityId);
            const accounts = await models.AccountingAccount.findAll({ where: { entity_id: parsedEntityId }, transaction: t });

            const entityBankAcc = await models.EntityBankAccount.findByPk(bankTx.entity_bank_account_id, { transaction: t });
            const bankName = entityBankAcc ? entityBankAcc.bank_name.toLowerCase() : '';
            let bankAcc = accounts.find(a => bankName && a.name.toLowerCase().includes(bankName));
            if (!bankAcc) {
               bankAcc = accounts.find(a => a.name.toLowerCase().includes('banco')) || accounts.find(a => a.code.startsWith('11.02.'));
            }

            const prefix = expense_type === 'IMPUESTO'
               ? 'Pago Impuesto'
               : (expense_type === 'PREVIRED'
                  ? 'Pago Previred'
                  : (expense_type === 'REMUNERACION'
                     ? 'Pago Sueldos'
                     : (expense_type === 'HONORARIO'
                        ? 'Pago Honorarios'
                        : (expense_type === 'COSTO' ? 'Costo' : 'Gasto'))));
            const finalGlosa = concept ? concept.trim() : `${prefix}: ${cleanName || bankTx.description || accountingAccount.name}`.trim();

            if (bankAcc) {
               createdEntry = await accountingService.createEntry(parsedEntityId, {
                  entry_date: issueDate,
                  concept: finalGlosa,
                  source_type: 'BANK_MOVEMENT',
                  source_id: bankTx.id,
                  items: [
                     {
                        account_id: accountingAccount.id,
                        description: finalGlosa,
                        debit: toApply,
                        credit: 0,
                        counterparty_rut: cleanRut,
                        counterparty_name: cleanName,
                        cost_center: cost_center || null,
                     },
                     {
                        account_id: bankAcc.id,
                        description: `Egreso Banco ${bankTx.description || ''}`.trim(),
                        debit: 0,
                        credit: toApply,
                        counterparty_rut: cleanRut,
                        counterparty_name: cleanName,
                     }
                  ]
               });
            }
         } catch (accErr) {
            console.warn("⚠️ No se pudo generar el asiento contable del egreso directo:", accErr.message);
         }

         return {
            ok: true,
            applied: {
               id: link.id,
               bank_transaction_id: bankTx.id,
               document_id: newDoc.id,
               amount_applied: toApply,
            },
            document: newDoc,
            entry: createdEntry,
            bank: {
               id: bankTx.id,
               amount: bankTx.amount,
               remaining_after: Math.max(0, bankRemaining - toApply),
            }
         };
      });
   }

   async searchBankCounterparts({ entityId, bank_transaction_id, q = null, limit = 50 }) {
      const parsedEntityId = Number(entityId);
      const sourceId = Number(bank_transaction_id);
      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) throw boom.badRequest("entityId is required");
      if (!Number.isInteger(sourceId) || sourceId <= 0) throw boom.badRequest("bank_transaction_id is required");

      const remainingSQL = BankService.#bankRemainingSql("bt");
      const [source] = await sequelize.query(
         `
         SELECT bt.id, bt.type, bt.amount, bt.issued_at, ${remainingSQL} AS remaining_amount
         FROM entity_bank_transactions bt
         WHERE bt.id = :sourceId AND bt.entity_id = :entityId
         LIMIT 1
         `,
         { replacements: { sourceId, entityId: parsedEntityId }, type: QueryTypes.SELECT }
      );

      if (!source) throw boom.notFound("Movimiento bancario no encontrado para la entidad");
      const sourceRemaining = Number(source.remaining_amount || 0);
      if (!(sourceRemaining > 0)) return { ok: true, rows: [], total: 0 };

      const search = String(q || '').trim();
      const searchClause = search
         ? `AND (
            bt.description LIKE :searchLike
            OR bt.document_ref LIKE :searchLike
            OR ba.bank_name LIKE :searchLike
            OR CAST(bt.amount AS CHAR) LIKE :searchLike
         )`
         : '';

      const rows = await sequelize.query(
         `
         SELECT
            bt.id,
            bt.entity_id,
            bt.entity_bank_account_id,
            bt.type,
            bt.amount,
            bt.description,
            bt.document_ref,
            bt.branch,
            bt.issued_at,
            ba.bank_name,
            ba.account_number,
            ba.currency,
            ${remainingSQL} AS remaining_amount,
            ABS(${remainingSQL} - :sourceRemaining) AS amount_distance,
            ABS(DATEDIFF(DATE(bt.issued_at), DATE(:sourceIssuedAt))) AS date_distance
         FROM entity_bank_transactions bt
         JOIN entity_bank_accounts ba ON ba.id = bt.entity_bank_account_id
         WHERE bt.entity_id = :entityId
           AND bt.id <> :sourceId
           AND bt.type <> :sourceType
           ${searchClause}
         HAVING remaining_amount > 0
         ORDER BY amount_distance ASC, date_distance ASC, bt.issued_at DESC, bt.id DESC
         LIMIT :limit
         `,
         {
            replacements: {
               entityId: parsedEntityId,
               sourceId,
               sourceType: source.type,
               sourceRemaining,
               sourceIssuedAt: source.issued_at,
               searchLike: `%${search}%`,
               limit: Math.min(Math.max(Number(limit) || 50, 1), 100),
            },
            type: QueryTypes.SELECT,
         }
      );

      const mapped = rows.map((row) => {
         const plain = BankService.#decryptAccountNumberFromStorage(row.account_number);
         const masked = plain
            ? BankService.#maskAccountNumber(plain)
            : (() => {
               const last4 = BankService.#extractLast4FromStorage(row.account_number);
               return last4 ? `****${last4}` : '';
            })();
         const currencyLabel = row.currency === 'USD' ? 'DOLAR' : row.currency;

         return {
            id: Number(row.id),
            target_kind: 'bank_transaction',
            bank_type: row.type,
            issue_date: row.issued_at?.toISOString?.().slice(0, 10) || String(row.issued_at || '').slice(0, 10),
            description: row.description || '',
            counterparty_name: row.description || '',
            folio: BankService.#normalizeDocumentRef(row.document_ref) || `MOV-${row.id}`,
            total_amount: Number(row.amount || 0),
            remaining_amount: Number(row.remaining_amount || 0),
            account_label: [row.bank_name, masked, currencyLabel].filter(Boolean).join(' - '),
            document_ref: BankService.#normalizeDocumentRef(row.document_ref),
         };
      });

      return { ok: true, rows: mapped, total: mapped.length };
   }

   async searchBankCandidatesForDocument({ entityId, document_id, operation_type = null, q = null, limit = 20 }) {
      const parsedEntityId = Number(entityId);
      const docId = Number(document_id);
      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) throw boom.badRequest("entityId is required");
      if (!Number.isInteger(docId) || docId <= 0) throw boom.badRequest("document_id is required");

      const doc = await models.EntitySiiDocument.findOne({
         where: { id: docId, entity_id: parsedEntityId }
      });
      if (!doc) throw boom.notFound("Documento no encontrado para la entidad");

      const rawOp = operation_type || 
                    doc.operation_type || 
                    doc.operationType || 
                    doc.getDataValue?.('operation_type') || 
                    doc.getDataValue?.('operationType');
      const op = String(rawOp || '').toUpperCase();
      let isExpense = true;
      if (op === 'INCOME' || op === 'VENTA' || op === 'VENTAS') {
         isExpense = false;
      } else if (op === 'EXPENSE' || op === 'COMPRA' || op === 'COMPRAS') {
         isExpense = true;
      } else {
         // Fallback por tipo de documento si operation_type es nulo en registros antiguos
         if ([39, 41, 48, 1001].includes(doc.doc_type_code)) {
            isExpense = false;
         } else {
            isExpense = true;
         }
      }
      const bankTxType = isExpense ? 'expense' : 'income';

      const remainingSQL = BankService.#bankRemainingSql("bt");
      const targetAmount = Math.abs(Number(doc.remaining_amount ?? doc.total_amount ?? 0));
      const docIssuedAt = doc.issue_date;

      const rawRut = doc.counterparty_rut ? String(doc.counterparty_rut).toUpperCase().trim() : '';
      const cleanRut = rawRut.replace(/[^0-9K]/g, '');
      const rutBody = cleanRut.length >= 2 ? cleanRut.slice(0, -1).replace(/^0+/, '') : '';
      const rutDv = cleanRut.length >= 2 ? cleanRut.slice(-1) : '';
      const rutDottedBody = rutBody ? rutBody.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
      const rutDottedFull = rutDottedBody && rutDv ? `${rutDottedBody}-${rutDv}` : '';
      const rutCleanFull = rutBody && rutDv ? `${rutBody}-${rutDv}` : '';

      const nameWords = (doc.counterparty_name || '')
         .replace(/[^a-zA-Z0-9\s]/g, ' ')
         .split(/\s+/)
         .filter(w => w.length > 3 && !['SPA', 'LTDA', 'EIRL', 'SOCIEDAD', 'CHILE', 'LIMITADA', 'INVERSIONES', 'SERVICIOS'].includes(w.toUpperCase()))
         .slice(0, 3);

      const search = String(q || '').trim();

      let searchClause = '';
      const replacements = {
         entityId: parsedEntityId,
         bankTxType,
         targetAmount,
         docIssuedAt: docIssuedAt || new Date().toISOString().slice(0, 10),
         limit: Math.min(Math.max(Number(limit) || 20, 1), 50),
      };

      if (search) {
         const cleanDigits = search.replace(/\D/g, '');
         let amountSearchClause = 'OR CAST(bt.amount AS CHAR) LIKE :searchLike';
         if (cleanDigits && cleanDigits.length >= 3) {
            replacements.cleanDigitsLike = `%${cleanDigits}%`;
            amountSearchClause += ` OR REPLACE(REPLACE(CAST(bt.amount AS CHAR), '.', ''), ',', '') LIKE :cleanDigitsLike`;
         }
         searchClause = `AND (
            bt.description LIKE :searchLike
            OR bt.document_ref LIKE :searchLike
            OR ba.bank_name LIKE :searchLike
            ${amountSearchClause}
         )`;
         replacements.searchLike = `%${search}%`;
      }

      replacements.rutCleanLike = cleanRut ? `%${cleanRut}%` : '%__NOMATCH__%';
      replacements.rutLike = rawRut ? `%${rawRut}%` : '%__NOMATCH__%';
      replacements.rutDottedLike = rutDottedFull ? `%${rutDottedFull}%` : '%__NOMATCH__%';
      replacements.rutDottedBodyLike = rutDottedBody && rutDottedBody.length >= 5 ? `%${rutDottedBody}%` : '%__NOMATCH__%';
      replacements.rutCleanFullLike = rutCleanFull ? `%${rutCleanFull}%` : '%__NOMATCH__%';

      const nameConditions = nameWords.map((w, idx) => {
         const param = `nameWord${idx}`;
         replacements[param] = `%${w}%`;
         return `bt.description LIKE :${param}`;
      });
      const nameMatchSql = nameConditions.length ? `(${nameConditions.join(' OR ')})` : '0';

      const rows = await sequelize.query(
         `
         SELECT
            bt.id,
            bt.entity_id,
            bt.entity_bank_account_id,
            bt.type,
            bt.amount,
            bt.description,
            bt.document_ref,
            bt.branch,
            bt.issued_at,
            ba.bank_name,
            ba.account_number,
            ba.currency,
            ${remainingSQL} AS remaining_amount,
            ABS(${remainingSQL} - :targetAmount) AS amount_distance,
            ABS(DATEDIFF(DATE(bt.issued_at), DATE(:docIssuedAt))) AS date_distance,
            CASE
               WHEN ABS(${remainingSQL} - :targetAmount) < 0.01 THEN 1
               ELSE 0
            END AS is_exact_amount,
            CASE
               WHEN (
                  bt.description LIKE :rutCleanLike
                  OR bt.description LIKE :rutLike
                  OR bt.description LIKE :rutDottedLike
                  OR bt.description LIKE :rutDottedBodyLike
                  OR bt.description LIKE :rutCleanFullLike
               ) THEN 1
               ELSE 0
            END AS is_rut_match,
            CASE
               WHEN ${nameMatchSql} THEN 1
               ELSE 0
            END AS is_name_match
         FROM entity_bank_transactions bt
         JOIN entity_bank_accounts ba ON ba.id = bt.entity_bank_account_id
         WHERE bt.entity_id = :entityId
           AND bt.type = :bankTxType
           ${searchClause}
         HAVING remaining_amount > 0
         ORDER BY (is_exact_amount * 3 + is_rut_match * 3 + is_name_match) DESC, amount_distance ASC, date_distance ASC, bt.issued_at DESC, bt.id DESC
         LIMIT :limit
         `,
         {
            replacements,
            type: QueryTypes.SELECT,
         }
      );

      const mapped = rows.map((row) => {
         const plain = BankService.#decryptAccountNumberFromStorage(row.account_number);
         const masked = plain
            ? BankService.#maskAccountNumber(plain)
            : (() => {
               const last4 = BankService.#extractLast4FromStorage(row.account_number);
               return last4 ? `****${last4}` : '';
            })();
         const currencyLabel = row.currency === 'USD' ? 'DOLAR' : row.currency;

         const cleanRowDesc = String(row.description || '').toUpperCase().replace(/[^0-9K]/g, '');
         const textHasRut = cleanRut && cleanRut.length >= 7 && (
            cleanRowDesc.includes(cleanRut) ||
            (rutBody && rutBody.length >= 6 && cleanRowDesc.includes(rutBody))
         );
         const isRutMatch = Boolean(Number(row.is_rut_match)) || Boolean(textHasRut);

         return {
            id: Number(row.id),
            bank_type: row.type,
            issue_date: row.issued_at?.toISOString?.().slice(0, 10) || String(row.issued_at || '').slice(0, 10),
            description: row.description || '',
            amount: Number(row.amount || 0),
            remaining_amount: Number(row.remaining_amount || 0),
            account_label: [row.bank_name, masked, currencyLabel].filter(Boolean).join(' - '),
            document_ref: BankService.#normalizeDocumentRef(row.document_ref),
            is_exact_amount: Boolean(Number(row.is_exact_amount)),
            is_rut_match: isRutMatch,
            is_name_match: Boolean(Number(row.is_name_match)),
            amount_distance: Number(row.amount_distance || 0),
            date_distance: Number(row.date_distance || 0),
         };
      });

      // Ordenar candidates poniendo primero los que tienen mejor coincidencia combinada
      mapped.sort((a, b) => {
         const scoreA = (a.is_exact_amount ? 3 : 0) + (a.is_rut_match ? 3 : 0) + (a.is_name_match ? 1 : 0);
         const scoreB = (b.is_exact_amount ? 3 : 0) + (b.is_rut_match ? 3 : 0) + (b.is_name_match ? 1 : 0);
         if (scoreB !== scoreA) return scoreB - scoreA;
         if (a.amount_distance !== b.amount_distance) return a.amount_distance - b.amount_distance;
         return a.date_distance - b.date_distance;
      });

      return {
         ok: true,
         document: {
            id: doc.id,
            folio: doc.folio,
            doc_type_code: doc.doc_type_code,
            counterparty_name: doc.counterparty_name,
            counterparty_rut: doc.counterparty_rut,
            total_amount: Number(doc.total_amount || 0),
            remaining_amount: targetAmount,
            issue_date: doc.issue_date,
            is_reconciled: Boolean(doc.is_reconciled || targetAmount <= 0),
         },
         candidates: mapped,
         total: mapped.length
      };
   }

   async #reconcileBankWithTx({ entityId, bank_transaction_id, target_bank_transaction_id, amount = null, method = 'manual', t }) {
      const parsedEntityId = Number(entityId);
      const sourceId = Number(bank_transaction_id);
      const targetId = Number(target_bank_transaction_id);
      if (!Number.isInteger(parsedEntityId) || parsedEntityId <= 0) throw boom.badRequest("entityId is required");
      if (!Number.isInteger(sourceId) || sourceId <= 0) throw boom.badRequest("bank_transaction_id is required");
      if (!Number.isInteger(targetId) || targetId <= 0) throw boom.badRequest("target_bank_transaction_id is required");
      if (sourceId === targetId) throw boom.badRequest("No se puede conciliar un movimiento consigo mismo");
      if (amount != null && !(Number(amount) > 0)) throw boom.badRequest("El monto debe ser un número positivo");

      const remainingSQL = BankService.#bankRemainingSql("bt");
      const loadTx = async (id) => {
         const [row] = await sequelize.query(
            `
            SELECT bt.id, bt.entity_id, bt.type, bt.amount, bt.description, bt.issued_at,
                   ${remainingSQL} AS remaining_amount
            FROM entity_bank_transactions bt
            WHERE bt.id = :id AND bt.entity_id = :entityId
            LIMIT 1
            FOR UPDATE
            `,
            { replacements: { id, entityId: parsedEntityId }, type: QueryTypes.SELECT, transaction: t }
         );
         return row;
      };

      const source = await loadTx(sourceId);
      const target = await loadTx(targetId);
      if (!source) throw boom.notFound("Movimiento bancario no encontrado para la entidad");
      if (!target) throw boom.notFound("Movimiento bancario destino no encontrado para la entidad");
      if (source.type === target.type) throw boom.badRequest("Los movimientos bancarios deben ser de tipos opuestos (Abono vs Cargo)");

      const sourceRemaining = Number(source.remaining_amount || 0);
      const targetRemaining = Number(target.remaining_amount || 0);
      if (sourceRemaining <= 0) throw boom.conflict("El movimiento bancario no tiene saldo disponible para conciliar");
      if (targetRemaining <= 0) throw boom.conflict("El movimiento bancario destino no tiene saldo disponible para conciliar");

      let toApply = amount != null ? Number(amount) : Math.min(sourceRemaining, targetRemaining);
      if (!Number.isFinite(toApply) || toApply <= 0) throw boom.badRequest("El monto a aplicar es inválido");
      if (toApply > sourceRemaining + 1e-6) throw boom.conflict("El monto excede el saldo disponible del movimiento bancario");
      if (toApply > targetRemaining + 1e-6) throw boom.conflict("El monto excede el saldo disponible del movimiento bancario destino");

      const dup = await models.BankTransactionMatch.findOne({
         where: {
            [Op.or]: [
               { source_bank_transaction_id: sourceId, target_bank_transaction_id: targetId, amount_applied: toApply },
               { source_bank_transaction_id: targetId, target_bank_transaction_id: sourceId, amount_applied: toApply },
            ],
         },
         transaction: t,
         lock: t.LOCK.UPDATE,
      });
      if (dup) throw boom.conflict("Ya existe una conciliación idéntica para este par y monto");

      const link = await models.BankTransactionMatch.create({
         source_bank_transaction_id: sourceId,
         target_bank_transaction_id: targetId,
         amount_applied: toApply,
         method: method,
      }, { transaction: t });

      const sourceAfter = await loadTx(sourceId);
      const targetAfter = await loadTx(targetId);

      return {
         ok: true,
         applied: {
            id: link.id,
            bank_transaction_id: sourceId,
            target_bank_transaction_id: targetId,
            amount_applied: toApply,
         },
         bank: {
            id: sourceId,
            type: source.type,
            amount: Number(source.amount || 0),
            remaining_before: sourceRemaining,
            remaining_after: Number(sourceAfter.remaining_amount || 0),
            description: source.description,
            issued_at: source.issued_at,
         },
         target: {
            id: targetId,
            type: target.type,
            amount: Number(target.amount || 0),
            remaining_before: targetRemaining,
            remaining_after: Number(targetAfter.remaining_amount || 0),
            description: target.description,
            issued_at: target.issued_at,
         },
      };
   }

   async reconcileBankTransaction({ entityId, bank_transaction_id, target_bank_transaction_id, amount = null }) {
      return await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (t) => {
         return await this.#reconcileBankWithTx({
            entityId,
            bank_transaction_id,
            target_bank_transaction_id,
            amount,
            method: 'manual',
            t
         });
      });
   }

   async unreconcile({ id, entityId, kind = 'document' }) {
      if (!id || !entityId) throw boom.badRequest('id and entityId are required');

      if (kind === 'bank_transaction') {
         return await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (t) => {
            const link = await models.BankTransactionMatch.findOne({
               where: { id },
               transaction: t,
               lock: t.LOCK.UPDATE,
            });
            if (!link) throw boom.notFound('Conciliación no encontrada');

            // validacion de pertenencia: join para verificar entity_id en ambos extremos del cruce
            const [own] = await sequelize.query(`
            SELECT 1
            FROM bank_transaction_matches btm
            JOIN entity_bank_transactions src ON src.id = btm.source_bank_transaction_id AND src.entity_id = :e
            JOIN entity_bank_transactions tgt ON tgt.id = btm.target_bank_transaction_id AND tgt.entity_id = :e
            WHERE btm.id = :id
            LIMIT 1
            `, { type: QueryTypes.SELECT, transaction: t, replacements: { id, e: entityId } });

            if (!own) throw boom.forbidden('La conciliación no pertenece a la entidad');

            await link.destroy({ transaction: t });

            return { ok: true, removed: id };
         });
      }

      return await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (t) => {
         const link = await sequelize.models.BankTransactionDocument.findOne({
            where: { id },
            transaction: t,
            lock: t.LOCK.UPDATE,
         });
         if (!link) throw boom.notFound('Conciliación no encontrada');

         // validacion de pertenencia: join para verificar entity_id en ambos lados
         const [own] = await sequelize.query(`
         SELECT bt.id AS bank_tx_id, d.id AS doc_id, d.source, d.doc_type_code
         FROM bank_transaction_documents btd
         JOIN entity_bank_transactions bt ON bt.id = btd.entity_bank_transaction_id AND bt.entity_id = :e
         JOIN entity_sii_documents d ON d.id = btd.entity_sii_document_id AND d.entity_id = :e
         WHERE btd.id = :id
         LIMIT 1
         `, { type: QueryTypes.SELECT, transaction: t, replacements: { id, e: entityId } });

         if (!own) throw boom.forbidden('La conciliación no pertenece a la entidad');

         await link.destroy({ transaction: t });

         // Si fue un gasto directo manual sin DTE, podemos anular el asiento bancario asociado para mantener los libros cuadrados
         try {
            await models.AccountingEntry.update(
               { status: 'ANNULLED' },
               {
                  where: {
                     entity_id: entityId,
                     source_type: 'BANK_MOVEMENT',
                     source_id: own.bank_tx_id,
                     status: 'POSTED'
                  },
                  transaction: t
               }
            );
         } catch (_) {}

         return { ok: true, removed: id };
      });
   }

   async listReconciliations({ entityId, bank_transaction_id = null, document_id = null, limit = 50, offset = 0 }) {
      // Optimización ultra-rápida (sub-milisegundo) al consultar por documento
      if (document_id && !bank_transaction_id) {
         const rows = await sequelize.query(
            `
            SELECT
               btd.id,
               btd.entity_bank_transaction_id AS bank_transaction_id,
               btd.entity_sii_document_id     AS document_id,
               btd.amount_applied,
               bt.type AS bank_type,
               bt.amount AS bank_amount,
               bt.issued_at AS bank_issued_at,
               bt.description AS bank_description,
               bt.document_ref,
               ba.bank_name,
               ba.account_number,
               ba.currency
            FROM bank_transaction_documents btd
            JOIN entity_bank_transactions bt ON bt.id = btd.entity_bank_transaction_id
            LEFT JOIN entity_bank_accounts ba ON ba.id = bt.entity_bank_account_id
            WHERE btd.entity_sii_document_id = :docId
            ORDER BY btd.id DESC
            LIMIT :limit
            `,
            {
               replacements: { docId: Number(document_id), limit: Math.min(Number(limit) || 10, 50) },
               type: QueryTypes.SELECT,
            }
         );

         const mappedRows = rows.map((row) => {
            const plain = BankService.#decryptAccountNumberFromStorage(row.account_number);
            const masked = plain
               ? BankService.#maskAccountNumber(plain)
               : (() => {
                  const last4 = BankService.#extractLast4FromStorage(row.account_number);
                  return last4 ? `****${last4}` : '';
               })();

            return {
               ...row,
               bank_name: row.bank_name || 'Banco',
               account_label: row.bank_name ? `${row.bank_name} ${masked}`.trim() : masked,
               issued_at: row.bank_issued_at,
               description: row.bank_description,
            };
         });

         return { total: mappedRows.length, rows: mappedRows };
      }

      const whereTx = bank_transaction_id ? 'AND btd.entity_bank_transaction_id = :bt' : '';
      const whereDoc = document_id ? 'AND btd.entity_sii_document_id = :doc' : '';

      const params = {
         e: entityId, bt: bank_transaction_id, doc: document_id,
         limit: Number(limit), offset: Number(offset),
      };

      const sql = `
         SELECT
            btd.id,
            btd.entity_bank_transaction_id AS bank_transaction_id,
            btd.entity_sii_document_id     AS document_id,
            btd.amount_applied,
            bt.type AS bank_type,
            bt.amount AS bank_amount,
            bt.issued_at AS bank_issued_at,
            bt.description AS bank_description,
            bt.document_ref,
            ba.bank_name,
            ba.account_number,
            ba.currency,
            d.doc_type_code,
            d.folio,
            d.issue_date,
            d.counterparty_rut,
            d.total_amount AS doc_amount
         FROM bank_transaction_documents btd
         JOIN entity_bank_transactions bt ON bt.id = btd.entity_bank_transaction_id AND bt.entity_id = :e
         LEFT JOIN entity_bank_accounts ba ON ba.id = bt.entity_bank_account_id
         JOIN entity_sii_documents d ON d.id = btd.entity_sii_document_id AND d.entity_id = :e
         WHERE 1=1
            ${whereTx}
            ${whereDoc}
         ORDER BY btd.id DESC
         LIMIT :limit OFFSET :offset
      `;
      const sqlCount = `
         SELECT COUNT(*) AS total
         FROM bank_transaction_documents btd
         JOIN entity_bank_transactions bt ON bt.id = btd.entity_bank_transaction_id AND bt.entity_id = :e
         JOIN entity_sii_documents d ON d.id = btd.entity_sii_document_id AND d.entity_id = :e
         WHERE 1=1
            ${whereTx}
            ${whereDoc}
      `;

      const [{ total }] = await sequelize.query(sqlCount, { replacements: params, type: QueryTypes.SELECT });
      const rows = await sequelize.query(sql, { replacements: params, type: QueryTypes.SELECT });

      let bankRows = [];
      if (bank_transaction_id && !document_id) {
         bankRows = await sequelize.query(
            `
            SELECT
               btm.id,
               'bank_transaction' AS kind,
               :bt AS bank_transaction_id,
               CASE
                  WHEN btm.source_bank_transaction_id = :bt THEN btm.target_bank_transaction_id
                  ELSE btm.source_bank_transaction_id
               END AS target_bank_transaction_id,
               btm.amount_applied,
               otherbt.type AS target_bank_type,
               otherbt.amount AS doc_amount,
               otherbt.issued_at AS issue_date,
               otherbt.description AS bank_description,
               otherbt.document_ref AS folio,
               NULL AS document_id,
               NULL AS doc_type_code,
               NULL AS counterparty_rut
            FROM bank_transaction_matches btm
            JOIN entity_bank_transactions selectedbt
              ON selectedbt.id = :bt
             AND selectedbt.entity_id = :e
            JOIN entity_bank_transactions otherbt
              ON otherbt.id = CASE
                  WHEN btm.source_bank_transaction_id = :bt THEN btm.target_bank_transaction_id
                  ELSE btm.source_bank_transaction_id
               END
             AND otherbt.entity_id = :e
            WHERE btm.source_bank_transaction_id = :bt
               OR btm.target_bank_transaction_id = :bt
            ORDER BY btm.id DESC
            LIMIT :limit OFFSET :offset
            `,
            { replacements: params, type: QueryTypes.SELECT }
         );
      }

      const mappedRows = rows.map((row) => {
         const plain = BankService.#decryptAccountNumberFromStorage(row.account_number);
         const masked = plain
            ? BankService.#maskAccountNumber(plain)
            : (() => {
               const last4 = BankService.#extractLast4FromStorage(row.account_number);
               return last4 ? `****${last4}` : '';
            })();

         return {
            ...row,
            bank_name: row.bank_name || 'Banco',
            account_label: row.bank_name ? `${row.bank_name} ${masked}`.trim() : masked,
            issued_at: row.bank_issued_at,
            description: row.bank_description,
         };
      });

      return { total: Number(total || 0) + bankRows.length, rows: [...mappedRows, ...bankRows] };
   }

   async #reconcileWithTx({ entityId, bank_transaction_id, document_id, amount = null, method = 'manual', t }) {
      // === Copia de tu reconcile actual, PERO:
      // 1) NO abras una nueva transaction; usa la `t` recibida.
      // 2) Donde usas queries, pasa { transaction: t }.
      // 3) Devuelve el mismo payload final.
      // 4) Mantén los mismos boom.* en inglés.

      // 1) lock filas
      const bankTx = await models.EntityBankTransaction.findOne({
         where: { id: bank_transaction_id, entity_id: entityId },
         attributes: ["id", "entity_id", "entity_bank_account_id", "type", "amount", "issued_at", "description"],
         transaction: t,
         lock: t.LOCK.UPDATE,
      });
      if (!bankTx) throw boom.notFound("Movimiento bancario no encontrado para la entidad");

      const doc = await models.EntitySiiDocument.findOne({
         where: { id: document_id, entity_id: entityId },
         attributes: ["id", "entity_id", "doc_type_code", "folio", "issue_date", "counterparty_rut", "total_amount", "received_date", "purchase_type", "operation_type"],
         transaction: t,
         lock: t.LOCK.UPDATE,
      });
      if (!doc) throw boom.notFound("Documento no encontrado para la entidad");



      const docTypeCode = Number(doc.doc_type_code);
      const docOperationType = String(
doc.get?.("operation_type") || doc.getDataValue?.("operation_type") || doc.operation_type || doc.operationType || ""
).toUpperCase();
      const isLegacyPurchaseDoc = !docOperationType
         && [33, 34].includes(docTypeCode)
         && Boolean(doc.received_date || doc.purchase_type);
      const isLegacyIncomeDoc = !docOperationType && (
         [39, 41, 48, 1001].includes(docTypeCode)
         || ([33, 34].includes(docTypeCode) && !doc.received_date && !doc.purchase_type)
      );
      const isLegacyExpenseDoc = !docOperationType && (
         [1002, 2001, 2002, 2003].includes(docTypeCode)
         || isLegacyPurchaseDoc
         || doc.doc_type_code == null
      );
      const isPurchaseDoc = docOperationType === "EXPENSE" || isLegacyExpenseDoc;
      const isIncomeDoc = docOperationType === "INCOME" || isLegacyIncomeDoc;




      if (bankTx.type === "expense") {
         if (!isPurchaseDoc) {
            throw boom.badRequest("Solo se permiten documentos de compra (gastos) para movimientos de cargo");
         }
      } else if (bankTx.type === "income") {
         if (!isIncomeDoc) {
            throw boom.badRequest("No se pueden conciliar documentos de compra con movimientos de abono");
         }
      }

      const docReconcileAmount = BankService.#documentReconcileAmountSql("d");
      const docCreditNotesSum = BankService.#creditNotesSumSql("d");
      const bankRemainingSql = BankService.#bankRemainingSql("bt");

      const [agg] = await sequelize.query(
         `
         SELECT
            bt.amount AS bank_amount,
            ${bankRemainingSql} AS bank_remaining,
            ${docReconcileAmount} AS doc_amount,
            (${docReconcileAmount} - IFNULL(SUM(btd2.amount_applied),0) - ${docCreditNotesSum}) AS doc_remaining
         FROM entity_bank_transactions bt
         JOIN entity_sii_documents d ON d.id = :docId AND d.entity_id = :entityId
         LEFT JOIN bank_transaction_documents btd2 ON btd2.entity_sii_document_id = d.id
         WHERE bt.id = :bankTxId AND bt.entity_id = :entityId
         GROUP BY bt.id, d.id
         `,
         { type: QueryTypes.SELECT, transaction: t, replacements: { bankTxId: bankTx.id, docId: doc.id, entityId } }
      );

      if (!agg) throw boom.badImplementation("No se pudieron calcular los saldos");

      const bankRemaining = Number(agg.bank_remaining ?? 0);
      const docRemaining = Number(agg.doc_remaining ?? 0);
      if (bankRemaining <= 0) throw boom.conflict("El movimiento bancario no tiene saldo disponible para conciliar");
      if (docRemaining <= 0) throw boom.conflict("El documento no tiene saldo disponible para conciliar");

      let toApply = amount != null ? Number(amount) : Math.min(bankRemaining, docRemaining);
      if (!Number.isFinite(toApply) || toApply <= 0) throw boom.badRequest("El monto a aplicar es inválido");
      if (toApply > bankRemaining + 1e-6) throw boom.conflict("El monto excede el saldo disponible del movimiento bancario");
      if (toApply > docRemaining + 1e-6) throw boom.conflict("El monto excede el saldo disponible del documento");

      const dup = await models.BankTransactionDocument.findOne({
         where: {
            entity_bank_transaction_id: bankTx.id,
            entity_sii_document_id: doc.id,
            amount_applied: toApply,
         },
         transaction: t,
         lock: t.LOCK.UPDATE,
      });
      if (dup) { throw boom.conflict("Ya existe una conciliación idéntica para este par y monto"); }

      const link = await models.BankTransactionDocument.create(
         {
            entity_bank_transaction_id: bankTx.id,
            entity_sii_document_id: doc.id,
            amount_applied: toApply,
         },
         { transaction: t }
      );

      // Generación del Asiento Contable del movimiento bancario (Pago / Cobro)
      try {
         const AccountingService = require('./accounting.service');
         const accountingService = new AccountingService();
         await accountingService.ensureDefaultPlan(entityId);
         const accounts = await models.AccountingAccount.findAll({ where: { entity_id: entityId } });
         
         const entityBankAcc = await models.EntityBankAccount.findByPk(bankTx.entity_bank_account_id);
         const bankName = entityBankAcc ? entityBankAcc.bank_name.toLowerCase() : '';
         let bankAcc = accounts.find(a => bankName && a.name.toLowerCase().includes(bankName));
         if (!bankAcc) {
            bankAcc = accounts.find(a => a.name.toLowerCase().includes('banco'));
         }
         const clientesAcc = accounts.find(a => a.code === '11.05.10' || a.name.toLowerCase().includes('clientes'));
         const proveedoresAcc = accounts.find(a => a.code === '21.07.10' || a.name.toLowerCase().includes('proveedores'));
         const honorariosPorPagar = accounts.find(a => a.code === '21.12.15' || a.name.toLowerCase().includes('honorarios por pagar'));
         const remunPorPagar = accounts.find(a => a.code === '21.12.10' || a.name.toLowerCase().includes('remuneraciones por pagar'));
         const previredPorPagar = accounts.find(a => a.code === '21.12.55' || a.name.toLowerCase().includes('cotizaciones previsionales'));
         const finiquitoPorPagar = accounts.find(a => a.code === '21.12.70' || a.name.toLowerCase().includes('finiquitos por pagar'));
         const clientesBoletasAcc = accounts.find(a => a.code === '11.05.20' || a.name.toLowerCase().includes('clientes boletas')) || clientesAcc;

         const rut = (doc.counterparty_rut || '').toUpperCase();
         const name = doc.counterparty_name || '';

         if (bankTx.type === 'expense' && bankAcc) {
            const docTypeCode = Number(doc.get?.("doc_type_code") || doc.doc_type_code || 0);
            const isHonorario = docTypeCode === 1002;
            const isRemun = docTypeCode === 2001;
            const isPrevired = docTypeCode === 2002;
            const isFiniquito = docTypeCode === 2003;
            const contraCuenta =
               (isHonorario && honorariosPorPagar) ? honorariosPorPagar :
               (isRemun && remunPorPagar) ? remunPorPagar :
               (isPrevired && previredPorPagar) ? previredPorPagar :
               (isFiniquito && finiquitoPorPagar) ? finiquitoPorPagar :
               proveedoresAcc;
            const contraDesc = isHonorario
               ? 'Pago Honorarios'
               : isRemun
               ? 'Pago Remuneración'
               : isPrevired
               ? 'Pago Previred'
               : isFiniquito
               ? 'Pago Finiquito'
               : 'Pago Proveedor';
            if (contraCuenta) {
               await accountingService.createEntry(entityId, {
                  entry_date: bankTx.issued_at || doc.issue_date,
                  concept: `Pago Banco Folio ${doc.folio || '-'} - ${name || rut}`,
                  source_type: 'BANK_MOVEMENT',
                  source_id: bankTx.id,
                  items: [
                     {
                        account_id: contraCuenta.id,
                        description: `${contraDesc} Folio ${doc.folio || '-'}`,
                        debit: toApply,
                        credit: 0,
                        counterparty_rut: rut,
                        counterparty_name: name,
                     },
                     {
                        account_id: bankAcc.id,
                        description: `Egreso Banco ${bankTx.description || ''}`,
                        debit: 0,
                        credit: toApply,
                        counterparty_rut: rut,
                        counterparty_name: name,
                     }
                  ]
               });
            }
         } else if (bankTx.type === 'income' && bankAcc) {
            const docTypeCode = Number(doc.get?.("doc_type_code") || doc.doc_type_code || 0);
            const isBoleta = [39, 41, 48].includes(docTypeCode);
            const contraCuenta = isBoleta ? clientesBoletasAcc : clientesAcc;
            const contraDesc = isBoleta ? 'Abono Boleta' : 'Abono Cliente';
            if (contraCuenta) {
               await accountingService.createEntry(entityId, {
                  entry_date: bankTx.issued_at || doc.issue_date,
                  concept: `Cobro Banco Folio ${doc.folio || '-'} - ${name || rut || 'Cliente'}`,
                  source_type: 'BANK_MOVEMENT',
                  source_id: bankTx.id,
                  items: [
                     {
                        account_id: bankAcc.id,
                        description: `Ingreso Banco ${bankTx.description || ''}`,
                        debit: toApply,
                        credit: 0,
                        counterparty_rut: rut,
                        counterparty_name: name,
                     },
                     {
                        account_id: contraCuenta.id,
                        description: `${contraDesc} Folio ${doc.folio || '-'}`,
                        debit: 0,
                        credit: toApply,
                        counterparty_rut: rut,
                        counterparty_name: name,
                     }
                  ]
               });
            }
         }
      } catch (accErr) {
         console.warn("⚠️ No se pudo auto-generar el asiento contable del movimiento bancario:", accErr.message);
      }

      const [after] = await sequelize.query(
         `
         SELECT
            bt.id AS bank_tx_id,
            bt.amount AS bank_amount,
            ${bankRemainingSql} AS bank_remaining,
            d.id AS doc_id,
            ${docReconcileAmount} AS doc_amount,
            (${docReconcileAmount} - IFNULL(SUM(btd2.amount_applied),0) - ${docCreditNotesSum}) AS doc_remaining
         FROM entity_bank_transactions bt
         JOIN entity_sii_documents d ON d.id = :docId AND d.entity_id = :entityId
         LEFT JOIN bank_transaction_documents btd2 ON btd2.entity_sii_document_id = d.id
         WHERE bt.id = :bankTxId AND bt.entity_id = :entityId
         GROUP BY bt.id, d.id
         `,
         { type: QueryTypes.SELECT, transaction: t, replacements: { bankTxId: bankTx.id, docId: doc.id, entityId } }
      );

      return {
         ok: true,
         applied: {
            id: link.id,
            bank_transaction_id: bankTx.id,
            document_id: doc.id,
            amount_applied: toApply,
         },
         bank: {
            id: bankTx.id,
            type: bankTx.type,
            amount: Number(agg.bank_amount ?? bankTx.amount),
            remaining_before: bankRemaining,
            remaining_after: Number(after.bank_remaining ?? 0),
            description: bankTx.description,
            issued_at: bankTx.issued_at,
         },
         document: {
            id: doc.id,
            doc_type_code: doc.doc_type_code,
            folio: doc.folio,
            issue_date: doc.issue_date,
            counterparty_rut: doc.counterparty_rut,
            total_amount: Number(agg.doc_amount ?? doc.total_amount),
            remaining_before: docRemaining,
            remaining_after: Number(after.doc_remaining ?? 0),
         },
      };
   }

   async reconcileBulk({ entityId, pairs = [], method = 'bulk' }) {
      if (!entityId) throw boom.badRequest("entityId is required");
      if (!Array.isArray(pairs) || pairs.length === 0) {
         throw boom.badRequest("pairs[] is required");
      }

      return await sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async (t) => {
         const results = [];

         for (const p of pairs) {
            const bank_transaction_id = Number(p.bank_transaction_id);
            const document_id = p.document_id ? Number(p.document_id) : null;
            const target_bank_transaction_id = p.target_bank_transaction_id ? Number(p.target_bank_transaction_id) : null;
            const amount = p.amount != null ? Number(p.amount) : null;

            if (!bank_transaction_id) throw boom.badRequest("bank_transaction_id is required");
            if (!document_id && !target_bank_transaction_id) throw boom.badRequest("document_id or target_bank_transaction_id is required");
            if (amount != null && !(amount > 0)) throw boom.badRequest("El monto debe ser un número positivo");

            if (target_bank_transaction_id) {
               const out = await this.#reconcileBankWithTx({
                  entityId: Number(entityId),
                  bank_transaction_id,
                  target_bank_transaction_id,
                  amount,
                  method,
                  t
               });
               results.push(out);
            } else {
               const out = await this.#reconcileWithTx({
                  entityId: Number(entityId),
                  bank_transaction_id,
                  document_id,
                  amount,
                  method,
                  t
               });
               results.push(out);
            }
         }

         return { ok: true, count: results.length, results };
      });
   }

   // === NUEVO: busca documento(s) candidato(s) para conciliar un movimiento (Sequelize, sin daysWindow) ===
   async autoFindDocument({ entityId, bank_transaction_id, rut = null, limit = 10 } = {}) {
      if (!entityId) throw boom.badRequest('entityId is required');
      if (!bank_transaction_id) throw boom.badRequest('bank_transaction_id is required');

      // 1) Traer el movimiento bancario
      const bankTx = await models.EntityBankTransaction.findOne({
         where: { id: bank_transaction_id, entity_id: entityId },
         attributes: ['id', 'entity_id', 'type', 'amount', 'issued_at', 'description'],
      });
      if (!bankTx) throw boom.notFound('Movimiento bancario no encontrado para la entidad');

      // 1) monto objetivo (positivo, porque total_amount es positivo)
      const bankAmt = Math.abs(Number(bankTx.amount || 0));
      const docReconcileAmount = BankService.#documentReconcileAmountSql("`EntitySiiDocument`");
      const docCreditNotesSum = BankService.#creditNotesSumSql("`EntitySiiDocument`");
      // ( remainingLiteral will be defined below and used in the query )

      // 2) diferencia de días contra la fecha del movimiento
      //   - issued_at viene como DATETIME; lo casteamos a DATE para DATEDIFF
      const txDate = bankTx.issued_at; // ej: "2025-08-29T00:00:00.000Z"
      const dateDiffLiteral = sequelize.literal(
         `ABS(DATEDIFF(DATE(\`EntitySiiDocument\`.\`issue_date\`), DATE('${txDate}')))`
      );

      // 4) Reglas por tipo de documento (opcional; coméntalo si no aplica en tu dominio)
      const docTypeFilter = (bankTx.type === 'expense')
         ? {
            [Op.or]: [
               { operation_type: 'EXPENSE' },
               {
                  [Op.and]: [
                     { operation_type: null },
                     { doc_type_code: 1002 },
                  ],
               },
               {
                  [Op.and]: [
                     { operation_type: null },
                     { doc_type_code: null },
                  ],
               },
               {
                  [Op.and]: [
                     { operation_type: null },
                     { doc_type_code: { [Op.in]: [33, 34] } },
                     {
                        [Op.or]: [
                           { received_date: { [Op.ne]: null } },
                           { purchase_type: { [Op.ne]: null } },
                        ],
                     },
                  ],
               },
            ],
         }
         : {
            [Op.or]: [
               { operation_type: 'INCOME' },
               {
                  [Op.and]: [
                     { operation_type: null },
                     { doc_type_code: { [Op.in]: [39, 41, 48, 1001] } },
                  ],
               },
               {
                  [Op.and]: [
                     { operation_type: null },
                     { doc_type_code: { [Op.in]: [33, 34] } },
                     { received_date: null },
                     { purchase_type: null },
                  ],
               },
            ],
         };

      // 5) Saldo pendiente > 0 (subselect como literal)
      const remainingSqlString = `((${docReconcileAmount}) - COALESCE((
       SELECT SUM(btd.amount_applied)
       FROM bank_transaction_documents btd
       WHERE btd.entity_sii_document_id = \`EntitySiiDocument\`.\`id\`
     ),0) - ${docCreditNotesSum})`;
      
      const remainingLiteral = sequelize.literal(remainingSqlString);

      // 6) WHERE base: entity, tipo (opcional), rut (opcional) y saldo pendiente
      const rutParts = BankService.#rutParts(rut);
      const rutFilter = rutParts ? {
         [Op.or]: [
            sequelize.where(
               sequelize.literal("REPLACE(REPLACE(UPPER(`EntitySiiDocument`.`counterparty_rut`),'.',''),'-','')"),
               { [Op.like]: `%${rutParts.full}%` }
            ),
            sequelize.where(
               sequelize.literal("REPLACE(REPLACE(UPPER(`EntitySiiDocument`.`counterparty_rut`),'.',''),'-','')"),
               { [Op.like]: `%${rutParts.body}%` }
            ),
         ],
      } : null;

      const andFilters = [
         docTypeFilter,
         {
            [Op.or]: [
               { doc_type_code: { [Op.notIn]: [56, 61] } },
               { doc_type_code: null }
            ]
         },
         sequelize.where(remainingLiteral, { [Op.gt]: 0 }),
      ];
      if (rutFilter) andFilters.push(rutFilter);

      const where = {
         entity_id: entityId,
         [Op.and]: andFilters,
      };

      // 7) Consulta: sin BETWEEN; ordenamos por cercanía de monto
      const docs = await models.EntitySiiDocument.findAll({
         where,
         attributes: [
            'id',
            'doc_type_code',
            'folio',
            'issue_date',
            'counterparty_rut',
            'counterparty_name',
            'total_amount',
            [remainingLiteral, 'doc_remaining'],
            [sequelize.literal(`ABS(${remainingSqlString} - ${bankAmt})`), 'abs_diff'],
            [dateDiffLiteral, 'date_diff'],
         ],
         order: [
            [sequelize.literal(`ABS(${remainingSqlString} - ${bankAmt})`), 'ASC'],
            [dateDiffLiteral, 'ASC'],
            ['issue_date', 'DESC'],
            ['id', 'DESC'],
         ],
         limit: Math.min(Math.max(Number(limit) || 10, 1), 50),
         subQuery: false,
      });

      const candidates = docs.map(d => ({
         id: d.id,
         doc_type_code: Number(d.doc_type_code),
         folio: d.folio,
         issue_date: d.issue_date,
         counterparty_rut: d.counterparty_rut,
         counterparty_name: d.counterparty_name,
         total_amount: Number(d.total_amount || 0),
         remaining_amount: Number(d.get('doc_remaining') || 0),
         abs_diff: Number(d.get('abs_diff') || 0),
      }));

      return {
         ok: true,
         bank: {
            id: bankTx.id,
            amount: Number(bankTx.amount || 0),
            issued_at: bankTx.issued_at,
            description: bankTx.description,
            target_amount: bankAmt,
         },
         best: candidates[0] || null,
         candidates,
      };
   }

   // ==========================================
   // INTEGRACION EMISSO CONNECT
   // ==========================================

   // Descubre cuentas en Emisso para una entidad y las vincula o crea en entity_bank_accounts
   async discoverAndLinkAccounts({ entityId, connectionId, system = 'bch_empresas' }) {
      if (!entityId) throw boom.badRequest('entityId es requerido');
      if (!connectionId) throw boom.badRequest('connectionId es requerido');
      const sysLower = String(system).toLowerCase().trim();
      if (['sii', 'previred', 'tgr', 'dt', 'direccion_trabajo'].some(s => sysLower === s || sysLower.startsWith(s + '_'))) {
         throw boom.badRequest('Esta conexión no corresponde a una institución bancaria');
      }

      // Validacion de aislamiento multi-tenant:
      // Si la conexion ya esta vinculada a OTRA entidad en Leins, rechazar inmediatamente
      const conflict = await models.EntityBankAccount.findOne({
         where: {
            emisso_connection_id: connectionId,
            entity_id: { [Op.ne]: entityId },
         },
      });
      if (conflict) {
         throw boom.conflict('Esta conexión bancaria ya está vinculada a otra empresa en el sistema.');
      }

      const emisso = new EmissoService();
      const accountsMap = new Map();

      if (sysLower === 'mercadopago') {
         let currency = 'CLP';
         let balance = 0;
         let detectedFromMovements = false;
         try {
            const now = new Date();
            const currentPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
            const mpRes = await emisso.getMovements('mercadopago', connectionId, currentPeriod);
            const rawCurrency = mpRes?.saldos?.disponibleAlCorte?.moneda
               || mpRes?.movimientos?.[0]?.monedaLiquidacion
               || mpRes?.movimientos?.[0]?.moneda;
            if (rawCurrency) {
               currency = String(rawCurrency).toUpperCase();
               detectedFromMovements = true;
            }
            if (mpRes?.saldos?.disponibleAlCorte?.importe != null) {
               const parsed = Number(mpRes.saldos.disponibleAlCorte.importe);
               if (Number.isFinite(parsed)) balance = parsed;
            }
         } catch (mpErr) {
            logWarn('EMISSO_MP_DISCOVER_WARN', { message: mpErr.message, connectionId });
         }
         if (!detectedFromMovements) {
            try {
               const mpPagos = await emisso.getMercadoPagoPayments(connectionId, { estado: 'approved', limite: 1 });
               const firstPago = mpPagos?.pagos?.[0] || mpPagos?.items?.[0] || (Array.isArray(mpPagos) ? mpPagos[0] : null);
               const pagoCurrency = firstPago?.moneda || firstPago?.currency || firstPago?.monto?.moneda || firstPago?.netoRecibido?.moneda;
               if (pagoCurrency) currency = String(pagoCurrency).toUpperCase();
            } catch (mpPayErr) {
               logWarn('EMISSO_MP_DISCOVER_PAYMENTS_WARN', { message: mpPayErr.message, connectionId });
            }
         }
         const accNum = String(connectionId).trim().slice(0, 64);
         accountsMap.set(accNum, {
            accountNumber: accNum,
            currency,
            balance,
         });
      } else {
         const rawBalances = await emisso.getBalances(system, connectionId);

         // Normaliza listado de cuentas segun el formato devuelto por Emisso
         const items = Array.isArray(rawBalances)
            ? rawBalances
            : (rawBalances?.cuentas || rawBalances?.saldos || rawBalances?.items || []);

         for (const item of items) {
            const accNum = String(item.numeroCuenta || item.accountNumber || item.cuenta || '').trim();
            if (!accNum) continue;
            if (!accountsMap.has(accNum)) {
               accountsMap.set(accNum, {
                  accountNumber: accNum,
                  currency: (item.currency || item.moneda || 'CLP').toUpperCase(),
                  balance: Number(item.saldoContable ?? item.saldoDisponible ?? item.saldo ?? 0),
               });
            }
         }
      }

      const bankNameDefault = system === 'bch_empresas' ? 'Banco de Chile'
         : system === 'santander_empresas' ? 'Banco Santander'
         : system === 'bci_pyme' || system === 'bci_360' ? 'Banco BCI'
         : system === 'banco_estado' ? 'BancoEstado'
         : system === 'banco_security' ? 'Banco Security'
         : system === 'bice_empresas' ? 'Banco BICE'
         : system === 'itau_empresas' ? 'Banco Itaú'
         : system === 'scotiabank_empresas' ? 'Scotiabank'
         : sysLower === 'mercadopago' ? 'Mercado Pago'
         : 'Banco Conectado';

      const linked = [];
      for (const [accNum, accData] of accountsMap.entries()) {
         const last4 = accNum.slice(-4);
         let existing = await models.EntityBankAccount.findOne({
            where: {
               entity_id: entityId,
               [Op.or]: [
                  { emisso_connection_id: connectionId },
                  { account_number: accNum },
                  { account_number: { [Op.like]: `%:${last4}` } },
                  { account_number: { [Op.like]: `%${accNum}%` } }
               ]
            },
         });

         if (existing) {
            const updates = {
               emisso_connection_id: connectionId,
               emisso_system: system,
               sync_status: 'idle',
               last_synced_at: new Date(),
            };
            // No alterar initial_balance ni initial_balance_date: son configurados por el usuario
            await existing.update(updates);
            linked.push({ id: existing.id, accountNumber: accNum, action: 'linked_existing' });
         } else {
            const created = await models.EntityBankAccount.create({
               entity_id: entityId,
               bank_name: bankNameDefault,
               account_number: accNum,
               currency: accData.currency || 'CLP',
               initial_balance: 0,
               initial_balance_date: null,
               emisso_connection_id: connectionId,
               emisso_system: system,
               sync_status: 'idle',
               last_synced_at: new Date(),
            });
            linked.push({ id: created.id, accountNumber: accNum, action: 'created_new' });
         }
      }

      return {
         ok: true,
         connectionId,
         system,
         accountsFound: accountsMap.size,
         accounts: linked,
      };
   }

   static #periodRangeToDates(periods = []) {
      const valid = periods
         .map((p) => /^(\d{4})-(\d{2})$/.exec(String(p || '').trim()))
         .filter(Boolean)
         .map((m) => ({ year: Number(m[1]), month: Number(m[2]), key: `${m[1]}-${m[2]}` }))
         .filter((p) => p.month >= 1 && p.month <= 12)
         .sort((a, b) => a.key.localeCompare(b.key));

      if (!valid.length) return { desde: null, hasta: null };

      const first = valid[0];
      const last = valid[valid.length - 1];
      const lastDay = new Date(Date.UTC(last.year, last.month, 0)).getUTCDate();

      return {
         desde: `${first.year}-${String(first.month).padStart(2, '0')}-01`,
         hasta: `${last.year}-${String(last.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
      };
   }

   static #extractEmissoNumericAmount(raw) {
      if (raw == null || raw === '') return null;
      if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
      if (typeof raw === 'object') {
         const nested = raw.importe ?? raw.monto ?? raw.valor ?? raw.amount ?? raw.value;
         return BankService.#extractEmissoNumericAmount(nested);
      }
      const trimmed = String(raw).trim();
      if (!trimmed) return null;
      const direct = Number(trimmed);
      if (Number.isFinite(direct)) return direct;
      return BankService.#parseAmount(trimmed);
   }

   static #extractEmissoRowId(row, isMercadoPago = false) {
      if (!row || typeof row !== 'object') return null;
      if (isMercadoPago) {
         if (row.operacionId != null && String(row.operacionId).trim()) {
            const base = String(row.operacionId).trim();
            const suffix = row.devolucionId != null && String(row.devolucionId).trim()
               ? `:${String(row.devolucionId).trim()}`
               : '';
            return `${base}${suffix}`.slice(0, 100);
         }
         const pagoId = row.pagoId ?? row.numeroPago ?? row.paymentId ?? row.id;
         return pagoId != null && String(pagoId).trim() ? String(pagoId).trim().slice(0, 100) : null;
      }
      if (row.id != null && String(row.id).trim()) return String(row.id).trim().slice(0, 100);
      if (row.operacionId != null && String(row.operacionId).trim()) {
         const base = String(row.operacionId).trim();
         const suffix = row.devolucionId != null && String(row.devolucionId).trim()
            ? `:${String(row.devolucionId).trim()}`
            : '';
         return `${base}${suffix}`.slice(0, 100);
      }
      return null;
   }

   // Sincroniza movimientos de Emisso para una cuenta bancaria especifica
   async syncFromEmisso({ entityId, bankAccountId, periods, fromPeriod, toPeriod, trackManualQuota = false, skipPortalSync = false } = {}) {
      if (!entityId || !bankAccountId) {
         throw boom.badRequest('entityId y bankAccountId son requeridos');
      }

      const account = await models.EntityBankAccount.findOne({
         where: { id: bankAccountId, entity_id: entityId },
      });

      if (!account) throw boom.notFound('Cuenta bancaria no encontrada');
      if (!account.emisso_connection_id) {
         throw boom.badRequest('Esta cuenta bancaria no tiene una conexion de Emisso asociada');
      }

      let manualQuota = null;
      if (trackManualQuota) {
         manualQuota = await this.consumeManualSyncQuota({
            entityId,
            bankAccountId: account.id,
         });
      }

      const connectionId = account.emisso_connection_id;
      const system = account.emisso_system || 'bch_empresas';
      const sysLower = String(system).toLowerCase().trim();
      const isMercadoPagoSystem = sysLower === 'mercadopago';
      const emisso = new EmissoService();

      await account.update({ sync_status: 'syncing' });

      try {
         // 1. Sincroniza en el portal bancario (omitido cuando proviene del webhook para evitar re-encolar logins)
         if (!skipPortalSync) {
            try {
               await emisso.syncBankConnection(
                  system,
                  connectionId,
                  isMercadoPagoSystem ? undefined : ['saldos', 'movimientos']
               );
            } catch (syncErr) {
               logWarn('EMISSO_PORTAL_SYNC_WARN', { message: syncErr.message, connectionId, system });
               // Continuamos consultando la cache existente si la sincronizacion en vivo falla o ya esta encolada
            }
         }

         // 2. Determina los periodos a consultar
         let targetPeriods = [];
         if (Array.isArray(periods) && periods.length) {
            targetPeriods = periods.filter(Boolean);
         } else if (fromPeriod || toPeriod) {
            const parse = (p) => {
               const parts = String(p).split('-').map(Number);
               return { year: parts[0], month: parts[1] || 1 };
            };
            const from = fromPeriod ? parse(fromPeriod) : parse(toPeriod);
            const to = toPeriod ? parse(toPeriod) : parse(fromPeriod);

            let currY = from.year;
            let currM = from.month;
            while (currY < to.year || (currY === to.year && currM <= to.month)) {
               targetPeriods.push(`${currY}-${String(currM).padStart(2, '0')}`);
               currM++;
               if (currM > 12) {
                  currM = 1;
                  currY++;
               }
               if (targetPeriods.length >= 24) break; // limite de seguridad de 24 meses
            }
         }

         // Si no se especificaron periodos, usa la ventana movil estandar (mes actual y anterior)
         if (!targetPeriods.length) {
            const now = new Date();
            const currentPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
            const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            const prevPeriod = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
            targetPeriods = [prevPeriod, currentPeriod];
         }

         // 3. Obtiene movimientos para cada periodo seleccionado
         const periodResults = await Promise.all(
            targetPeriods.map((p) =>
               emisso.getAllMovements(system, connectionId, p).catch((movErr) => {
                  logWarn('EMISSO_GET_MOVEMENTS_WARN', {
                     entityId,
                     bankAccountId,
                     connectionId,
                     system,
                     period: p,
                     message: movErr.message,
                  });
                  return [];
               })
            )
         );
         const movementRows = periodResults.flat();

         // Para Mercado Pago, tambien consultamos pagos aprobados (mercadopago.pagos.consultar),
         // ya que la pestaña "Movimientos" depende de reportes diferidos de "Dinero en cuenta"
         // y puede no tener los pagos recientes o aun no haber generado reportes.
         let paymentRows = [];
         if (isMercadoPagoSystem) {
            const { desde, hasta } = BankService.#periodRangeToDates(targetPeriods);
            paymentRows = await emisso
               .getAllMercadoPagoPayments(connectionId, { desde, hasta, estado: 'approved' })
               .catch((payErr) => {
                  logWarn('EMISSO_MP_GET_PAYMENTS_WARN', {
                     entityId,
                     bankAccountId,
                     connectionId,
                     desde,
                     hasta,
                     message: payErr.message,
                  });
                  return [];
               });
         }

         // Priorizamos movimientos de cartola primero y luego completamos con pagos que aun no esten en movimientos
         const allRows = [...movementRows, ...paymentRows];

         // Filtra por numero de cuenta si viene informado
         const targetAcc = String(account.account_number).trim();
         const filteredRows = allRows.filter(m => {
            const rawAcc = String(m.numeroCuenta || m.accountNumber || m.cuenta || '').trim();
            if (!rawAcc) return true; // si no discrimina cuenta, procesa
            return rawAcc.endsWith(targetAcc) || targetAcc.endsWith(rawAcc);
         });

         // Deduplicar filas por id unico de Emisso antes de persistir
         const seenRawIds = new Set();
         const dedupedRows = [];
         for (const row of (filteredRows.length ? filteredRows : allRows)) {
            const rowIsMp = isMercadoPagoSystem || row?._emissoSource === 'mercadopago_pagos' || Boolean(row?.pagoId);
            const rowId = BankService.#extractEmissoRowId(row, rowIsMp);
            if (rowId) {
               if (seenRawIds.has(rowId)) continue;
               seenRawIds.add(rowId);
            }
            dedupedRows.push(row);
         }

         // 4. Persiste con algoritmo de fusion inteligente
         const stats = await this.persistEmissoMovements(dedupedRows, {
            entityId,
            entityBankAccountId: account.id,
            system,
         });

         const updates = {
            sync_status: 'idle',
            last_synced_at: new Date(),
         };

         // No alterar initial_balance ni initial_balance_date al sincronizar movimientos
         await account.update(updates);

         logInfo('EMISSO_SYNC_COMPLETED', {
            entityId,
            bankAccountId,
            connectionId,
            system,
            stats,
            totalRows: allRows.length,
            movementRows: movementRows.length,
            paymentRows: paymentRows.length,
         });

         return {
            ok: true,
            account_id: account.id,
            connectionId,
            ...stats,
            totalRows: allRows.length,
            ...(manualQuota ? { emisso_sync_quota: manualQuota } : {}),
         };
      } catch (err) {
         await account.update({ sync_status: 'error' }).catch(() => {});
         logError('EMISSO_SYNC_FAILED', { entityId, bankAccountId, error: err.message });
         throw err;
      }
   }

   // Persistencia y fusion inteligente de movimientos Emisso
   static normalizeEmissoMovementFields(m, system = '') {
      const sys = String(system || '').toLowerCase();
      const isMercadoPagoPago = m?._emissoSource === 'mercadopago_pagos'
         || (Boolean(m?.pagoId || m?.numeroPago) && !m?.tipoMercadoPago);
      const isMercadoPago = sys === 'mercadopago'
         || isMercadoPagoPago
         || Boolean(m.operacionId && m.tipoMercadoPago);
      const isSantander = !isMercadoPago && (sys.includes('santander') || Boolean(m.observacion && m.descripcionAmpliada) || m.counterpartySource === 'observacion');
      const isBch = !isMercadoPago && (sys.includes('bch') || sys.includes('chile') || Boolean(m.codigoProducto || m.detalleGlosa));

      let description = null;
      let branch = null;

      if (isMercadoPago) {
         const mpTypeLabels = {
            operacion_aprobada: 'Operación aprobada Mercado Pago',
            devolucion: 'Devolución Mercado Pago',
            contracargo: 'Contracargo Mercado Pago',
            reclamo: 'Reclamo Mercado Pago',
            retiro_bancario: 'Retiro a cuenta bancaria',
            retiro_bancario_cancelado: 'Retiro bancario cancelado',
            retiro_efectivo: 'Retiro en efectivo',
            cashback: 'Cashback Mercado Pago',
            envio_aprobado: 'Envío aprobado Mercado Pago',
            devolucion_envio: 'Devolución de envío',
            contracargo_envio: 'Contracargo de envío',
            reclamo_envio: 'Reclamo de envío',
         };
         const rawDesc = String(m.descripcion || m.description || '').trim();
         const tipoKey = String(m.tipo || '').toLowerCase().trim();
         const medio = String(m.medioPago || m.tipoMedioPago || m.medio || m.metodoPago || '').trim();
         if (isMercadoPagoPago) {
            description = rawDesc || (medio ? `Pago Mercado Pago (${medio})` : 'Pago recibido Mercado Pago');
         } else {
            description = rawDesc || mpTypeLabels[tipoKey] || String(m.tipoMercadoPago || m.tipo || '').trim() || null;
         }
         branch = medio || 'Mercado Pago';
      } else if (isSantander) {
         // En Banco Santander Empresas:
         // - m.observacion: "0780500158 Transf de MULTISERVICIOS V Y" (glosa con RUT y contraparte)
         // - m.descripcionAmpliada: "Traspaso OfficeBanking a Tercero" (tipo de operacion)
         // - m.descripcion: "AGUSTINAS" (sucursal bancaria)
         const obs = String(m.observacion || '').trim();
         const descAmp = String(m.descripcionAmpliada || '').trim();
         const rawDesc = String(m.descripcion || m.glosa || m.description || '').trim();

         if (obs) {
            description = obs;
            branch = m.sucursal || m.branch || m.canal || (rawDesc || null);
         } else if (descAmp) {
            description = descAmp;
            branch = m.sucursal || m.branch || m.canal || (rawDesc || null);
         } else {
            description = rawDesc || null;
            branch = m.sucursal || m.branch || m.canal || null;
         }
      } else if (isBch) {
         // En Banco de Chile:
         // - m.descripcion: "Traspaso De: Albert Leins Chacon Capote" (glosa)
         // - m.canal: "Internet" o "Cerrillos" (sucursal / canal)
         // - m.detalleGlosa: detalle extendido
         description = String(m.descripcion || m.glosa || m.description || m.detail || '').trim() || null;
         branch = m.sucursal || m.branch || m.canal || null;
      } else {
         // Otros bancos (BCI, BancoEstado, Scotiabank, Itau, BICE, etc.):
         const obs = String(m.observacion || m.observation || '').trim();
         const descAmp = String(m.descripcionAmpliada || '').trim();
         const rawDesc = String(m.glosa || m.descripcion || m.description || m.detail || '').trim();

         if (obs && obs !== rawDesc) {
            description = obs;
            branch = m.sucursal || m.branch || m.canal || (rawDesc || null);
         } else if (rawDesc) {
            description = rawDesc;
            branch = m.sucursal || m.branch || m.canal || null;
         } else if (descAmp) {
            description = descAmp;
            branch = m.sucursal || m.branch || m.canal || null;
         }
      }

      if (description && description.length > 500) {
         description = description.slice(0, 500);
      }
      if (branch && branch.length > 120) {
         branch = branch.slice(0, 120);
      }

      return { description, branch };
   }

   // Persistencia y fusion inteligente de movimientos Emisso
   async persistEmissoMovements(movements, { entityId, entityBankAccountId, system = null }) {
      if (!movements || !movements.length) return { saved: 0, updated: 0, skipped: 0 };

      let saved = 0;
      let updated = 0;
      let skipped = 0;

      await sequelize.transaction(async (t) => {
         const matchedIds = new Set();

         for (const m of movements) {
            const isMercadoPagoPago = m?._emissoSource === 'mercadopago_pagos'
               || (Boolean(m?.pagoId || m?.numeroPago) && !m?.tipoMercadoPago);
            const isMercadoPago = String(system || '').toLowerCase() === 'mercadopago'
               || isMercadoPagoPago
               || Boolean(m.operacionId && m.tipoMercadoPago);

            if (isMercadoPago && m.conflicto === true) {
               skipped++;
               continue;
            }

            // En pagos de Mercado Pago solo persistimos pagos efectivamente aprobados
            if (isMercadoPagoPago) {
               const pagoStatus = String(m.estado || m.status || '').toLowerCase().trim();
               if (pagoStatus && !['approved', 'aprobado', 'accredited', 'acreditado', 'definitivo'].includes(pagoStatus)) {
                  skipped++;
                  continue;
               }
            }

            // Eje debit/credit de Emisso: 'debit' entra plata (abono/income), 'credit' sale plata (cargo/expense)
            let txType = 'income';
            let amountAbs = 0;
            const typeLower = String(m.type || m.tipo || '').toLowerCase().trim();

            if (isMercadoPagoPago) {
               const rawMpPagoAmount =
                  m.netoRecibido ??
                  m.montoNeto ??
                  m.montoNetoRecibido ??
                  m.monto ??
                  m.montoBruto ??
                  m.amount;
               const numericAmount = BankService.#extractEmissoNumericAmount(rawMpPagoAmount) ?? 0;
               if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
                  skipped++;
                  continue;
               }
               txType = 'income';
               amountAbs = Math.abs(numericAmount);
            } else if (isMercadoPago) {
               const rawMpAmount = m.montoNeto != null ? m.montoNeto : (m.montoBruto != null ? m.montoBruto : m.monto);
               const numericAmount = BankService.#extractEmissoNumericAmount(rawMpAmount) ?? 0;
               const rawAmountStr = typeof rawMpAmount === 'object'
                  ? String(rawMpAmount?.importe ?? rawMpAmount?.monto ?? '').trim()
                  : String(rawMpAmount ?? '').trim();
               if (numericAmount < 0 || rawAmountStr.startsWith('-')) {
                  txType = 'expense';
               } else if (numericAmount > 0) {
                  txType = 'income';
               } else {
                  const expenseMpTypes = [
                     'devolucion', 'contracargo', 'reclamo',
                     'retiro_bancario', 'retiro_efectivo',
                     'devolucion_envio', 'contracargo_envio', 'reclamo_envio',
                  ];
                  txType = expenseMpTypes.includes(typeLower) ? 'expense' : 'income';
               }
               amountAbs = Math.abs(numericAmount);
               if (!Number.isFinite(amountAbs) || amountAbs <= 0) {
                  skipped++;
                  continue;
               }
            } else {
               const idLower = String(m.id || '').toLowerCase();
               const displayStr = String(m.display || '');

               if (
                  typeLower === 'credit' ||
                  typeLower === 'cargo' ||
                  typeLower === 'expense' ||
                  typeLower === 'egreso' ||
                  displayStr.startsWith('-') ||
                  (m.monto != null && Number(m.monto) < 0) ||
                  idLower.includes(':cargo:')
               ) {
                  txType = 'expense';
               } else if (
                  typeLower === 'debit' ||
                  typeLower === 'abono' ||
                  typeLower === 'income' ||
                  typeLower === 'ingreso' ||
                  idLower.includes(':abono:')
               ) {
                  txType = 'income';
               }

               amountAbs = Math.abs(Number(m.monto ?? m.amount ?? 0));
            }

            // Priorizar Fecha Contable oficial del banco (alineada con la cartola contable mensual y exportaciones de Excel)
            let dateOnly = null;
            if (m.fechaContable) {
               dateOnly = String(m.fechaContable).slice(0, 10);
            }
            if (!dateOnly && (m.fechaMovimiento || m.fechaOperacion || m.fechaAprobacion || m.fechaCreacion || m.fechaLiberacion)) {
               const rawDate = String(m.fechaMovimiento || m.fechaOperacion || m.fechaAprobacion || m.fechaCreacion || m.fechaLiberacion).trim();
               if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
                  dateOnly = rawDate;
               } else {
                  try {
                     const d = new Date(rawDate);
                     if (!isNaN(d.getTime())) {
                        dateOnly = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
                     }
                  } catch {
                     dateOnly = rawDate.slice(0, 10);
                  }
               }
            }
            if (!dateOnly && (m.fecha || m.movementDate || m.date)) {
               const rawFallbackDate = m.fecha || m.movementDate || m.date;
               if (String(rawFallbackDate).includes('T')) {
                  try {
                     const d = new Date(rawFallbackDate);
                     if (!isNaN(d.getTime())) {
                        dateOnly = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
                     }
                  } catch {
                     dateOnly = String(rawFallbackDate).slice(0, 10);
                  }
               } else {
                  dateOnly = String(rawFallbackDate).slice(0, 10);
               }
            }
            if (!dateOnly) {
               dateOnly = new Date().toISOString().slice(0, 10);
            }

            const issuedAt = new Date(`${dateOnly}T00:00:00.000Z`);
            const externalId = BankService.#extractEmissoRowId(m, isMercadoPago);
            const rawStatus = String(m.estado || m.status || '').toLowerCase().trim();
            const status = isMercadoPagoPago
               ? 'definitivo'
               : (rawStatus ? String(m.estado || m.status).trim().slice(0, 30) : 'definitivo');
            const { description, branch } = BankService.normalizeEmissoMovementFields(m, system);
            const rawBalance = m.saldoContable ?? m.saldo ?? m.balance;
            const balance = rawBalance != null ? BankService.#extractEmissoNumericAmount(rawBalance) : null;
            const rawDocRef = m.pagoId ? String(m.pagoId)
               : m.numeroPago ? String(m.numeroPago)
               : m.idTransaccion ? String(m.idTransaccion)
               : m.documento ? String(m.documento)
               : m.numeroTransaccion ? String(m.numeroTransaccion)
               : m.documentRef ? String(m.documentRef)
               : m.referenciaExterna ? String(m.referenciaExterna)
               : m.ordenId ? String(m.ordenId)
               : m.operacionId ? String(m.operacionId)
               : (isMercadoPagoPago && m.id ? String(m.id) : null);
            const documentRef = rawDocRef ? rawDocRef.trim().slice(0, 100) : null;
            // branch ya normalizado por #normalizeEmissoMovementFields

            const excludeClause = matchedIds.size ? { id: { [Op.notIn]: Array.from(matchedIds) } } : {};

            // 1. Coincidencia directa por external_id bancario (y en Mercado Pago tambien por document_ref/pagoId para evitar duplicados entre Pagos y Movimientos)
            let existing = null;
            if (externalId) {
               existing = await models.EntityBankTransaction.findOne({
                  where: {
                     entity_id: entityId,
                     entity_bank_account_id: entityBankAccountId,
                     external_id: externalId,
                     ...excludeClause,
                  },
                  transaction: t,
               });
            }
            if (!existing && isMercadoPago && documentRef) {
               existing = await models.EntityBankTransaction.findOne({
                  where: {
                     entity_id: entityId,
                     entity_bank_account_id: entityBankAccountId,
                     type: txType,
                     [Op.or]: [
                        { document_ref: documentRef },
                        { external_id: documentRef },
                     ],
                     ...excludeClause,
                  },
                  transaction: t,
               });
            }

            // Recolectar fechas candidatas que reporta el banco (operación y contable)
            const candidateDateStrings = new Set();
            if (dateOnly) candidateDateStrings.add(dateOnly);
            if (m.fechaContable) candidateDateStrings.add(String(m.fechaContable).slice(0, 10));
            if (m.fechaMovimiento) candidateDateStrings.add(String(m.fechaMovimiento).slice(0, 10));
            if (m.fechaOperacion) candidateDateStrings.add(String(m.fechaOperacion).slice(0, 10));
            if (m.fechaAprobacion) candidateDateStrings.add(String(m.fechaAprobacion).slice(0, 10));
            if (m.fechaCreacion) candidateDateStrings.add(String(m.fechaCreacion).slice(0, 10));
            if (m.fecha || m.movementDate || m.date) candidateDateStrings.add(String(m.fecha || m.movementDate || m.date).slice(0, 10));
            const candidateDates = Array.from(candidateDateStrings).filter(Boolean).map(s => new Date(`${s}T00:00:00.000Z`));

            const candidateDescriptions = Array.from(new Set([
               description,
               m.descripcion,
               m.glosa,
               m.description,
               m.observacion,
               m.descripcionAmpliada
            ].filter(Boolean)));

            // 2. Coincidencia por huella identica (mismo dia -operativo o contable-, tipo, monto y descripcion)
            if (!existing) {
               existing = await models.EntityBankTransaction.findOne({
                  where: {
                     entity_id: entityId,
                     entity_bank_account_id: entityBankAccountId,
                     issued_at: candidateDates.length > 1 ? { [Op.in]: candidateDates } : issuedAt,
                     type: txType,
                     amount: amountAbs,
                     description: candidateDescriptions.length > 1
                        ? { [Op.in]: candidateDescriptions }
                        : (description || { [Op.or]: [null, ''] }),
                     ...excludeClause,
                  },
                  transaction: t,
               });
            }

            // 3. FUSION INTELIGENTE con movimientos manuales o provisorios existentes:
            // Desfase de hasta 3 dias (cubre fines de semana como sabado 31/10 a lunes 02/11 y feriados bancarios)
            if (!existing) {
               const minDate = new Date(issuedAt.getTime() - 3 * 24 * 60 * 60 * 1000);
               const maxDate = new Date(issuedAt.getTime() + 3 * 24 * 60 * 60 * 1000);

               // 3a. Coincidencia con movimiento manual previo (solo si es desfase genuino de fin de semana ej: sabado a lunes)
               if (description) {
                  const candidates = await models.EntityBankTransaction.findAll({
                     where: {
                        entity_id: entityId,
                        entity_bank_account_id: entityBankAccountId,
                        type: txType,
                        amount: amountAbs,
                        description: candidateDescriptions.length > 1 ? { [Op.in]: candidateDescriptions } : description,
                        issued_at: { [Op.between]: [minDate, maxDate] },
                        external_id: { [Op.or]: [null, ''] },
                        ...excludeClause,
                     },
                     order: [['id', 'ASC']],
                     transaction: t,
                  });
                  for (const cand of candidates) {
                     if (BankService.#isWeekendShift(cand.issued_at, issuedAt)) {
                        existing = cand;
                        break;
                     }
                  }
               }

               // 3b. Coincidencia con provisorio en la ventana de fechas
               if (!existing && status === 'definitivo') {
                  existing = await models.EntityBankTransaction.findOne({
                     where: {
                        entity_id: entityId,
                        entity_bank_account_id: entityBankAccountId,
                        type: txType,
                        amount: amountAbs,
                        status: 'provisorio',
                        issued_at: { [Op.between]: [minDate, maxDate] },
                        ...excludeClause,
                     },
                     order: [['id', 'ASC']],
                     transaction: t,
                  });
               }
            }

            if (existing) {
               matchedIds.add(existing.id);

               const updates = {};
               if (externalId && !existing.external_id) updates.external_id = externalId;
               if (status && existing.status !== status) updates.status = status;
               if (balance != null && existing.balance !== balance) updates.balance = balance;
               if (documentRef && !existing.document_ref) updates.document_ref = documentRef;
               if (branch && existing.branch !== branch) updates.branch = branch;
               if (txType && existing.type !== txType) updates.type = txType;
               if (amountAbs && Number(existing.amount) !== amountAbs) updates.amount = amountAbs;
               const shouldUpdateDescription = description && (
                  !existing.description ||
                  existing.status === 'provisorio' ||
                  (existing.description === m.descripcion && description !== m.descripcion) ||
                  (externalId && existing.external_id === externalId && existing.description !== description)
               );
               if (shouldUpdateDescription) {
                  updates.description = description;
               }

               // Reparar issued_at si difiere de la fecha real del movimiento en Emisso
               const existingDateOnly = existing.issued_at
                  ? String(existing.issued_at.toISOString ? existing.issued_at.toISOString() : existing.issued_at).slice(0, 10)
                  : '';
               if (dateOnly && existingDateOnly !== dateOnly) {
                  updates.issued_at = issuedAt;
               }

               if (Object.keys(updates).length) {
                  await existing.update(updates, { transaction: t });
                  updated++;
               } else {
                  skipped++;
               }
            } else {
               const created = await models.EntityBankTransaction.create({
                  entity_id: entityId,
                  entity_bank_account_id: entityBankAccountId,
                  type: txType,
                  amount: amountAbs,
                  description,
                  issued_at: issuedAt,
                  balance,
                  document_ref: documentRef,
                  branch,
                  external_id: externalId,
                  status,
                  sii_document_id: null,
               }, { transaction: t });
               matchedIds.add(created.id);
               saved++;
            }
         }
      });

      return { saved, updated, skipped };
   }

}

module.exports = BankService;
