import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { OrgGuard } from '../organizations/org.guard.js';
import { ProjectGuard } from './project.guard.js';
import { AasaService } from './aasa.service.js';
import './project.types.js';

@Controller('orgs/:orgId/projects/:projectId/aasa')
@UseGuards(OrgGuard, ProjectGuard)
export class AasaController {
  constructor(private readonly aasaService: AasaService) {}

  /** The exact JSON the client must host at https://<their domain>/.well-known/apple-app-site-association. */
  @Get()
  getDocument(@Req() request: Request) {
    return this.aasaService.buildDocument(request.project!.config);
  }

  /** Live status of whether the client's site already has it, correctly — for the editor, not for repack/signing itself. */
  @Get('status')
  async getStatus(@Req() request: Request, @Query('refresh') refresh?: string) {
    return this.aasaService.checkStatus(request.project!.id, request.project!.config, refresh === 'true');
  }
}
