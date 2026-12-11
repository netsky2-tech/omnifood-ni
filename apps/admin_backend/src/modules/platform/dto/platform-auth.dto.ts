import { IsEmail, IsString, MinLength } from 'class-validator';

export class PlatformLoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  password!: string;
}

export class PlatformRefreshDto {
  @IsString()
  @MinLength(1)
  refresh_token!: string;
}
