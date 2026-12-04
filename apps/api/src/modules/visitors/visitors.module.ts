import { Module } from '@nestjs/common'
import { VisitorsController } from '@/modules/visitors/visitors.controller'
import { VisitorsRepository } from '@/modules/visitors/visitors.repository'
import { VisitorsService } from '@/modules/visitors/visitors.service'

@Module({
  controllers: [VisitorsController],
  providers: [VisitorsRepository, VisitorsService],
  exports: [VisitorsService],
})
export class VisitorsModule {}
