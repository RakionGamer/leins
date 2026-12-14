"use strict";

const PayrollService = require("../services/payroll.service");
const service = new PayrollService();

const getConcepts = async (req, res, next) => {
   try {
      const data = service.getConceptsCatalog();
      res.json({ ok: true, items: data });
   } catch (err) {
      next(err);
   }
};

const listEmployees = async (req, res, next) => {
   try {
      const entityId = Number(req.query.entityId || req.entityId);
      const { q, activeOnly } = req.query;
      const items = await service.listEmployees(entityId, { q, activeOnly });
      res.json({ ok: true, items });
   } catch (err) {
      next(err);
   }
};

const createEmployee = async (req, res, next) => {
   try {
      const entityId = Number(req.query.entityId || req.body.entityId || req.entityId);
      const created = await service.createEmployee(entityId, req.body);
      res.status(201).json({ ok: true, item: created });
   } catch (err) {
      next(err);
   }
};

const bulkUpsertEmployees = async (req, res, next) => {
   try {
      const entityId = Number(req.query.entityId || req.body.entityId || req.entityId);
      const result = await service.bulkUpsertEmployees(entityId, req.body.employees);
      res.json({ ok: true, ...result });
   } catch (err) {
      next(err);
   }
};

const updateEmployee = async (req, res, next) => {
   try {
      const entityId = Number(req.query.entityId || req.body.entityId || req.entityId);
      const updated = await service.updateEmployee(entityId, Number(req.params.id), req.body);
      res.json({ ok: true, item: updated });
   } catch (err) {
      next(err);
   }
};

const deleteEmployee = async (req, res, next) => {
   try {
      const entityId = Number(req.query.entityId || req.entityId);
      const result = await service.deleteEmployee(entityId, Number(req.params.id));
      res.json(result);
   } catch (err) {
      next(err);
   }
};

const getEmployeeLedger = async (req, res, next) => {
   try {
      const entityId = Number(req.query.entityId || req.entityId);
      const data = await service.getEmployeeLedger(entityId, Number(req.params.id));
      res.json({ ok: true, ...data });
   } catch (err) {
      next(err);
   }
};

const listSlips = async (req, res, next) => {
   try {
      const entityId = Number(req.query.entityId || req.entityId);
      const data = await service.listSlips(entityId, req.query);
      res.json({ ok: true, ...data });
   } catch (err) {
      next(err);
   }
};

const getSlipById = async (req, res, next) => {
   try {
      const entityId = Number(req.query.entityId || req.entityId);
      const item = await service.getSlipById(entityId, Number(req.params.id));
      res.json({ ok: true, item });
   } catch (err) {
      next(err);
   }
};

const createSlip = async (req, res, next) => {
   try {
      const entityId = Number(req.query.entityId || req.body.entityId || req.entityId);
      const item = await service.createSlip(entityId, req.body);
      res.status(201).json({ ok: true, item });
   } catch (err) {
      next(err);
   }
};

const deleteSlip = async (req, res, next) => {
   try {
      const entityId = Number(req.query.entityId || req.entityId);
      const result = await service.deleteSlip(entityId, Number(req.params.id));
      res.json(result);
   } catch (err) {
      next(err);
   }
};

module.exports = {
   getConcepts,
   listEmployees,
   createEmployee,
   bulkUpsertEmployees,
   updateEmployee,
   deleteEmployee,
   getEmployeeLedger,
   listSlips,
   getSlipById,
   createSlip,
   deleteSlip,
};
