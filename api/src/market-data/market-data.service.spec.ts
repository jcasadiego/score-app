import { ServiceUnavailableException } from '@nestjs/common';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { MARKET_DATA_DISABLED } from './market-data-codes';
import { MarketDataService } from './market-data.service';

describe('MarketDataService con MARKET_DATA_DRIVER=disabled', () => {
  const findUnique = vi.fn();
  const prisma = {
    diagnostic: { findUnique },
    $transaction: vi.fn(),
  } as unknown as PrismaService;
  const service = new MarketDataService(prisma, {} as AuditService, null);

  it('el panel recibe la sección apagada, sin errores ni datos guardados', async () => {
    findUnique.mockResolvedValue({
      status: 'COMPLETED',
      review: null,
      externalLinks: [],
      marketDataSnapshot: { id: 'viejo' },
      marketDataRequests: [],
    });
    await expect(service.get('d1')).resolves.toEqual({ enabled: false });
  });

  it('refrescar da 503 sin tocar la base', async () => {
    const error = await service.refresh('d1', 'u1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getResponse()).toMatchObject({
      code: MARKET_DATA_DISABLED,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
