import { Injectable } from '@nestjs/common';
import { DataSourceId, DataSourceName, DataSourceType } from '@sandworm/types';
import { CdpQueryService } from '@/features/code-execution/query-engine/cdp/cdp-query.service';

const notConfigured = { name: 'NotConfigured', message: 'CDP_API_KEY_ID/CDP_API_KEY_SECRET are not set' };

@Injectable()
export class CoinbaseDataSourceService {
    constructor(private readonly cdp: CdpQueryService) { }

    getDataSource(workspaceId: string) {
        const configured = this.cdp.isConfigured;
        return {
            type: DataSourceType.coinbase,
            data: {
                id: DataSourceId.coinbase,
                workspaceId,
                name: DataSourceName.coinbase,
                connStatus: configured ? 'online' : 'offline',
                lastConnection: null,
                connError: configured ? null : notConfigured,
                isDefault: false,
                isDemo: false,
                notes: 'Coinbase CDP SQL API (ClickHouse dialect): base, base_sepolia, solana.instructions, hyperevm.events. 50k rows, 30s timeout.',
                readOnly: true,
                createdAt: new Date(0).toISOString(),
                updatedAt: new Date().toISOString(),
            },
        };
    }

    // No network check: a bad key shows up as an error on the query itself.
    ping() {
        return this.cdp.isConfigured
            ? { connStatus: 'online' as const, lastConnection: new Date() }
            : { connStatus: 'offline' as const, connError: notConfigured };
    }
}
