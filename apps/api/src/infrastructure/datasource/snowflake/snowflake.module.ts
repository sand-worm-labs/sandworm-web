import { Module } from '@nestjs/common';
import { CodeExecutionModule } from '@/features/code-execution/code-execution.module';
import { SnowflakeDataSourceService } from './snowflake-datasource.service';

@Module({
    imports: [CodeExecutionModule],
    providers: [SnowflakeDataSourceService],
    exports: [SnowflakeDataSourceService],
})
export class SnowflakeModule { }
