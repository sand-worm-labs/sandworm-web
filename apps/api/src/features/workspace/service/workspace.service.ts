import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { In, Repository } from 'typeorm';
import {
  WorkspaceEntity,
  UserWorkspaceEntity,
  UserEntity,
  DocumentEntity,
  UserWorkspaceRole,
  UserWorkspaceStatus,
  Plan,
} from '@sandworm/postgresql-typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { Workspace } from '../model/workspace.model';
import { User } from '../../user/model/graphql/user.model';
import { Document } from '../../document/model/document.model';
import {
  validateUUID,
  validateNonEmptyString,
  validateStringLength,
} from '@/common/utils/uuid';
import { WorkspaceInfo } from '../model/workspace-info.model';
import { getRandomIconColor } from '@/common/utils/color';
import { EnvironmentService } from '@/features/environment/environment.service';
import { OpenRouterService } from '@/infrastructure/openrouter/openrouter.service';
import { AI_ENV_HASH_KEYS, AI_ENV_KEYS, AIProvider } from '@/core/constants/app.constant';

@Injectable()
export class WorkspaceService {
  private readonly logger = new Logger(WorkspaceService.name);

  constructor(
    @InjectRepository(WorkspaceEntity)
    private readonly workspaceRepository: Repository<WorkspaceEntity>,
    @InjectRepository(UserWorkspaceEntity)
    private readonly workspaceMembersRepository: Repository<UserWorkspaceEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(DocumentEntity)
    private readonly documentRepository: Repository<DocumentEntity>,
    private readonly environmentService: EnvironmentService,
    private readonly openRouterService: OpenRouterService, 
  ) { }


