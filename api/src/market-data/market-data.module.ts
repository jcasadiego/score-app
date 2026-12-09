import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditModule } from '../audit/audit.module';
import type { ValidatedEnv } from '../config/validate-env';
import { FakeMarketDataAdapter } from './adapters/fake-market-data.adapter';
import { MarketDataController } from './market-data.controller';
import { MARKET_DATA_ADAPTER } from './market-data.port';
import { MarketDataService } from './market-data.service';

/**
 * Datos de mercado de contraste para el panel (PF-114). Elige el proveedor con
 * `MARKET_DATA_DRIVER` al arrancar; sin valor queda `disabled`. Ningún otro
 * módulo lo importa: el motor, las alertas y el informe no lo ven.
 */
@Module({
  imports: [AuditModule],
  controllers: [MarketDataController],
  providers: [
    MarketDataService,
    {
      provide: MARKET_DATA_ADAPTER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<ValidatedEnv, true>) => {
        const driver =
          config.get('MARKET_DATA_DRIVER', { infer: true }) ?? 'disabled';
        return driver === 'fake' ? new FakeMarketDataAdapter() : null;
      },
    },
  ],
})
export class MarketDataModule {}
