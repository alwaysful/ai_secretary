import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Res } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { Response } from 'express';
import { VoiceService } from './voice.service';

class RvcDto {
  @IsString() @IsNotEmpty() @MaxLength(60)
  model!: string;

  @IsNumber() @Min(-24) @Max(24)
  pitch!: number;

  @IsNumber() @Min(0) @Max(1)
  indexRate!: number;
}

class RvcSetDto {
  /** null = 끔 */
  @IsOptional() @ValidateNested() @Type(() => RvcDto)
  rvc!: RvcDto | null;
}

class ImportDto {
  @IsString() @IsNotEmpty() @MaxLength(60)
  name!: string;

  @IsString() @IsNotEmpty() @MaxLength(2000)
  url!: string;
}

class CoverDto extends RvcDto {
  @IsOptional() @IsString() @MaxLength(2000)
  url?: string;

  /** base64 음원 (data URL 허용) */
  @IsOptional() @IsString() @MaxLength(40 * 1024 * 1024)
  file?: string;

  @IsOptional() @IsString() @MaxLength(100)
  mime?: string;
}

/** 목소리(RVC) 모델·TTS 변환 설정·노래 커버. 인증 없음: HOST=127.0.0.1 유지 */
@Controller('voice')
export class VoiceController {
  constructor(private readonly voice: VoiceService) {}

  @Get('status')
  status() {
    return this.voice.status();
  }

  @Put('rvc')
  setRvc(@Body() dto: RvcSetDto) {
    return this.voice.setRvc(dto.rvc ?? null);
  }

  @Post('models')
  importModel(@Body() dto: ImportDto) {
    return this.voice.importZip(dto.name.trim(), dto.url.trim());
  }

  @Delete('models/:name')
  async deleteModel(@Param('name') name: string) {
    await this.voice.deleteModel(name);
    return { ok: true };
  }

  @Get('covers')
  covers() {
    return this.voice.listCovers();
  }

  @Post('covers')
  cover(@Body() dto: CoverDto) {
    return this.voice.startCover({ url: dto.url?.trim() || undefined, file: dto.file, mime: dto.mime, model: dto.model, pitch: dto.pitch, indexRate: dto.indexRate });
  }

  @Get('covers/:id/file')
  async coverFile(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const f = await this.voice.coverFile(id);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.sendFile(f.path);
  }

  @Delete('covers/:id')
  async deleteCover(@Param('id', ParseUUIDPipe) id: string) {
    await this.voice.deleteCover(id);
    return { ok: true };
  }
}
