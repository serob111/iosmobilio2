import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';
import { ProjectGuard } from './project.guard.js';
import { AasaController } from './aasa.controller.js';
import { AasaService } from './aasa.service.js';
import { AasaCheckCacheService } from './aasa-check-cache.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';

@Module({
  imports: [OrganizationsModule],
  controllers: [ProjectsController, AasaController],
  providers: [ProjectsService, ProjectGuard, AasaService, AasaCheckCacheService],
  // ProjectGuard is exported so other modules whose routes nest under
  // /orgs/:orgId/projects/:projectId (like BuildsModule) can reuse it via
  // @UseGuards(OrgGuard, ProjectGuard) instead of re-implementing the same lookup.
  exports: [ProjectGuard],
})
export class ProjectsModule {}
