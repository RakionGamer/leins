import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SiiSyncButton from './SiiSyncButton';

const mockStartSiiSync = vi.fn();
const mockListSiiSyncJobs = vi.fn();
const mockToast = vi.fn();

vi.mock('../context/EntityContext', () => ({
   useEntity: () => ({ entityId: 20 }),
}));

vi.mock('../services/entitiesApi', () => ({
   startSiiSync: (...args) => mockStartSiiSync(...args),
   listSiiSyncJobs: (...args) => mockListSiiSyncJobs(...args),
}));

vi.mock('./Toaster', () => ({
   toast: (...args) => mockToast(...args),
}));

describe('SiiSyncButton auto-refresh polling', () => {
   beforeEach(() => {
      vi.useFakeTimers();
      vi.clearAllMocks();
   });

   afterEach(() => {
      vi.useRealTimers();
   });

   it('espera a que el job del SII pase a success antes de ejecutar onSyncSuccess', async () => {
      const onSyncSuccess = vi.fn();
      mockStartSiiSync.mockResolvedValue({ jobId: 99 });
      mockListSiiSyncJobs
         .mockResolvedValueOnce({ items: [{ id: 99, status: 'running' }] })
         .mockResolvedValueOnce({
            items: [{ id: 99, status: 'success', rows_inserted: 5, rows_updated: 2 }],
         });

      render(<SiiSyncButton type="sales-invoices" onSyncSuccess={onSyncSuccess} />);

      fireEvent.click(screen.getByRole('button', { name: /Sincronizar facturas/i }));
      await act(async () => {
         fireEvent.click(screen.getByRole('button', { name: /^Iniciar$/i }));
      });

      expect(mockStartSiiSync).toHaveBeenCalledTimes(1);
      // No debe disparar onSyncSuccess apenas se encola el job
      expect(onSyncSuccess).not.toHaveBeenCalled();

      // Primer poll (3s): sigue running
      await act(async () => {
         await vi.advanceTimersByTimeAsync(3000);
      });
      expect(mockListSiiSyncJobs).toHaveBeenCalledTimes(1);
      expect(onSyncSuccess).not.toHaveBeenCalled();

      // Segundo poll (+4s): finaliza en success -> dispara onSyncSuccess
      await act(async () => {
         await vi.advanceTimersByTimeAsync(4000);
      });
      expect(mockListSiiSyncJobs).toHaveBeenCalledTimes(2);
      expect(onSyncSuccess).toHaveBeenCalledTimes(1);
      expect(mockToast).toHaveBeenCalledWith(
         expect.objectContaining({
            type: 'success',
            title: 'Sincronización completada',
         })
      );

      // No debe seguir haciendo polling después de completar
      await act(async () => {
         await vi.advanceTimersByTimeAsync(10000);
      });
      expect(mockListSiiSyncJobs).toHaveBeenCalledTimes(2);
   });

   it('detiene el polling y notifica error si el job termina en failed', async () => {
      const onSyncSuccess = vi.fn();
      mockStartSiiSync.mockResolvedValue({ jobId: 100 });
      mockListSiiSyncJobs.mockResolvedValueOnce({
         items: [{ id: 100, status: 'failed', error_message: 'Credenciales inválidas' }],
      });

      render(<SiiSyncButton type="boletas" onSyncSuccess={onSyncSuccess} />);

      fireEvent.click(screen.getByRole('button', { name: /Sincronizar boletas/i }));
      expect(screen.getByText(/1 sincronización diaria por RUT y período/i)).toBeInTheDocument();
      await act(async () => {
         fireEvent.click(screen.getByRole('button', { name: /^Iniciar$/i }));
      });

      await act(async () => {
         await vi.advanceTimersByTimeAsync(3000);
      });

      expect(onSyncSuccess).not.toHaveBeenCalled();
      expect(mockToast).toHaveBeenCalledWith(
         expect.objectContaining({
            type: 'error',
            title: 'Sincronización fallida',
            message: 'Credenciales inválidas',
         })
      );

      // Polling detenido
      await act(async () => {
         await vi.advanceTimersByTimeAsync(10000);
      });
      expect(mockListSiiSyncJobs).toHaveBeenCalledTimes(1);
   });
});
