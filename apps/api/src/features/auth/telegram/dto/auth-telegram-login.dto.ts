import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsInt, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

// What Telegram's login widget hands the browser, field names as Telegram spells them, since they are what the hash covers
export class AuthTelegramLoginDto {
  @ApiProperty({ description: "The person's Telegram user id" })
  @IsInt()
  id: number;

  // Always sent by the widget; the bot leaves it out when it signs someone in again
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(256)
  first_name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(256)
  last_name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  username?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  photo_url?: string;

  // Telegram's widget never sends one; the bot does when it knows it, and the hash covers it like the rest
  @ApiPropertyOptional({ description: "The person's email, merged into the account that has it" })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiProperty({ description: 'When Telegram signed it, in Unix seconds' })
  @IsInt()
  auth_date: number;

  @ApiProperty({ description: 'HMAC-SHA256 of the other fields, keyed by the SHA-256 of the bot token' })
  @Matches(/^[0-9a-f]{64}$/)
  hash: string;
}
