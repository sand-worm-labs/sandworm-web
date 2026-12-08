import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DocumentEntity, EnvironmentVariableEntity, WorkspaceEntity } from '@sandworm/postgresql-typeorm';
import { JupyterSessionService } from './jupyter-session/jupyter-session.service';
import { KernelLifecycleService } from './jupyter-session/kernel-lifecycle.service';
import { JupyterCompletionService } from './jupyter-session/jupyter-completion.service';
import { PythonExecutorService } from './python-executor.service';
import { DataFrameService } from './query-engine/dataframe/dataframe.service';
import { DuckDBQueryService } from './query-engine/duckdb/duckdb-query.service';
import { TrinoQueryService } from './query-engine/trino/trino-query.service';
import { PostgresQueryService } from './query-engine/postgres/postgres-query.service';
import { CdpQueryService } from './query-engine/cdp/cdp-query.service';
import { SnowflakeQueryService } from './query-engine/snowflake/snowflake-query.service';
import { PythonQueryRunnerService } from './query-engine/python/python-query-runner.service';
import { QueryExecutionService } from './query-engine/query-execution.service';
import { PaidPlanService } from './query-engine/paid-plan.service';
import { VisualizationService } from './visualization/visualization.service';
import { PivotTableService } from './pivot-table/pivot-table.service';
import { VariableService } from './variable.service';
import { JupyterModule } from '@/infrastructure/jupyter/jupyter.module';
import { PythonCompletionService } from './python-completion.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([EnvironmentVariableEntity, DocumentEntity, WorkspaceEntity]),
    JupyterModule
  ],
  providers: [
      JupyterSessionService,
      KernelLifecycleService,
      JupyterCompletionService, 
      PythonExecutorService,
      DataFrameService,
      DuckDBQueryService,
      TrinoQueryService,
      PostgresQueryService,
      CdpQueryService,
      SnowflakeQueryService,
      PythonQueryRunnerService,
      QueryExecutionService,
      PaidPlanService,
      VisualizationService,
      PivotTableService,
      VariableService,
  ],
  exports: [
      JupyterSessionService,
      JupyterCompletionService,
      PythonExecutorService,
      QueryExecutionService,
      PaidPlanService,
      TrinoQueryService,
      CdpQueryService,
      SnowflakeQueryService,
      DataFrameService,
      VisualizationService,
      PivotTableService,
      VariableService,
  ],
})
export class CodeExecutionModule { }