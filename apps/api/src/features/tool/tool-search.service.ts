import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ToolEntity } from '@sandworm/postgresql-typeorm';
import { Repository } from 'typeorm';
import { Tool } from './tool.model';

const MAX_RESULTS = 15;

// Tools ranked by how well their id, name, description, tags and categories match the words of the query. Any word may match, and a tool
// that matches more of them, or rarer ones, ranks higher.
const DOCUMENT = `to_tsvector('english', concat_ws(' ', replace(tool.tool_id, '.', ' '), tool.name, tool.description,
  array_to_string(tool.tags, ' '), tool.g1, tool.g2, tool.g3, tool.g4, tool.g5))`;

@Injectable()
export class ToolSearchService {
  constructor(
    @InjectRepository(ToolEntity)
    private readonly toolRepository: Repository<ToolEntity>,
  ) {}

  async search(query: string, limit: number): Promise<Tool[]> {
    const words = query.toLowerCase().match(/[a-z0-9]+/g);
    if (!words) return [];

    const entities = await this.toolRepository
      .createQueryBuilder('tool')
      .where(`${DOCUMENT} @@ to_tsquery('english', :terms)`)
      .orderBy(`ts_rank_cd(${DOCUMENT}, to_tsquery('english', :terms))`, 'DESC')
      .setParameter('terms', words.join(' | '))
      .limit(Math.min(Math.max(limit, 1), MAX_RESULTS))
      .getMany();
    return Tool.fromEntities(entities);
  }
}