  private async validateAndGetUser(
    userId: string,
    fieldName: string = 'User',
  ): Promise<UserEntity> {
    validateUUID(userId, `${fieldName} ID`);

    const user = await this.userRepository.findOne({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException(`${fieldName} not found`);
    }

    return user;
  }


  async getWorkspaceById(workspaceId: string): Promise<Workspace> {
    validateUUID(workspaceId, 'Workspace ID');

    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
    });

    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    return Workspace.fromEntity(workspace);
  }

  async getAllUserWorkspaces(userId: string): Promise<Workspace[]> {
    await this.validateAndGetUser(userId, 'User');

    const userWorkspaces = await this.workspaceMembersRepository.find({
      where: { userId: userId, status: UserWorkspaceStatus.ACTIVE },
      order: { createdAt: 'DESC' },
    });

    const workspaceIds = userWorkspaces.map((uw) => uw.workspaceId);

    if (workspaceIds.length === 0) {
      return [];
    }

    const workspaces = await this.workspaceRepository.find({
      where: { id: In(workspaceIds) },
    });

    return Workspace.fromEntities(workspaces);
  }

  async createWorkspace(data: {
    ownerId: string;
    name: string;
    isPersonal?: boolean;
  }): Promise<Workspace> {
    validateUUID(data.ownerId, 'Owner ID');
    validateNonEmptyString(data.name, 'Workspace name');
    validateStringLength(data.name, 'Workspace name', 255);

    await this.validateAndGetUser(data.ownerId, 'Owner');

    const color = getRandomIconColor();

    const workspace = this.workspaceRepository.create({
      icon: color,
      name: data.name.trim(),
      ownerId: data.ownerId,
      isPersonal: data.isPersonal,
    });

    const savedWorkspace = await this.workspaceRepository.save(workspace);

    const userWorkspace = this.workspaceMembersRepository.create({
      userId: data.ownerId,
      workspaceId: savedWorkspace.id,
      role: UserWorkspaceRole.ADMIN,
      inviterId: null,
      status: UserWorkspaceStatus.ACTIVE,
    });

    await this.workspaceMembersRepository.save(userWorkspace);
    await this.environmentService.getEnvironment(savedWorkspace.id);

    try {
      await this.setupAIKey(savedWorkspace.id, AIProvider.OPENROUTER);
    } catch (error) {
      // AI key provisioning is best-effort — a missing/invalid OpenRouter
      // provisioning key (or any other failure here) must not block
      // workspace creation, since this runs on every user's first login
      // and a failure here was taking down the whole signup/signin flow.
      this.logger.warn(
        `Failed to provision AI key for workspace ${savedWorkspace.id}: ${error instanceof Error ? error.message : error}`,
      );
    }

    return Workspace.fromEntity(savedWorkspace);
  }
 
  async setupAIKey(workspaceId: string, provider: AIProvider) {
  const envKey = AI_ENV_KEYS[provider];
  const envHashKey = AI_ENV_HASH_KEYS[provider];

  const { key, data} = await this.openRouterService.provisionKey(workspaceId);

  await this.environmentService.setEnvironmentVariables(workspaceId, {
    add: [
      { name: envKey,     value: key },
      { name: envHashKey, value: data.hash },
    ],
    remove: [],
  });
}

  async deleteWorkspace(workspaceId: string, ownerId: string): Promise<void> {
    validateUUID(workspaceId, 'Workspace ID');
    validateUUID(ownerId, 'Owner ID');

    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId, ownerId },
    });

    if (!workspace) {
      throw new NotFoundException(
        'Workspace not found or you do not have permission to delete it',
      );
    }

    await this.workspaceRepository.remove(workspace);
  }

  async switchWorkspace(userId: string, workspaceId: string): Promise<boolean> {
    validateUUID(userId, 'User ID');
    validateUUID(workspaceId, 'Workspace ID');

    const user = await this.validateAndGetUser(userId, 'User');

    const membership = await this.workspaceMembersRepository.findOne({
      where: { userId, workspaceId, status: UserWorkspaceStatus.ACTIVE },
    });

    if (!membership) {
      return false;
    }

    user.lastVisitedWorkspaceId = workspaceId;
    await this.userRepository.save(user);

    return true;
  }

  /// The workspace a person was given first and owns alone, made if they have none. It is where anything run for them from another app
  /// (Stocks) is done, whichever workspace they last had open.
  async getPersonalWorkspace(userId: string): Promise<WorkspaceEntity> {
    validateUUID(userId, 'User ID');
    const personal = await this.workspaceRepository.findOne({
      where: { ownerId: userId, isPersonal: true },
    });
    if (personal) return personal;

    // A person with no workspace gets their first (marked personal) here; one who has only others takes the oldest
    await this.getUserWorkspaceInfo(userId);
    return this.workspaceRepository.findOneOrFail({
      where: { ownerId: userId },
      order: { isPersonal: 'DESC', createdAt: 'ASC' },
    });
  }

  async getUserWorkspaceInfo(userId: string): Promise<WorkspaceInfo> {
    validateUUID(userId, 'User ID');

    const user = await this.validateAndGetUser(userId, 'User');
    let workspaceId = user.lastVisitedWorkspaceId;

    if (!workspaceId) {
      const userWorkspaces = await this.workspaceRepository.find({
        where: { ownerId: userId },
        order: { createdAt: 'ASC' },
        take: 1,
      });

      if (userWorkspaces.length > 0) {
        workspaceId = userWorkspaces[0].id;
      } else {
        const newWorkspace = await this.createWorkspace({
          ownerId: userId,
          name: user.getTeamName(),
          isPersonal: true,
        });
        workspaceId = newWorkspace.id;
      }

      user.lastVisitedWorkspaceId = workspaceId;
      await this.userRepository.save(user);
    }

    const membership = await this.workspaceMembersRepository.findOne({
      where: { userId, workspaceId, status: UserWorkspaceStatus.ACTIVE },
      relations: ['workspace'],
    });

    if (!membership || !membership.workspace) {
      throw new NotFoundException('Workspace not found or user not a member');
    }

    const workspace = membership.workspace;

    return {
      id: workspace.id,
      name: workspace.name,
      ownerId: workspace.ownerId,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
      icon: workspace.icon,
      role: membership.role,
    };
  }

  async getWorkspaceUsers(workspaceId: string, userId: string): Promise<User[]> {
    validateUUID(workspaceId, 'Workspace ID');
    validateUUID(userId, 'User ID');

    await this.validateAndGetUser(userId, 'User');

    const userMembership = await this.workspaceMembersRepository.findOne({
      where: { workspaceId, userId, status: UserWorkspaceStatus.ACTIVE },
    });

    if (!userMembership || userMembership.status !== UserWorkspaceStatus.ACTIVE) {
      throw new BadRequestException(
        'You must be a member of this workspace to view its users',
      );
    }

    const memberships = await this.workspaceMembersRepository.find({
      where: { workspaceId, status: UserWorkspaceStatus.ACTIVE },
      relations: ['user'],
    });

    const users = memberships.map((membership) => membership.user);
    return User.fromEntities(users);
  }

  async updateWorkspace(
    workspaceId: string,
    data: { name?: string; ownerId?: string, icon?: string },
  ): Promise<Workspace> {
    validateUUID(workspaceId, 'Workspace ID');

    if (!data.ownerId) {
      throw new BadRequestException('Owner ID is required');
    }
    validateUUID(data.ownerId, 'Owner ID');

    if (data.name !== undefined) {
      validateNonEmptyString(data.name, 'Workspace name');
      validateStringLength(data.name, 'Workspace name', 255);
    }

    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId, ownerId: data.ownerId },
    });

    if (!workspace) {
      throw new NotFoundException(
        'Workspace not found or you do not have permission to update it',
      );
    }

    if (data.name) {
      workspace.name = data.name.trim();
    }

    if (data.icon !== undefined) {
      workspace.icon = data.icon;
    }

    const updatedWorkspace = await this.workspaceRepository.save(workspace);

    return Workspace.fromEntity(updatedWorkspace);
  }

  // Stand-in for a real payment provider: a simulated checkout just flips the
  // plan. Dev only, so a production workspace can never upgrade itself for free.
  async simulateWorkspaceUpgrade(
    workspaceId: string,
    ownerId: string,
    plan: Plan,
  ): Promise<Workspace> {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenException('Simulated payments are disabled in production');
    }
    validateUUID(workspaceId, 'Workspace ID');
    validateUUID(ownerId, 'Owner ID');

    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId, ownerId },
    });
    if (!workspace) {
      throw new NotFoundException(
        'Workspace not found or you do not have permission to change its plan',
      );
    }

    workspace.plan = plan;
    return Workspace.fromEntity(await this.workspaceRepository.save(workspace));
  }

  // The trial is the free entry tier during beta: no payment, so it works in
  // every environment, but only a free workspace can start it.
  async startWorkspaceTrial(workspaceId: string, ownerId: string): Promise<Workspace> {
    validateUUID(workspaceId, 'Workspace ID');
    validateUUID(ownerId, 'Owner ID');

    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId, ownerId },
    });
    if (!workspace) {
      throw new NotFoundException(
        'Workspace not found or you do not have permission to change its plan',
      );
    }
    if (workspace.plan !== Plan.FREE) {
      throw new BadRequestException('This workspace is already on a plan');
    }

    workspace.plan = Plan.TRIAL;
    return Workspace.fromEntity(await this.workspaceRepository.save(workspace));
  }

  async getWorkspaceOwner(ownerId: string): Promise<User> {
    const owner = await this.validateAndGetUser(ownerId, 'Owner');
    return User.fromEntity(owner);
  }

  async getWorkspaceDocuments(workspaceId: string): Promise<Document[]> {
    validateUUID(workspaceId, 'Workspace ID');

    const documents = await this.documentRepository.find({
      where: { workspaceId },
    });

    return Document.fromEntities(documents);
  }

  async getWorkspacesByUser(userId: string): Promise<Workspace[]> {
    await this.validateAndGetUser(userId, 'User');

    const workspaces = await this.workspaceRepository.find({
      where: { ownerId: userId },
      order: { createdAt: 'DESC' },
    });

    return Workspace.fromEntities(workspaces);
  }

  async setWorkspaceDefaultAiModel(workspaceId: string,userId: string, model: string): Promise<void> {  
    validateUUID(workspaceId, 'Workspace ID');
    validateUUID(userId, 'User ID');
    validateNonEmptyString(model, 'Model');

    const membership = await this.workspaceMembersRepository.findOne({
      where: { workspaceId, userId, status: UserWorkspaceStatus.ACTIVE },
    });

    if (!membership) {
      throw new BadRequestException(
        'You must be a member of this workspace',
      );
    }

    if (membership.role !== UserWorkspaceRole.ADMIN) {
      throw new BadRequestException(
        'Only admins can change the default AI model',
      );
    }

    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
    });

    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    workspace.assistantModel = model.trim();

    await this.workspaceRepository.save(workspace);
  }

  async hasModelAiKey(workspaceId: string): Promise<boolean> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
    });
  
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }
    const foundKey = await this.environmentService.getEnvironmentVariable(workspace.id, AI_ENV_KEYS[AIProvider.OPENROUTER]);
    if (foundKey) {
      return true;
    }

    try {
      await this.setupAIKey(workspace.id, AIProvider.OPENROUTER);
      return true;
    } catch (error) {
   
      this.logger.warn(
        `Failed to provision AI key for workspace ${workspace.id}: ${error instanceof Error ? error.message : error}`,
      );
      return false;
    }
  }

  async getWorkspaceAiKey(workspaceId: string): Promise<string | null> {
    validateUUID(workspaceId, 'Workspace ID');

    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
    });

    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const envKey = AI_ENV_KEYS[AIProvider.OPENROUTER];
    const aiEnvKey = await this.environmentService.getEnvironmentVariable(workspaceId, envKey);
    return aiEnvKey?.value || null
  }
}