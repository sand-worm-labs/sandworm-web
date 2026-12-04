import { Args, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '@sandworm/graphql';
import { WorkspaceMembershipService } from '@/features/workspace/service/workspace-membership.service';
import { ComputeBalance } from './compute.model';
import { ComputeService } from './compute.service';

@Resolver()
export class ComputeResolver {
  constructor(
    private readonly compute: ComputeService,
    private readonly membership: WorkspaceMembershipService,
  ) {}

  @Query(() => ComputeBalance, { name: 'workspaceCompute', description: "A workspace's credits this month, spent on runs and AI" })
  async workspaceCompute(
    @CurrentUser('id') userId: string,
    @Args('workspaceId') workspaceId: string,
  ): Promise<ComputeBalance> {
    await this.membership.assertActiveMember(workspaceId, userId);
    return this.compute.balance(workspaceId);
  }
}
