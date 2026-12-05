import { BadRequestException } from '@nestjs/common';

export function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new BadRequestException({ code: 'VALIDATION_ERROR', message: `${field} is required` });
  }
  return value;
}

export function requireNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new BadRequestException({ code: 'VALIDATION_ERROR', message: `${field} must be a number` });
  }
  return value;
}

/** Same shape as packages/repacker's RepackStepTiming — validated here rather than imported, since apps/api has no dependency on @mobilio/repacker and this endpoint is runner-agnostic (any BuildRunner may report progress this way, not only a repack one). */
export function requireStepTimings(value: unknown, field: string): Array<{ step: string; durationMs: number }> {
  if (!Array.isArray(value)) {
    throw new BadRequestException({ code: 'VALIDATION_ERROR', message: `${field} must be an array` });
  }
  return value.map((entry, index) => {
    const record = entry as Record<string, unknown> | null;
    return {
      step: requireString(record?.step, `${field}[${index}].step`),
      durationMs: requireNumber(record?.durationMs, `${field}[${index}].durationMs`),
    };
  });
}
