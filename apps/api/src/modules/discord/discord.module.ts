import { Module } from '@nestjs/common'
import { VisitorsModule } from '../visitors/visitors.module'
import { DiscordController } from './discord.controller'
import { DiscordService } from './discord.service'

@Module({
  imports: [VisitorsModule],
  controllers: [DiscordController],
  providers: [DiscordService],
})
export class DiscordModule {}
