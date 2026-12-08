import { Injectable } from '@nestjs/common';
import { DataSourceId, DataSourceName, DataSourceType } from '@sandworm/types';
import { SnowflakeQueryService } from '@/features/code-execution/query-engine/snowflake/snowflake-query.service';

const notConfigured = { name: 'NotConfigured', message: 'SNOWFLAKE_ACCOUNT/USER/PRIVATE_KEY/WAREHOUSE are not set' };

@Injectable()
export class SnowflakeDataSourceService {
    constructor(private readonly snowflake: SnowflakeQueryService) { }

    getDataSource(workspaceId: string) {
        const configured = this.snowflake.isConfigured;
        return {
            type: DataSourceType.snowflake,
            data: {
                id: DataSourceId.snowflake,
                workspaceId,
                name: DataSourceName.snowflake,
                connStatus: configured ? 'online' : 'offline',
                lastConnection: null,
                connError: configured ? null : notConfigured,
                isDefault: false,
                isDemo: false,
                notes: "Dune's datashare on Snowflake (Snowflake SQL dialect). 5 minute timeout.",
                readOnly: true,
                createdAt: new Date(0).toISOString(),
                updatedAt: new Date().toISOString(),
            },
        };
    }

    // No network check: a bad key shows up as an error on the query itself.
    ping() {
        return this.snowflake.isConfigured
            ? { connStatus: 'online' as const, lastConnection: new Date() }
            : { connStatus: 'offline' as const, connError: notConfigured };
    }
}
