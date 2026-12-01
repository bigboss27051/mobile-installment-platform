import { IsString, MinLength } from 'class-validator';

export class RenameBranchDto {
  @IsString()
  @MinLength(1)
  name!: string;
}
