import {
    Controller,
    Get,
    Post,
    Param,
    ForbiddenException,
} from '@nestjs/common';
import { DataSourceId, DataSourceName } from '@sandworm/types';
import { SandwormCloudDataSourceService } from './sandworm-cloud/sandworm-cloud-datasource.service';
import { SandwormCloudQueryService } from './sandworm-cloud/sandworm-cloud-query.service';
import { DuckDBDataSourceService } from './duck-db/duckdb-datasource.service';
import { DuneDataSourceService } from './dune/dune-datasource.service';
import { CoinbaseDataSourceService } from './coinbase/coinbase-datasource.service';
import { SnowflakeDataSourceService } from './snowflake/snowflake-datasource.service';
import { ChainSqlService } from './chain-sql.service';
import { PAID_PLAN_ERROR, PaidPlanService, proPlanMessage } from '@/features/code-execution/query-engine/paid-plan.service';

type Source = { type: string; data: Record<string, unknown> };

// How Dune is shown to a workspace whose plan does not include it: there, but
// off. Every other source is open on every plan and paid for with credits.
const locked = (source: Source): Source => ({
    ...source,
    data: {
        ...source.data,
        disabled: true,
        connStatus: 'offline',
        connError: { name: PAID_PLAN_ERROR, message: proPlanMessage(String(source.data.name)) },
    },
});

@Controller('v1/workspaces/:workspaceId/data-sources')
export class DataSourcesController {
    constructor(
        private readonly queryService: SandwormCloudQueryService,
        private readonly dataSourceService: SandwormCloudDataSourceService,
        private readonly duckdbDataSourceService: DuckDBDataSourceService,
        private readonly duneDataSourceService: DuneDataSourceService,
        private readonly coinbaseDataSourceService: CoinbaseDataSourceService,
        private readonly snowflakeDataSourceService: SnowflakeDataSourceService,
        private readonly chainSqlService: ChainSqlService,
        private readonly paidPlanService: PaidPlanService,
    ) {}

    @Get()
    async listDataSources(@Param('workspaceId') workspaceId: string) {
        const dune = this.duneDataSourceService.getDataSource(workspaceId);
        return [
            this.duckdbDataSourceService.getDataSource(workspaceId),
            this.dataSourceService.getDataSource(workspaceId),
            (await this.paidPlanService.canUseDune(workspaceId)) ? dune : locked(dune),
            this.coinbaseDataSourceService.getDataSource(workspaceId),
            this.snowflakeDataSourceService.getDataSource(workspaceId),
        ];
    }

    // Declared before :dataSourceId so it is not read as an id.
    @Get('chain-sql')
    async chainSql(@Param('workspaceId') workspaceId: string) {
        return this.chainSqlService.status(workspaceId);
    }

    @Get(':dataSourceId')
    async getDataSource(
        @Param('workspaceId') workspaceId: string,
        @Param('dataSourceId') dataSourceId: string,
    ) {
        if (dataSourceId === DataSourceId.duckdb) {
            return this.duckdbDataSourceService.getDataSource(workspaceId);
        }
        const source = this.chainSource(workspaceId, dataSourceId);
        return (await this.isAllowed(workspaceId, dataSourceId)) ? source : locked(source);
    }

    @Get(':dataSourceId/schema')
    async getSchema(
        @Param('workspaceId') workspaceId: string,
        @Param('dataSourceId') dataSourceId: string,
    ) {
        if (dataSourceId === DataSourceId.sandwormCloud) return this.queryService.getSchema();
        throw new ForbiddenException('Unknown datasource');
    }

    @Post(':dataSourceId/ping')
    async ping(
        @Param('workspaceId') workspaceId: string,
        @Param('dataSourceId') dataSourceId: string,
    ) {
        if (dataSourceId === DataSourceId.duckdb) {
            return this.duckdbDataSourceService.ping();
        }
        const source = this.chainSource(workspaceId, dataSourceId);
        if (!(await this.isAllowed(workspaceId, dataSourceId))) {
            return { connStatus: 'offline' as const, connError: locked(source).data.connError };
        }
        if (dataSourceId === DataSourceId.dune) return this.duneDataSourceService.ping();
        if (dataSourceId === DataSourceId.coinbase) return this.coinbaseDataSourceService.ping();
        if (dataSourceId === DataSourceId.snowflake) return this.snowflakeDataSourceService.ping();
        return this.dataSourceService.ping();
    }

    private chainSource(workspaceId: string, dataSourceId: string): Source {
        if (dataSourceId === DataSourceId.sandwormCloud) return this.dataSourceService.getDataSource(workspaceId);
        if (dataSourceId === DataSourceId.dune) return this.duneDataSourceService.getDataSource(workspaceId);
        if (dataSourceId === DataSourceId.coinbase) return this.coinbaseDataSourceService.getDataSource(workspaceId);
        if (dataSourceId === DataSourceId.snowflake) return this.snowflakeDataSourceService.getDataSource(workspaceId);
        throw new ForbiddenException('Unknown datasource');
    }

    private async isAllowed(workspaceId: string, dataSourceId: string): Promise<boolean> {
        return dataSourceId !== DataSourceId.dune || this.paidPlanService.canUseDune(workspaceId);
    }
}
