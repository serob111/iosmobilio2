import { AasaController } from './aasa.controller.js';
import type { AasaService } from './aasa.service.js';

function fakeService(overrides: Partial<Record<keyof AasaService, ReturnType<typeof vi.fn>>> = {}) {
  return { buildDocument: vi.fn(), checkStatus: vi.fn(), ...overrides } as unknown as AasaService;
}

const projectStub = { id: 'project-1', config: { id: 'project-1', bundleId: 'am.mobilio.test' } };
const request = { tenant: { orgId: 'org-1', userId: 'user-1' }, project: projectStub } as never;

describe('AasaController', () => {
  describe('getDocument', () => {
    it('delegates to the service with this project\'s config', () => {
      const buildDocument = vi.fn().mockReturnValue({ applinks: {} });
      const controller = new AasaController(fakeService({ buildDocument }));

      expect(controller.getDocument(request)).toEqual({ applinks: {} });
      expect(buildDocument).toHaveBeenCalledWith(projectStub.config);
    });
  });

  describe('getStatus', () => {
    it('defaults refresh to false when the query param is absent', async () => {
      const checkStatus = vi.fn().mockResolvedValue({ ok: true });
      const controller = new AasaController(fakeService({ checkStatus }));

      await controller.getStatus(request, undefined);

      expect(checkStatus).toHaveBeenCalledWith('project-1', projectStub.config, false);
    });

    it('passes refresh=true through only for the literal string "true"', async () => {
      const checkStatus = vi.fn().mockResolvedValue({ ok: true });
      const controller = new AasaController(fakeService({ checkStatus }));

      await controller.getStatus(request, 'true');
      expect(checkStatus).toHaveBeenCalledWith('project-1', projectStub.config, true);

      await controller.getStatus(request, 'yes');
      expect(checkStatus).toHaveBeenCalledWith('project-1', projectStub.config, false);
    });
  });
});
