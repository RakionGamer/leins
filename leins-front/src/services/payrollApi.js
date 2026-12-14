import { fetchWithAuth } from '../utils/fetchWithAuth';

const parseJsonSafe = async (response) => response.json().catch(() => ({}));

const ensureOk = async (response, fallbackMessage) => {
   if (response.ok) return parseJsonSafe(response);
   const data = await parseJsonSafe(response);
   throw new Error(data.message || data.error || fallbackMessage);
};

export async function getPayrollConcepts(entityId) {
   const res = await fetchWithAuth(`/payroll/concepts?entityId=${entityId}`);
   return ensureOk(res, 'Error al cargar conceptos de remuneración');
}

export async function listPayrollEmployees(entityId, { q, activeOnly } = {}) {
   const qs = new URLSearchParams({ entityId: String(entityId) });
   if (q) qs.set('q', q);
   if (activeOnly !== undefined) qs.set('activeOnly', String(activeOnly));
   const res = await fetchWithAuth(`/payroll/employees?${qs.toString()}`);
   return ensureOk(res, 'Error al cargar trabajadores');
}

export async function createPayrollEmployee(entityId, payload) {
   const res = await fetchWithAuth(`/payroll/employees?entityId=${entityId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
   });
   return ensureOk(res, 'Error al crear trabajador');
}

export async function bulkUpsertPayrollEmployees(entityId, employees) {
   const res = await fetchWithAuth(`/payroll/employees/bulk?entityId=${entityId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employees }),
   });
   return ensureOk(res, 'Error en la carga masiva de colaboradores');
}

export async function updatePayrollEmployee(entityId, id, payload) {
   const res = await fetchWithAuth(`/payroll/employees/${id}?entityId=${entityId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
   });
   return ensureOk(res, 'Error al actualizar trabajador');
}

export async function deletePayrollEmployee(entityId, id) {
   const res = await fetchWithAuth(`/payroll/employees/${id}?entityId=${entityId}`, {
      method: 'DELETE',
   });
   return ensureOk(res, 'Error al eliminar trabajador');
}

export async function getEmployeeLedger(entityId, id) {
   const res = await fetchWithAuth(`/payroll/employees/${id}/ledger?entityId=${entityId}`);
   return ensureOk(res, 'Error al cargar ficha del trabajador');
}

export async function listPayrollSlips(entityId, params = {}) {
   const qs = new URLSearchParams({ entityId: String(entityId) });
   Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
   });
   const res = await fetchWithAuth(`/payroll/slips?${qs.toString()}`);
   return ensureOk(res, 'Error al cargar liquidaciones');
}

export async function getPayrollSlipById(entityId, id) {
   const res = await fetchWithAuth(`/payroll/slips/${id}?entityId=${entityId}`);
   return ensureOk(res, 'Error al cargar detalle de liquidación');
}

export async function createPayrollSlip(entityId, payload) {
   const res = await fetchWithAuth(`/payroll/slips?entityId=${entityId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
   });
   return ensureOk(res, 'Error al guardar liquidación');
}

export async function deletePayrollSlip(entityId, id) {
   const res = await fetchWithAuth(`/payroll/slips/${id}?entityId=${entityId}`, {
      method: 'DELETE',
   });
   return ensureOk(res, 'Error al eliminar liquidación');
}
