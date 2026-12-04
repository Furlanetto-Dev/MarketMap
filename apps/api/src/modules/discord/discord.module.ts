import { Module } from '@nestjs/common'
import { VisitorsModule } from '@/modules/visitors/visitors.module'
import { DiscordController } from '@/modules/discord/discord.controller'
import { DiscordService } from '@/modules/discord/discord.service'

@Module({
  imports: [VisitorsModule],
  controllers: [DiscordController],
  providers: [DiscordService],
})
export class DiscordModule {}
