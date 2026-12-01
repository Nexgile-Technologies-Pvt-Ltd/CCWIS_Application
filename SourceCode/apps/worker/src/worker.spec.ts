import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { HeartbeatService } from './heartbeat.service.js';
import { WorkerModule } from './worker.module.js';

describe('worker skeleton', () => {
  it('boots the application context and starts its consumers', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    moduleRef.useLogger(false);
    const app = await moduleRef.init();
    expect(app.get(HeartbeatService).startedAt).toBeInstanceOf(Date);
    await app.close();
  });
});
