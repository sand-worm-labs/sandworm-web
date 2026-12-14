import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { validateCronExpression } from 'cron';
import { Repository } from 'typeorm';
import {
  DocumentEntity,
  runsInBrowser,
  ExecutionScheduleEntity,
  ExecutionScheduleType,
  UserWorkspaceEntity,
  UserWorkspaceStatus,
} from '@sandworm/postgresql-typeorm';
import { ValidationException } from '@sandworm/graphql';
import { ErrorCode } from '@/constants/error-code.constant';
import { Schedule } from './model/schedule.model';
import {
  CreateScheduleInput,
  UpdateScheduleInput,
  DeleteScheduleInput,
  ListSchedulesInput,
} from './dto/schedule.dto';

// Five fields is the usual crontab form; the one stored has seconds in front
const toSixFields = (cron: string) =>
  cron.trim().split(/\s+/).length === 5 ? `0 ${cron.trim()}` : cron.trim();

@Injectable()
export class ScheduleService {
  private readonly logger = new Logger(ScheduleService.name);

  constructor(
    @InjectRepository(ExecutionScheduleEntity)
    private readonly scheduleRepository: Repository<ExecutionScheduleEntity>,
    @InjectRepository(DocumentEntity)
    private readonly documentRepository: Repository<DocumentEntity>,
    @InjectRepository(UserWorkspaceEntity)
    private readonly memberRepository: Repository<UserWorkspaceEntity>,
  ) { }

  // Schedules are looked up by their own id, so the caller's access is checked
  // through the notebook they belong to.
  private async assertMemberOfDocument(documentId: string, userId: string): Promise<void> {
    const document = await this.documentRepository.findOne({
      where: { id: documentId },
      select: ['id', 'workspaceId'],
    });
    if (!document) throw new ValidationException(ErrorCode.E404, 'Notebook not found');
    const membership = await this.memberRepository.findOne({
      where: { workspaceId: document.workspaceId, userId, status: UserWorkspaceStatus.ACTIVE },
    });
    if (!membership) throw new ValidationException(ErrorCode.E404, 'Schedule not found');
  }

  async getSchedule(scheduleId: string, userId: string): Promise<Schedule> {
    const schedule = await this.scheduleRepository.findOne({
      where: { id: scheduleId },
    });

    if (!schedule) {
      throw new ValidationException(ErrorCode.E404, 'Schedule not found');
    }
    await this.assertMemberOfDocument(schedule.documentId, userId);

    return Schedule.fromEntity(schedule);
  }

  async listSchedules(input: ListSchedulesInput, userId: string): Promise<Schedule[]> {
    const { documentId } = input;
    await this.assertMemberOfDocument(documentId, userId);

    const schedules = await this.scheduleRepository.find({
      where: { documentId },
      order: { createdAt: 'DESC' },
    });

    return Schedule.fromEntities(schedules);
  }

