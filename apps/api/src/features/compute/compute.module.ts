import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ComputeUsageEntity, PaymentEntity, WorkspaceEntity } from '@sandworm/postgresql-typeorm';
import { OpenRouterModule } from '@/infrastructure/openrouter/openrouter.module';
import { WorkspaceModule } from '@/features/workspace/workspace.module';
import { ComputeResolver } from './compute.resolver';
import { ComputeService } from './compute.service';
import { PaymentResolver } from './payment.resolver';
import { PaymentService } from './payment.service';

@Module({
  imports: [TypeOrmModule.forFeature([WorkspaceEntity, ComputeUsageEntity, PaymentEntity]), forwardRef(() => OpenRouterModule), forwardRef(() => WorkspaceModule)],
  providers: [ComputeService, ComputeResolver, PaymentService, PaymentResolver],
  exports: [ComputeService],
})
export class ComputeModule {}
