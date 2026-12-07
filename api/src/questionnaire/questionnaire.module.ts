import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { RulesModule } from '../rules/rules.module';
import { QuestionnaireVersionsController } from './questionnaire-versions.controller';
import { QuestionnaireVersionsService } from './questionnaire-versions.service';

@Module({
  imports: [AuditModule, RulesModule],
  controllers: [QuestionnaireVersionsController],
  providers: [QuestionnaireVersionsService],
  exports: [QuestionnaireVersionsService],
})
export class QuestionnaireModule {}
