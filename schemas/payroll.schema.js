"use strict";

const Joi = require("joi");

const employeeBodySchema = Joi.object({
   entityId: Joi.number().integer().positive().optional(),
   entity_id: Joi.number().integer().positive().optional(),
   rut: Joi.string().trim().min(3).max(20).required(),
   name: Joi.string().trim().min(2).max(255).required(),
   email: Joi.string().trim().email().allow("", null),
   phone: Joi.string().trim().max(50).allow("", null),
   address: Joi.string().trim().max(255).allow("", null),
   is_active: Joi.boolean().default(true),
   notes: Joi.string().trim().max(500).allow("", null),
});

const updateEmployeeSchema = Joi.object({
   entityId: Joi.number().integer().positive().optional(),
   entity_id: Joi.number().integer().positive().optional(),
   rut: Joi.string().trim().min(3).max(20),
   name: Joi.string().trim().min(2).max(255),
   email: Joi.string().trim().email().allow("", null),
   phone: Joi.string().trim().max(50).allow("", null),
   address: Joi.string().trim().max(255).allow("", null),
   is_active: Joi.boolean(),
   notes: Joi.string().trim().max(500).allow("", null),
});

const slipItemSchema = Joi.object({
   concept_code: Joi.string().trim().max(50).allow("", null),
   label: Joi.string().trim().max(150).allow("", null),
   category: Joi.string()
      .valid("HABER_IMPONIBLE", "HABER_NO_IMPONIBLE", "DESCUENTO_LEGAL", "IMPUESTO_UNICO", "OTRO_DESCUENTO", "APORTE_PATRONAL")
      .optional(),
   bucket: Joi.string().valid("GASTO", "PREVISIONAL", "IMPUESTO_UNICO", "ANTICIPO", "OTRO_DESCUENTO").optional(),
   amount: Joi.number().min(0).required(),
   account_id: Joi.number().integer().positive().allow(null),
   cost_center: Joi.string().trim().max(100).allow("", null),
});

const createSlipSchema = Joi.object({
   entityId: Joi.number().integer().positive().optional(),
   entity_id: Joi.number().integer().positive().optional(),
   employee_contact_id: Joi.number().integer().positive().required(),
   period_year: Joi.number().integer().min(2000).max(2100).required(),
   period_month: Joi.number().integer().min(1).max(12).required(),
   issue_date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow("", null),
   cost_center: Joi.string().trim().max(100).allow("", null),
   expense_account_id: Joi.number().integer().positive().allow(null),
   // Modo directo estilo Chipax
   liquido_a_recibir: Joi.number().min(0).optional(),
   afp: Joi.number().min(0).optional(),
   salud: Joi.number().min(0).optional(),
   cesantia_trabajador: Joi.number().min(0).optional(),
   impuesto_unico: Joi.number().min(0).optional(),
   cesantia_empleador: Joi.number().min(0).optional(),
   sis: Joi.number().min(0).optional(),
   mutual: Joi.number().min(0).optional(),
   // Modo detallado opcional
   items: Joi.array().items(slipItemSchema).min(1).optional(),
}).or("liquido_a_recibir", "items");

const bulkEmployeesSchema = Joi.object({
   entityId: Joi.number().integer().positive().optional(),
   entity_id: Joi.number().integer().positive().optional(),
   employees: Joi.array().items(employeeBodySchema).min(1).max(500).required(),
});

const idParamSchema = Joi.object({
   id: Joi.number().integer().positive().required(),
});

module.exports = {
   employeeBodySchema,
   updateEmployeeSchema,
   bulkEmployeesSchema,
   createSlipSchema,
   idParamSchema,
};
