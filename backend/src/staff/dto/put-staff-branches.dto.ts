import { ArrayMinSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';

export class PutStaffBranchesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  branchIds!: string[];
}
