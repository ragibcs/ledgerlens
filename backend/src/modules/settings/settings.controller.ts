import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SettingsService, UpdateLlmSettingsInput } from './settings.service';

@ApiTags('Settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('llm')
  @ApiOperation({ summary: 'Get masked LLM & embedding provider settings' })
  getLlmSettings() {
    return this.settingsService.getPublicSettings();
  }

  @Put('llm')
  @ApiOperation({ summary: 'Update LLM & embedding settings (keys encrypted at rest)' })
  updateLlmSettings(@Body() body: UpdateLlmSettingsInput) {
    return this.settingsService.updateSettings(body || {});
  }

  @Delete('llm/:provider')
  @ApiOperation({ summary: 'Clear saved UI API key for a provider' })
  clearProviderKey(@Param('provider') provider: string) {
    return this.settingsService.clearProviderKey(provider);
  }

  @Post('llm/test')
  @ApiOperation({ summary: 'Test live connectivity for an LLM provider' })
  testProvider(
    @Body()
    body: {
      provider: string;
      apiKey?: string;
      model?: string;
      baseUrl?: string;
    },
  ) {
    return this.settingsService.testProvider(body);
  }
}
