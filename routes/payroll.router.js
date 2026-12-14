"use strict";

const express = require("express");
const router = express.Router();
const validatorHandler = require("../middlewares/validator.handler");
const { requireEntityAccess } = require("../middlewares/entity-access.handler");
const {
   employeeBodySchema,
   updateEmployeeSchema,
   bulkEmployeesSchema,
   createSlipSchema,
   idParamSchema,
} = require("../schemas/payroll.schema");
const controller = require("../controllers/payroll.controller");

const ensureEntityAccess = requireEntityAccess();

router.get("/concepts", ensureEntityAccess, controller.getConcepts);

router.get("/employees", ensureEntityAccess, controller.listEmployees);
router.post("/employees", ensureEntityAccess, validatorHandler(employeeBodySchema, "body"), controller.createEmployee);
router.post("/employees/bulk", ensureEntityAccess, validatorHandler(bulkEmployeesSchema, "body"), controller.bulkUpsertEmployees);
router.patch("/employees/:id", ensureEntityAccess, validatorHandler(idParamSchema, "params"), validatorHandler(updateEmployeeSchema, "body"), controller.updateEmployee);
router.delete("/employees/:id", ensureEntityAccess, validatorHandler(idParamSchema, "params"), controller.deleteEmployee);
router.get("/employees/:id/ledger", ensureEntityAccess, validatorHandler(idParamSchema, "params"), controller.getEmployeeLedger);

router.get("/slips", ensureEntityAccess, controller.listSlips);
router.get("/slips/:id", ensureEntityAccess, validatorHandler(idParamSchema, "params"), controller.getSlipById);
router.post("/slips", ensureEntityAccess, validatorHandler(createSlipSchema, "body"), controller.createSlip);
router.delete("/slips/:id", ensureEntityAccess, validatorHandler(idParamSchema, "params"), controller.deleteSlip);

module.exports = router;
