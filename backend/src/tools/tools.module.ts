import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { VoiceModule } from '../voice/voice.module';
import { ToolsController } from './tools.controller';
import { ToolsService } from './tools.service';

@Module({
  imports: [SettingsModule, VoiceModule],
  controllers: [ToolsController],
  providers: [ToolsService],
})
export class ToolsModule {}
