import { Module } from '@nestjs/common';
import { CodeExecutionModule } from '@/features/code-execution/code-execution.module';
import { CoinbaseDataSourceService } from './coinbase-datasource.service';

@Module({
    imports: [CodeExecutionModule],
    providers: [CoinbaseDataSourceService],
    exports: [CoinbaseDataSourceService],
})
export class CoinbaseModule { }
