import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class AppTokenDto {
  @ApiProperty({ description: 'Who the calling app is' })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  clientId: string;

  @ApiProperty({ description: "The app's secret, held only on its server" })
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  clientSecret: string;

  @ApiProperty({
    description:
      'The JWT Dynamic gave the person when they signed in on the calling app',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(8000)
  dynamicToken: string;
}
