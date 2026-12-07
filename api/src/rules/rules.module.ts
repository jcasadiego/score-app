import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { RuleSetVersionsController } from './rule-set-versions.controller';
import { RulesService } from './rules.service';

@Module({
  imports: [AuditModule],
  controllers: [RuleSetVersionsController],
  providers: [RulesService],
  exports: [RulesService],
})
export class RulesModule {}
