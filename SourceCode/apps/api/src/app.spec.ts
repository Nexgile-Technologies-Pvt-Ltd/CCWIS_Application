import { InvalidTransitionError } from '@ccwis/contracts';
import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpCoreModule } from './common/http-core.module.js';
import { CORRELATION_HEADER } from './common/correlation-id.middleware.js';

@Controller('probe')
class ProbeController {
  @Get('rule')
  rule(): never {
    throw new InvalidTransitionError('Synthetic: cannot close an open investigation');
  }

  @Get('crash')
  crash(): never {
    throw new Error('internal detail that must not leak');
  }
}

describe('api skeleton', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [HttpCoreModule],
      controllers: [ProbeController],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports health and issues a correlation id', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'api' });
    expect(res.headers[CORRELATION_HEADER]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('maps domain errors to the standard error body (PR4: errors are errors)', async () => {
    const res = await request(app.getHttpServer())
      .get('/probe/rule')
      .set(CORRELATION_HEADER, 'synthetic-corr-0001')
      .expect(422);
    expect(res.body).toEqual({
      code: 'INVALID_TRANSITION',
      message: 'Synthetic: cannot close an open investigation',
      details: [],
      correlationId: 'synthetic-corr-0001',
    });
  });

  it('never leaks internals on unexpected errors', async () => {
    const res = await request(app.getHttpServer()).get('/probe/crash').expect(500);
    expect(res.body.code).toBe('INTERNAL');
    expect(JSON.stringify(res.body)).not.toContain('internal detail');
  });
});