  async createSchedule(
    workspaceId: string,
    input: CreateScheduleInput,
  ): Promise<Schedule> {
    const { documentId, type, hour, minute, weekdays, days, timezone, isActive = true } = input;
    const cron = input.cron && toSixFields(input.cron);

    // Verify document exists and belongs to workspace
    const document = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
    });

    if (!document) {
      throw new ValidationException(ErrorCode.E003, 'Document not found');
    }

    if (runsInBrowser(document.runtime)) {
      throw new BadRequestException(
        "Live notebooks run in the browser, so they can't be scheduled",
      );
    }

    // Check for exact duplicate schedule
    const duplicateSchedule = await this.checkForDuplicateSchedule(
      documentId,
      type,
      { hour, minute, cron, weekdays, days },
    );

    if (duplicateSchedule) {
      throw new ValidationException(
        ErrorCode.E601,
        `An identical schedule already exists (ID: ${duplicateSchedule.id}). ` +
        `Type: ${type}, Time: ${this.getScheduleDescription(duplicateSchedule)}`,
      );
    }

    // Validate schedule type-specific fields
    this.validateScheduleInput(type, { hour, minute, cron, weekdays, days });

    const schedule = this.scheduleRepository.create({
      documentId,
      type,
      hour,
      minute,
      cron,
      weekdays,
      days,
      timezone,
      isActive,
    });

    await this.scheduleRepository.save(schedule);

    this.logger.log(
      `Schedule created: ${schedule.id} (type: ${type}) for document ${documentId}`,
    );

    return Schedule.fromEntity(schedule);
  }

  async updateSchedule(
    scheduleId: string,
    input: UpdateScheduleInput,
    userId: string,
  ): Promise<Schedule> {
    const schedule = await this.scheduleRepository.findOne({
      where: { id: scheduleId },
    });

    if (!schedule) {
      throw new ValidationException(ErrorCode.E404, 'Schedule not found');
    }
    await this.assertMemberOfDocument(schedule.documentId, userId);

    const cron = input.cron && toSixFields(input.cron);

    // Validate if type is being changed
    const newType = input.type ?? schedule.type;
    this.validateScheduleInput(newType, {
      hour: input.hour ?? schedule.hour,
      minute: input.minute ?? schedule.minute,
      cron: cron ?? schedule.cron,
      weekdays: input.weekdays ?? schedule.weekdays,
      days: input.days ?? schedule.days,
    });

    // Update fields
    if (input.type !== undefined) {
      schedule.type = input.type;
    }

    if (input.hour !== undefined) {
      schedule.hour = input.hour;
    }

    if (input.minute !== undefined) {
      schedule.minute = input.minute;
    }

    if (cron !== undefined) {
      schedule.cron = cron;
    }

    if (input.weekdays !== undefined) {
      schedule.weekdays = input.weekdays;
    }

    if (input.days !== undefined) {
      schedule.days = input.days;
    }

    if (input.timezone !== undefined) {
      schedule.timezone = input.timezone;
    }

    if (input.isActive !== undefined) {
      schedule.isActive = input.isActive;
    }

    await this.scheduleRepository.save(schedule);

    

    return Schedule.fromEntity(schedule);
  }

  async deleteSchedule(input: DeleteScheduleInput): Promise<boolean> {
    const { scheduleId, documentId, workspaceId } = input;

    // Verify schedule exists and belongs to document/workspace
    const schedule = await this.scheduleRepository.findOne({
      where: { id: scheduleId, documentId },
      relations: ['document'],
    });

    if (!schedule) {
      throw new ValidationException(ErrorCode.E404, 'Schedule not found');
    }

    if (schedule.document.workspaceId !== workspaceId) {
      throw new ValidationException(ErrorCode.E403, 'Forbidden');
    }

    await this.scheduleRepository.delete({ id: scheduleId });

    

    return true;
  }

  async getSchedulesByDocument(documentId: string): Promise<Schedule[]> {
    const schedules = await this.scheduleRepository.find({
      where: { documentId },
      order: { createdAt: 'DESC' },
    });

    return Schedule.fromEntities(schedules);
  }

  /**
   * Check if an identical schedule already exists
   * Compares type and relevant time fields based on schedule type
   */
  private async checkForDuplicateSchedule(
    documentId: string,
    type: ExecutionScheduleType,
    fields: {
      hour?: number;
      minute?: number;
      cron?: string;
      weekdays?: string;
      days?: string;
    },
  ): Promise<ExecutionScheduleEntity | null> {
    const whereClause: any = {
      documentId,
      type,
    };

    // Add type-specific fields to check for duplicates
    switch (type) {
      case ExecutionScheduleType.HOURLY:
        whereClause.minute = fields.minute;
        break;

      case ExecutionScheduleType.DAILY:
        whereClause.hour = fields.hour;
        whereClause.minute = fields.minute;
        break;

      case ExecutionScheduleType.WEEKLY:
        whereClause.hour = fields.hour;
        whereClause.minute = fields.minute;
        whereClause.weekdays = fields.weekdays;
        break;

      case ExecutionScheduleType.MONTHLY:
        whereClause.hour = fields.hour;
        whereClause.minute = fields.minute;
        whereClause.days = fields.days;
        break;

      case ExecutionScheduleType.CRON:
        whereClause.cron = fields.cron;
        break;
    }

    return await this.scheduleRepository.findOne({ where: whereClause });
  }

  /**
   * Get human-readable description of schedule for error messages
   */
  private getScheduleDescription(schedule: ExecutionScheduleEntity): string {
    switch (schedule.type) {
      case ExecutionScheduleType.HOURLY:
        return `Every hour at :${schedule.minute}`;

      case ExecutionScheduleType.DAILY:
        return `Daily at ${schedule.hour}:${String(schedule.minute).padStart(2, '0')}`;

      case ExecutionScheduleType.WEEKLY:
        return `Weekly on days ${schedule.weekdays} at ${schedule.hour}:${String(schedule.minute).padStart(2, '0')}`;

      case ExecutionScheduleType.MONTHLY:
        return `Monthly on days ${schedule.days} at ${schedule.hour}:${String(schedule.minute).padStart(2, '0')}`;

      case ExecutionScheduleType.CRON:
        return `Cron: ${schedule.cron}`;

      default:
        return 'Unknown';
    }
  }

  private validateScheduleInput(
    type: ExecutionScheduleType,
    fields: {
      hour?: number;
      minute?: number;
      cron?: string;
      weekdays?: string;
      days?: string;
    },
  ): void {
    switch (type) {
      case ExecutionScheduleType.HOURLY:
        if (fields.minute === undefined) {
          throw new ValidationException(
            ErrorCode.E600,
            'Minute is required for HOURLY schedule',
          );
        }
        break;

      case ExecutionScheduleType.DAILY:
        if (fields.hour === undefined || fields.minute === undefined) {
          throw new ValidationException(
            ErrorCode.E600,
            'Hour and minute are required for DAILY schedule',
          );
        }
        break;

      case ExecutionScheduleType.WEEKLY:
        if (
          fields.hour === undefined ||
          fields.minute === undefined ||
          !fields.weekdays
        ) {
          throw new ValidationException(
            ErrorCode.E600,
            'Hour, minute, and weekdays are required for WEEKLY schedule',
          );
        }
        // Validate weekdays format (comma-separated numbers 0-6)
        const weekdaysArray = fields.weekdays.split(',').map(Number);
        if (weekdaysArray.some((day) => isNaN(day) || day < 0 || day > 6)) {
          throw new ValidationException(
            ErrorCode.E600,
            'Weekdays must be comma-separated numbers between 0-6',
          );
        }
        break;

      case ExecutionScheduleType.MONTHLY:
        if (
          fields.hour === undefined ||
          fields.minute === undefined ||
          !fields.days
        ) {
          throw new ValidationException(
            ErrorCode.E600,
            'Hour, minute, and days are required for MONTHLY schedule',
          );
        }
        // Validate days format (comma-separated numbers 0-30)
        const daysArray = fields.days.split(',').map(Number);
        if (daysArray.some((day) => isNaN(day) || day < 0 || day > 30)) {
          throw new ValidationException(
            ErrorCode.E600,
            'Days must be comma-separated numbers between 0-30',
          );
        }
        break;

      case ExecutionScheduleType.CRON:
        if (!fields.cron) {
          throw new ValidationException(
            ErrorCode.E600,
            'Cron expression is required for CRON schedule',
          );
        }
        if (!validateCronExpression(fields.cron).valid || fields.cron.trim().split(/\s+/).length !== 6) {
          throw new ValidationException(
            ErrorCode.E600,
            'Cron expression must be "minute hour day month weekday", with seconds in front if you like',
          );
        }
        // Every run uses the workspace's machine, so once a minute is the most often
        if (!/^\d+\s/.test(fields.cron)) {
          throw new ValidationException(ErrorCode.E600, 'A schedule can run once a minute at most');
        }
        break;

      default:
        throw new ValidationException(
          ErrorCode.E600,
          `Unknown schedule type: ${type}`,
        );
    }
  }
}