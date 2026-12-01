import { Global, Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PubSubCleanupService } from './service/pubsub-cleanup.service';
import { PubSubService } from './service/pubsub.service';
import { PubSubProviderFactory } from './pubsub-provider.factory';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PubSubPayloadEntity } from '@sandworm/postgresql-typeorm';

@Global()
@Module({
    imports: [
        ScheduleModule.forRoot(),
        TypeOrmModule.forFeature([PubSubPayloadEntity]),
    ],
    providers: [PubSubService, PubSubProviderFactory, PubSubCleanupService],
    exports: [PubSubService, PubSubProviderFactory],
})
export class PubSubModule { }